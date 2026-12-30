import type { Change } from '@treecrdt/interface/engine'
import type { PayloadSchema, TreecrdtClient } from '@treecrdt/wa-sqlite'
import type Lexeme from '../../@types/Lexeme'
import type ThoughtId from '../../@types/ThoughtId'
import { GLOBAL_ROOT_TOKEN } from '../../constants'
import hashThought from '../../util/hashThought'
import isAttribute from '../../util/isAttribute'
import { decodeThoughtPayload } from './payload'

const favoritesKey = hashThought('=favorite')
const pageSize = 512

const payloadSchema: PayloadSchema = {
  id: 'em-thought',
  setupSql: `
    ALTER TABLE tree_nodes ADD COLUMN em_created INTEGER;
    ALTER TABLE tree_nodes ADD COLUMN em_last_updated INTEGER;
    ALTER TABLE tree_nodes ADD COLUMN em_updated_by TEXT;
    ALTER TABLE tree_nodes ADD COLUMN em_value_hash BLOB;
    CREATE INDEX em_lexeme ON tree_nodes(em_value_hash, node) WHERE em_value_hash IS NOT NULL;
    CREATE TABLE em_favorites_order (id INTEGER PRIMARY KEY CHECK (id = 1), contexts TEXT NOT NULL);
  `,
  projectionSql: `
    UPDATE tree_nodes SET
      em_created = json_extract(CAST(?2 AS TEXT), '$.created'),
      em_last_updated = json_extract(CAST(?2 AS TEXT), '$.lastUpdated'),
      em_updated_by = json_extract(CAST(?2 AS TEXT), '$.updatedBy'),
      em_value_hash = unhex(json_extract(CAST(?2 AS TEXT), '$.valueHash'))
    WHERE node = ?1
  `,
}

// Page by candidate ID so a page entirely below a deleted ancestor still advances.
// Multiple occurrences and lexemes can share the same parent chain. UNION visits each ancestor
// once per page. A missing or tombstoned parent has no outgoing edge in the result.
// CROSS JOIN keeps the small ancestor set on the outside of the parent lookup. Otherwise SQLite
// can scan tree_nodes when both the attribute and parent queries consume the recursive CTE.
const readPage = `
  WITH RECURSIVE pages AS MATERIALIZED (
    SELECT request.value->>0 AS key, (
      SELECT json_group_array(json_array(lower(hex(node)), lower(hex(parent)), em_created, em_last_updated, em_updated_by))
      FROM (
        SELECT node, parent, em_created, em_last_updated, em_updated_by FROM tree_nodes
        WHERE em_value_hash = unhex(request.value->>0) AND tombstone = 0 AND node > unhex(request.value->>1)
        ORDER BY node LIMIT ${pageSize}
      )
    ) AS matches FROM json_each(?1) request
  ), ancestors(node) AS (
    SELECT unhex(m.value->>1) FROM pages, json_each(pages.matches) m
    UNION
    SELECT t.parent FROM ancestors a JOIN tree_nodes t ON t.node = a.node
    WHERE t.tombstone = 0 AND t.parent IS NOT NULL
  )
  SELECT json_object('seq', (SELECT head_seq FROM tree_meta),
    'favorites', (SELECT json(contexts) FROM em_favorites_order WHERE id = 1 AND ?2),
    'attributes', (SELECT json_group_array(lower(hex(a.node))) FROM ancestors a
      WHERE EXISTS (SELECT 1 FROM em_attribute_children WHERE child_id = lower(hex(a.node)))),
    'parents', (SELECT json_group_object(lower(hex(t.node)),lower(hex(t.parent)))
      FROM ancestors a CROSS JOIN tree_nodes t WHERE t.node = a.node AND t.tombstone = 0),
    'rows', json_group_array(json_array(key, json(matches)))) FROM pages`

type Match = [
  id: ThoughtId,
  parent: string,
  created: Lexeme['created'],
  lastUpdated: Lexeme['lastUpdated'],
  updatedBy: string,
]

