import type { PayloadSchema, TreecrdtClient } from '@treecrdt/wa-sqlite'
import type Lexeme from '../../@types/Lexeme'
import type ThoughtId from '../../@types/ThoughtId'
import { GLOBAL_ROOT_TOKEN } from '../../constants'
import hashThought from '../../util/hashThought'
import { SYSTEM_ROOT_THOUGHT_IDS } from './systemThoughtIds'

const favoritesKey = hashThought('=favorite')
const pageSize = 512
const nonRoot = `node NOT IN (${[GLOBAL_ROOT_TOKEN, ...SYSTEM_ROOT_THOUGHT_IDS].map(id => `X'${id}'`).join(', ')})`
const unhashed = `em_value_hash IS NULL AND em_value IS NOT NULL AND ${nonRoot}`

/** Projects both new winning payloads and rows materialized before em installed its schema. */
const project = (payload: string) => `
  em_value = json_extract(CAST(${payload} AS TEXT), '$.value'),
  em_created = json_extract(CAST(${payload} AS TEXT), '$.created'),
  em_last_updated = json_extract(CAST(${payload} AS TEXT), '$.lastUpdated'),
  em_updated_by = json_extract(CAST(${payload} AS TEXT), '$.updatedBy'),
  em_value_hash = unhex(json_extract(CAST(${payload} AS TEXT), '$.valueHash'))`

const payloadSchema: PayloadSchema = {
  id: 'em-thought',
  setupSql: `
    DROP TRIGGER IF EXISTS tree_nodes_reachability;
    DROP INDEX IF EXISTS em_lexeme;
    ALTER TABLE tree_nodes ADD COLUMN em_value TEXT;
    ALTER TABLE tree_nodes ADD COLUMN em_created INTEGER;
    ALTER TABLE tree_nodes ADD COLUMN em_last_updated INTEGER;
    ALTER TABLE tree_nodes ADD COLUMN em_updated_by TEXT;
    ALTER TABLE tree_nodes ADD COLUMN em_value_hash BLOB;
    UPDATE tree_nodes SET ${project('p.payload')} FROM tree_payload p WHERE tree_nodes.node = p.node;
    CREATE INDEX em_lexeme ON tree_nodes(em_value_hash, node) WHERE em_value_hash IS NOT NULL;
    CREATE INDEX em_unhashed_values ON tree_nodes(em_value) WHERE ${unhashed};
    CREATE TABLE IF NOT EXISTS em_favorites_order (id INTEGER PRIMARY KEY CHECK (id = 1), contexts TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS em_lexemes (id TEXT PRIMARY KEY NOT NULL, payload_json TEXT NOT NULL);
    INSERT OR IGNORE INTO em_favorites_order SELECT 1, payload_json->'contexts' FROM em_lexemes WHERE id = '${favoritesKey}';
  `,
  projectionSql: `UPDATE tree_nodes SET ${project('?2')} WHERE node = ?1`,
}

// Start each walk at an indexed match. A deleted or missing ancestor ends the path before the global root.
const occurrencePage = `
  SELECT occurrence.node FROM tree_nodes occurrence
  WHERE occurrence.tombstone = 0 AND occurrence.em_value_hash = unhex(request.value->>0)
    AND occurrence.node > unhex(request.value->>1)
    AND EXISTS (
      WITH RECURSIVE ancestors(node, parent) AS (
        SELECT occurrence.node, occurrence.parent
        UNION ALL
        SELECT p.node, p.parent FROM ancestors a JOIN tree_nodes p ON p.node = a.parent WHERE p.tombstone = 0
      )
      SELECT 1 FROM ancestors WHERE node = zeroblob(16)
    )
  ORDER BY occurrence.node LIMIT ${pageSize}`

type Page = {
  seq: number
  favorites: ThoughtId[] | null
  unhashed: string[]
  rows: (Lexeme & { key: string })[]
}

/** Reads complete lexemes from a single materialization, in the requested key order. */
async function getLexemesByIds(client: TreecrdtClient, keys: string[]): Promise<(Lexeme | undefined)[]> {
  if (keys.length === 0) return []
  await client.runner.run('SELECT treecrdt_ensure_materialized()')
  const firstPage = [...new Set(keys)].map(key => [key, ''])
  let requests = firstPage
  let seq: number | undefined
  const lexemes = new Map<string, Lexeme>()
  while (requests.length) {
    const text = await client.runner.getText(
      `WITH pages AS MATERIALIZED (
        SELECT request.value->>0 AS key, (SELECT json_group_array(lower(hex(node))) FROM (${occurrencePage})) AS contexts
        FROM json_each(?1) request
      )
      SELECT json_object('seq', (SELECT head_seq FROM tree_meta),
        'unhashed', (SELECT json_group_array(em_value) FROM (SELECT DISTINCT em_value FROM tree_nodes WHERE ${unhashed} LIMIT ${pageSize})),
        'favorites', (SELECT json(contexts) FROM em_favorites_order WHERE id = 1 AND ?2),
        'rows', json_group_array(json_object(
          'key', pages.key, 'contexts', json(pages.contexts), 'created', t.em_created,
          'lastUpdated', t.em_last_updated, 'updatedBy', t.em_updated_by
        ))) FROM pages JOIN tree_nodes t ON t.node = unhex(pages.contexts->>0)`,
      [JSON.stringify(requests), Number(keys.includes(favoritesKey))],
    )
    const page = JSON.parse(text!) as Page
    if (page.unhashed.length) {
      // Older peers omit valueHash. Match the current value again so a concurrent edit keeps its own projection.
      await client.runner.run(
        `UPDATE tree_nodes SET em_value_hash = unhex(h.value->>1) FROM json_each(?1) h
         WHERE ${unhashed} AND em_value = h.value->>0`,
        [JSON.stringify(page.unhashed.map(value => [value, hashThought(value)]))],
      )
    }
    if (page.unhashed.length || (seq !== undefined && seq !== page.seq)) {
      lexemes.clear()
      requests = firstPage
      seq = undefined
      continue
    }
    seq = page.seq
    requests = []
    for (const { key, contexts, ...metadata } of page.rows) {
      const existing = lexemes.get(key)
      if (existing) existing.contexts.push(...contexts)
      else lexemes.set(key, { ...metadata, contexts })
      if (contexts.length === pageSize) requests.push([key, contexts[pageSize - 1]])
    }
    if (!requests.length && page.favorites && lexemes.has(favoritesKey)) {
      const rank = new Map(page.favorites.map((id, i) => [id, i]))
      lexemes.get(favoritesKey)!.contexts.sort((a, b) => (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity))
    }
  }
  return keys.map(key => lexemes.get(key))
}

export default { favoritesKey, getLexemesByIds, payloadSchema }