type Page = {
  seq: number
  favorites: ThoughtId[] | null
  attributes: string[]
  parents: Record<string, string>
  rows: [key: string, matches: Match[]][]
}

type Visibility = 'visible' | 'hidden' | 'blocked'
type Dependencies = { matches: Set<string>; ancestors: Map<string, Visibility> }

/** Records each shared path once per key, including the first blocker that can restore the path. */
const pathVisibility = (
  parent: string,
  parents: Page['parents'],
  attributes: Set<string>,
  known: Dependencies['ancestors'],
): Visibility => {
  const path: string[] = []
  let id = parent
  while (id && id !== GLOBAL_ROOT_TOKEN && !known.has(id)) {
    // Tentatively mark it blocked so even a malformed cycle terminates.
    known.set(id, 'blocked')
    path.push(id)
    id = parents[id]
  }
  let visibility: Visibility =
    id === GLOBAL_ROOT_TOKEN && parents[id] !== undefined ? 'visible' : (known.get(id) ?? 'blocked')
  // Propagate visibility downwards so an attribute hides its descendants without hiding siblings above it.
  for (let i = path.length - 1; i >= 0 && visibility !== 'blocked'; i--) {
    const ancestor = path[i]
    if (attributes.has(ancestor)) visibility = 'hidden'
    known.set(ancestor, visibility)
  }
  return visibility
}

/** Reads all candidate pages from one materialization before replacing any paths. */
const collect = async (client: TreecrdtClient, keys: string[]) => {
  let requests = [...new Set(keys)].map(key => [key, ''])
  let seq: number | undefined
  const values = new Map<string, Lexeme>()
  const collected = new Map<string, Dependencies>()
  const attributes = new Set<string>()
  while (requests.length) {
    const text = await client.runner.getText(readPage, [JSON.stringify(requests), Number(keys.includes(favoritesKey))])
    const page = JSON.parse(text!) as Page
    if (seq !== undefined && seq !== page.seq) return
    seq = page.seq
    for (const id of page.attributes) attributes.add(id)
    requests = []
    for (const [key, matches] of page.rows) {
      const deps = collected.get(key) ?? { matches: new Set<string>(), ancestors: new Map<string, Visibility>() }
      collected.set(key, deps)
      for (const [id, parent, created, lastUpdated, updatedBy] of matches) {
        deps.matches.add(id)
        const visibility = pathVisibility(parent, page.parents, attributes, deps.ancestors)
        if (visibility === 'blocked') continue
        const lexeme: Lexeme = values.get(key) ?? { created, lastUpdated, updatedBy, contexts: [] }
        lexeme.contexts.push(id)
        if (visibility === 'hidden') {
          lexeme.hiddenContexts ??= {}
          lexeme.hiddenContexts[id] = true
        }
        values.set(key, lexeme)
      }
      if (matches.length === pageSize) requests.push([key, matches[pageSize - 1][0]])
    }
    if (!requests.length && page.favorites && values.has(favoritesKey)) {
      const rank = new Map(page.favorites.map((id, i) => [id, i]))
      values.get(favoritesKey)!.contexts.sort((a, b) => (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity))
    }
  }
  return { values, collected, attributes }
}

/** Detects changes to the requested values or paths while a worker was reading them. */
const intersects = (changed: Set<string>, collected: Map<string, Dependencies>): boolean => {
  if (!changed.size) return false
  for (const [key, deps] of collected) {
    if (changed.has(key)) return true
    for (const id of deps.matches) {
      if (changed.has(id)) return true
    }
    for (const id of deps.ancestors.keys()) {
      if (changed.has(id)) return true
    }
  }
  return false
}

/** Tracks the occurrence and ancestor IDs that can change each requested lexeme on this client. */
function createIndex(client: TreecrdtClient, waitForAttributes: () => Promise<void>) {
  const paths = new Map<string, Dependencies>()
  const byOccurrence = new Map<string, string>()
  const byAncestor = new Map<string, { attribute: boolean; keys: Set<string> }>()
  const reads = new Set<{ changed: Set<string>; evicted: Set<string> }>()

  /** Removes the previous paths before installing a complete result or evicting a key. */
  const unlink = (key: string) => {
    const previous = paths.get(key)
    if (!previous) return
    paths.delete(key)
    for (const id of previous.matches) {
      if (byOccurrence.get(id) === key) byOccurrence.delete(id)
    }
    for (const id of previous.ancestors.keys()) {
      const { keys } = byAncestor.get(id)!
      keys.delete(key)
      if (!keys.size) byAncestor.delete(id)
    }
  }

  /** An outstanding query must not put an evicted key back in the index. */
  const forget = (key: string) => {
    for (const read of reads) read.evicted.add(key)
    unlink(key)
  }

  /** A Redux reset can reuse this client without individually freeing its previous keys. */
  const clear = () => {
    reads.clear()
    paths.clear()
    byOccurrence.clear()
    byAncestor.clear()
  }

  /** Captures the old dependencies synchronously, before any read of the new tree can replace them. */
  const affectedKeys = (changes: readonly Change[]): Set<string> => {
    const keys = new Set<string>()
    for (const change of changes) {
      if (change.kind === 'move' && change.parentBefore === change.parentAfter) continue
      for (const read of reads) read.changed.add(change.node)
      const oldKey = byOccurrence.get(change.node)
      if (oldKey) keys.add(oldKey)
      const payload =
        change.kind !== 'delete' && change.kind !== 'move' && change.payload
          ? decodeThoughtPayload(change.payload)
          : undefined
      if (payload?.valueHash) keys.add(payload.valueHash)
      // A rename only affects descendants when it creates or removes an attribute boundary.
      const ancestor = byAncestor.get(change.node)
      if (ancestor && (change.kind !== 'payload' || ancestor.attribute !== isAttribute(payload?.value ?? ''))) {
        ancestor.keys.forEach(key => keys.add(key))
      }
    }
    for (const read of reads) keys.forEach(key => read.changed.add(key))
    return keys
  }

  /** Reads complete lexemes in request order. Events can arrive while a worker returns a page. */
  const getLexemesByIds = async (keys: string[]): Promise<(Lexeme | undefined)[]> => {
    if (keys.length === 0) return []
    const read = { changed: new Set<string>(), evicted: new Set<string>() }
    reads.add(read)
    try {
      await client.runner.run('SELECT treecrdt_ensure_materialized()')
      for (;;) {
        read.changed.clear()
        // The attribute index follows materialization asynchronously. A retry needs its own barrier.
        await waitForAttributes()
        const result = await collect(client, keys)
        if (!reads.has(read)) return keys.map(() => undefined)
        if (!result) continue
        const { values, collected, attributes } = result
        // A moved subtree may already depend on an ancestor missing from the old reverse index.
        // Retry if an event touched the query's hashes, occurrences or newly discovered paths.
        if (intersects(read.changed, collected)) continue

        // Replace dependencies even for a live-to-live move that left every context ID unchanged.
        for (const [key, deps] of collected) {
          if (read.evicted.has(key)) continue
          unlink(key)
          if (!deps.matches.size) continue
          paths.set(key, deps)
          deps.matches.forEach(id => byOccurrence.set(id, key))
          for (const id of deps.ancestors.keys()) {
            const ancestor = byAncestor.get(id) ?? { keys: new Set<string>(), attribute: false }
            ancestor.attribute = attributes.has(id)
            ancestor.keys.add(key)
            byAncestor.set(id, ancestor)
          }
        }
        return keys.map(key => values.get(key))
      }
    } finally {
      reads.delete(read)
    }
  }

  return { affectedKeys, clear, forget, getLexemesByIds }
}

export default { createIndex, favoritesKey, payloadSchema }
