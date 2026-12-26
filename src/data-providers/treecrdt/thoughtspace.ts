import type { Operation } from '@treecrdt/interface'
import type { TreecrdtClient } from '@treecrdt/wa-sqlite'
import _ from 'lodash'
import type Index from '../../@types/IndexType'
import type Lexeme from '../../@types/Lexeme'
import type Thought from '../../@types/Thought'
import type ThoughtId from '../../@types/ThoughtId'
import type Timestamp from '../../@types/Timestamp'
import { EM_TOKEN, GLOBAL_ROOT_TOKEN, ROOT_PARENT_ID, SETTINGS_TOKEN, SETTINGS_VALUE } from '../../constants'
import testFlags from '../../e2e/testFlags'
import { childrenMapKey } from '../../util/createChildrenMap'
import hashThought from '../../util/hashThought'
import sleep from '../../util/sleep'
import type { DataProvider } from '../DataProvider'
import type { ThoughtspaceMaterializationBridge } from '../thoughtspace'
import {
  clearAttributeChildren,
  getAttributeChildrenByParent,
  refreshAttributeChildrenFromChanges,
} from './attributeChildren'
import lexemes from './lexemes'
import { decodeThoughtPayload, encodeThoughtPayload } from './payload'
import { enqueueMaterializedThoughtsToStore } from './sync'
import { enqueueMaterializedThoughtsToStoreWork } from './sync/materializationQueue'
import { SYSTEM_ROOT_THOUGHT_IDS } from './systemThoughtIds'
import {
  createTreecrdtLocalWriteOptions,
  isTreecrdtLocalMaterialization,
  waitForTreecrdtWriteBarrier,
} from './writeBarrier'

type TreecrdtPlacement = { type: 'first' } | { type: 'last' } | { type: 'after'; after: ThoughtId }

type TreecrdtClientIdentity = Readonly<{
  client: TreecrdtClient
  replicaId: Uint8Array
}>

type TreecrdtClientDataProvider = Pick<
  DataProvider,
  | 'getLexemeById'
  | 'getLexemesByIds'
  | 'clearLexemeCache'
  | 'freeLexeme'
  | 'getThoughtById'
  | 'getThoughtsByIds'
  | 'updateThoughts'
>

/** Creates the private provider-readiness state used by writes that race startup. */
const createProviderReadiness = () => {
  let resolve!: (db: TreecrdtClientDataProvider) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<TreecrdtClientDataProvider>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })

  // A public write observes this rejection. This catch only prevents an unhandled rejection when no write was waiting.
  void promise.catch(() => undefined)

  return { promise, reject, resolve }
}

/** Creates em's childrenMap read-model index while preserving TreeCRDT's strict child ids as values. */
export const createIndexedChildrenMap = (
  childIds: ThoughtId[],
  attributeValueByChildId: Index<string>,
): Index<ThoughtId> => {
  const childrenMap: Index<ThoughtId> = {}
  for (const childId of childIds) {
    const value = attributeValueByChildId[childId]
    childrenMap[value ? childrenMapKey(childrenMap, { id: childId, value }) : childId] = childId
  }
  return childrenMap
}

/** Injects delayed TreeCRDT reads for e2e tests that exercise slow local materialization after refresh. */
const waitForTestReplicationDelay = async (): Promise<void> => {
  if (testFlags.replicationDelay > 0) {
    await sleep(testFlags.replicationDelay)
  }
}

/** Fetches a thought by ID from the given TreeCRDT client. */
const getThoughtByIdFromClient = async (client: TreecrdtClient, id: ThoughtId): Promise<Thought | undefined> => {
  const node = client.tree.node(id)
  const payloadBytes = await node.payload()
  if (payloadBytes === null) return undefined

  const payload = decodeThoughtPayload(payloadBytes)

  const parent = await node.parent()
  const parentId: ThoughtId = parent ? (parent.id as ThoughtId) : (ROOT_PARENT_ID as ThoughtId)
  const siblingIds = parent ? (await parent.children()).map(sibling => sibling.id) : []
  const rank = Math.max(0, siblingIds.indexOf(id))

  const childIds = (await node.children()).map(child => child.id as ThoughtId)
  const childrenMap = createIndexedChildrenMap(childIds, await getAttributeChildrenByParent(client, id))

  const thought: Thought = {
    id,
    value: payload.value,
    rank,
    created: payload.created as Timestamp,
    lastUpdated: payload.lastUpdated as Timestamp,
    updatedBy: payload.updatedBy,
    parentId,
    childrenMap,
    ...(payload.archived !== undefined && { archived: payload.archived as Timestamp }),
  }

  return thought
}

/** Converts em's root parent id to TreeCRDT's global root id. */
const treeParentId = (id: ThoughtId): ThoughtId => (id === ROOT_PARENT_ID ? GLOBAL_ROOT_TOKEN : id)

/**
 * Derives TreeCRDT relative placement from em's numeric rank payload.
 * This is the compatibility bridge while the app still treats rank as canonical display order.
 * TODO: Remove when create/import/newThought paths pass explicit placement and selectors read provider-backed order.
 */
const getRankPlacement = async (
  client: TreecrdtClient,
  parentId: ThoughtId,
  thoughtId: ThoughtId,
  rank: number,
): Promise<TreecrdtPlacement> => {
  const childIds = (await client.tree.node(parentId).children()).map(child => child.id)
  const afterId = childIds.reduce<ThoughtId | undefined>(
    (previousId, childId, index) => (childId !== thoughtId && index < rank ? (childId as ThoughtId) : previousId),
    undefined,
  )

  return afterId ? { type: 'after', after: afterId } : { type: 'first' }
}

/** Resolves caller-provided TreeCRDT placement, falling back to rank when old callers or stale siblings omit it. */
const getTreecrdtPlacement = async (
  client: TreecrdtClient,
  thoughtId: ThoughtId,
  thought: Thought,
  movePlacements?: Index<ThoughtId | null>,
  options?: { requireExplicit?: boolean },
): Promise<TreecrdtPlacement> => {
  const parentId = treeParentId(thought.parentId)

  if (!movePlacements || !Object.prototype.hasOwnProperty.call(movePlacements, thoughtId)) {
    if (options?.requireExplicit) {
      throw new Error(`TreeCRDT move for ${thoughtId} requires explicit placement.`)
    }
    return getRankPlacement(client, parentId, thoughtId, thought.rank)
  }

  const afterId = movePlacements[thoughtId]
  if (afterId == null) return { type: 'first' }
  if (afterId === thoughtId) throw new Error(`TreeCRDT move for ${thoughtId} cannot be placed after itself.`)

  if ((await client.tree.node(afterId).parent())?.id !== parentId) {
    return getRankPlacement(client, parentId, thoughtId, thought.rank)
  }

  return { type: 'after', after: afterId }
}

/** Applies thought index updates and move placements to one exact TreeCRDT client. */
const updateThoughtsForClient = async (
  { client, replicaId }: TreecrdtClientIdentity,
  { thoughtIndexUpdates, lexemeIndexUpdates, movePlacements }: Parameters<DataProvider['updateThoughts']>[0],
) => {
  const ops: Operation[] = []

  const updates: Index<Thought> = {}
  const deletes: ThoughtId[] = []

  for (const [id, thought] of Object.entries(thoughtIndexUpdates)) {
    const thoughtId = id as ThoughtId
    if (thought === null) {
      deletes.push(thoughtId)
    } else {
      updates[thoughtId] = thought
    }
  }

  for (const [id, thought] of Object.entries(updates)) {
    const thoughtId = id as ThoughtId
    const payloadBytes = encodeThoughtPayload({
      value: thought.value,
      valueHash:
        thoughtId === GLOBAL_ROOT_TOKEN || SYSTEM_ROOT_THOUGHT_IDS.some(id => id === thoughtId)
          ? undefined
          : hashThought(thought.value),
      created: thought.created,
      lastUpdated: thought.lastUpdated,
      updatedBy: thought.updatedBy,
      ...(thought.archived !== undefined && { archived: thought.archived }),
    })

    const exists = (await client.tree.get(thoughtId)) !== undefined
    const parentId = treeParentId(thought.parentId)

    if (!exists) {
      const placement = await getTreecrdtPlacement(client, thoughtId, thought, movePlacements)
      ops.push(
        await client.local.insert(
          replicaId,
          parentId,
          thoughtId,
          placement,
          payloadBytes,
          createTreecrdtLocalWriteOptions(),
        ),
      )
    } else {
      const existing = await getThoughtByIdFromClient(client, thoughtId)
      if (!existing) continue

      const parentChanged = existing.parentId !== thought.parentId
      const orderChanged = thoughtId in (movePlacements || {})
      if (parentChanged || orderChanged) {
        const placement = await getTreecrdtPlacement(client, thoughtId, thought, movePlacements, {
          requireExplicit: true,
        })
        ops.push(await client.local.move(replicaId, thoughtId, parentId, placement, createTreecrdtLocalWriteOptions()))
      }

      const payloadChanged =
        existing.value !== thought.value ||
        existing.created !== thought.created ||
        existing.lastUpdated !== thought.lastUpdated ||
        existing.updatedBy !== thought.updatedBy ||
        existing.archived !== thought.archived

      if (payloadChanged) {
        ops.push(await client.local.payload(replicaId, thoughtId, payloadBytes, createTreecrdtLocalWriteOptions()))
      }
    }
  }

  // Moves out of a deleted parent must precede its delete, so its knownState covers the move.
  for (const id of deletes) {
    ops.push(await client.local.delete(replicaId, id, createTreecrdtLocalWriteOptions()))
  }

  if (lexemes.favoritesKey in lexemeIndexUpdates) {
    await client.runner.run('INSERT OR REPLACE INTO em_favorites_order VALUES (1, ?1)', [
      JSON.stringify(lexemeIndexUpdates[lexemes.favoritesKey]?.contexts ?? []),
    ])
  }
  return ops
}

const ROOT_PAYLOAD = encodeThoughtPayload({
  value: GLOBAL_ROOT_TOKEN,
  created: 0,
  lastUpdated: 0,
  updatedBy: '',
})

/** Seeds TreeCRDT storage for an em thoughtspace. */
const initializeThoughtspaceStorage = async (client: TreecrdtClient, replicaId: Uint8Array): Promise<void> => {
  // Ensure root has payload so getThoughtById can use the generic path.
  if ((await client.tree.root.payload()) === null) {
    await client.local.payload(replicaId, GLOBAL_ROOT_TOKEN, ROOT_PAYLOAD, createTreecrdtLocalWriteOptions())
  }
  for (const id of SYSTEM_ROOT_THOUGHT_IDS) {
    if (!(await client.tree.get(id))) {
      const now = Date.now()
      await client.local.insert(
        replicaId,
        GLOBAL_ROOT_TOKEN,
        id,
        { type: 'last' },
        encodeThoughtPayload({
          value: id,
          created: now,
          lastUpdated: now,
          updatedBy: '',
        }),
        createTreecrdtLocalWriteOptions(),
      )
    }
  }

  let settingsId: ThoughtId | null = null
  for (const child of await client.tree.node(EM_TOKEN).children()) {
    const payloadBytes = await child.payload()
    if (!payloadBytes) continue
    const payload = decodeThoughtPayload(payloadBytes)
    if (payload.value === SETTINGS_VALUE) {
      settingsId = child.id as ThoughtId
      break
    }
  }

  if (!settingsId && (await client.tree.node(SETTINGS_TOKEN).parent())?.id === EM_TOKEN) {
    settingsId = SETTINGS_TOKEN
  }

  if (!settingsId) {
    const now = Date.now()
    await client.local.insert(
      replicaId,
      EM_TOKEN,
      SETTINGS_TOKEN,
      { type: 'last' },
      encodeThoughtPayload({
        value: SETTINGS_VALUE,
        valueHash: hashThought(SETTINGS_VALUE),
        created: now,
        lastUpdated: now,
        updatedBy: '',
      }),
      createTreecrdtLocalWriteOptions(),
    )
  }
}

/** Creates a data provider whose operations are permanently bound to one TreeCRDT client. */
const createClientDataProvider = (
  identity: TreecrdtClientIdentity,
  index: ReturnType<typeof lexemes.createIndex>,
  bridge?: ThoughtspaceMaterializationBridge,
) => {
  const { client } = identity
  const pendingKeys = new Set<string>()
  let refreshQueued = false

  /** Reads the affected keys and protects optimistic edits made while the worker was reading. */
  const readUpdates = async (requested: Set<string>, before: Index<Lexeme>) => {
    if (!bridge || !requested.size) return {}
    const keys = [...requested]
    const result = await index.getLexemesByIds(keys)
    const current = bridge.getSnapshot().lexemeIndex
    const changes: Index<Lexeme | null> = {}
    keys.forEach((key, i) => {
      const previous = before[key]
      const next = result[i]
      if (previous === current[key] && !_.isEqual(previous, next)) changes[key] = next ?? null
    })
    return changes
  }

  /** Coalesces explicit optimistic keys with dependencies of all changes in the write batch. */
  const queueRefresh = (keys: Iterable<string>) => {
    if (!bridge) return
    for (const key of keys) pendingKeys.add(key)
    if (!pendingKeys.size || refreshQueued) return
    refreshQueued = true
    void enqueueMaterializedThoughtsToStoreWork(async () => {
      try {
        await waitForTreecrdtWriteBarrier()
      } finally {
        refreshQueued = false
      }
      const requested = new Set(pendingKeys)
      pendingKeys.clear()
      try {
        const changes = await readUpdates(requested, bridge.getSnapshot().lexemeIndex)
        if (Object.keys(changes).length) await bridge.apply({ thoughtIndex: {}, lexemeIndex: changes })
      } catch (error) {
        requested.forEach(key => pendingKeys.add(key))
        throw error
      }
    }).catch(err => console.error('TreeCRDT lexeme refresh failed', err))
  }

  const db: TreecrdtClientDataProvider = {
    getLexemeById: async key => (await index.getLexemesByIds([key]))[0],
    getLexemesByIds: index.getLexemesByIds,
    clearLexemeCache: () => {
      pendingKeys.clear()
      index.clear()
    },
    freeLexeme: async key => {
      pendingKeys.delete(key)
      index.forget(key)
    },
    getThoughtById: id => getThoughtByIdFromClient(client, id),
    getThoughtsByIds: async ids => {
      await waitForTestReplicationDelay()
      return Promise.all(ids.map(id => getThoughtByIdFromClient(client, id)))
    },
    updateThoughts: async updates => {
      const ops = await updateThoughtsForClient(identity, updates)
      if (ops.length || lexemes.favoritesKey in updates.lexemeIndexUpdates) {
        queueRefresh(Object.keys(updates.lexemeIndexUpdates))
      }
      return ops
    },
  }
  return { db, queueRefresh, readUpdates }
}

/** Bump when an index is added or changes, so databases indexed by an older version are rebuilt once. */
const INDEX_VERSION = 1

/**
 * Creates the stable app-facing TreeCRDT data provider.
 *
 * The runtime supplies its client during initialization. Writes that race initialization wait for it; a failed
 * initialization or drop rejects those writes so a later initialization can start cleanly.
 */
const createTreecrdtDataProvider = () => {
  let activeDb: TreecrdtClientDataProvider | null = null
  let providerReadiness = createProviderReadiness()

  /** Returns the active client provider for reads that are only valid after runtime initialization. */
  const getActiveDb = (): TreecrdtClientDataProvider => {
    if (!activeDb) throw new Error('TreeCRDT DataProvider: init not called')
    return activeDb
  }

  /** Dispatches public writes to the client provider that becomes ready for them. */
  const updateThoughts: DataProvider['updateThoughts'] = async updates =>
    (await providerReadiness.promise).updateThoughts(updates)

  /** Clears the current client provider, rejects startup writes, and creates fresh readiness state. */
  const resetBinding = (reason: unknown): void => {
    providerReadiness.reject(reason)
    activeDb = null
    providerReadiness = createProviderReadiness()
  }

  const db = {
    name: 'treecrdt',
    getLexemeById: key => getActiveDb().getLexemeById(key),
    getLexemesByIds: keys => getActiveDb().getLexemesByIds(keys),
    getThoughtById: id => getActiveDb().getThoughtById(id),
    getThoughtsByIds: ids => getActiveDb().getThoughtsByIds(ids),
    updateThoughts,
    // Freeing cache entries remains a no-op before initialization.
    freeThought: async _id => undefined,
    clearLexemeCache: () => activeDb?.clearLexemeCache?.(),
    freeLexeme: async key => activeDb?.freeLexeme(key),
  } satisfies Omit<DataProvider, 'clear'>

  /** Seeds the supplied client, creates its provider, and then releases queued startup writes. */
  const bindClient = async (
    client: TreecrdtClient,
    replicaId: Uint8Array,
    materialization?: ThoughtspaceMaterializationBridge,
  ): Promise<() => Promise<void>> => {
    if (activeDb) throw new Error('TreeCRDT DataProvider: client already bound')
    await initializeThoughtspaceStorage(client, replicaId)

    // The derived indexes (attribute children) follow TreeCRDT's change events. TreeCRDT remembers how far they
    // got, so a gap such as startup or a failed update is caught up without rebuilding.
    const indexes = await client.onMaterializedDurable(
      'em-derived-indexes',
      event => refreshAttributeChildrenFromChanges(client, event.changes),
      {
        version: INDEX_VERSION,
        reset: () => clearAttributeChildren(client),
        onError: err => console.error('TreeCRDT derived indexing failed', err),
      },
    )
    /** Resolves once every change materialized so far is indexed. A failed update is logged and retried, not thrown. */
    const indexed = () => indexes.settled().catch(err => console.error('TreeCRDT derived indexing failed', err))
    const index = lexemes.createIndex(client, indexes.settled)
    const {
      db: clientDb,
      queueRefresh,
      readUpdates,
    } = createClientDataProvider({ client, replicaId }, index, materialization)

    const unsubscribeMaterialized = client.onMaterialized(event => {
      // Writes don't wait for the index, so every event queues a wait for it and waiting for idle includes the index.
      void enqueueMaterializedThoughtsToStoreWork(indexed)
      // Optimistic edits cover loaded thoughts only. Both local and remote changes can alter
      // occurrences below an unloaded ancestor, including an implicit restore during Undo.
      const keys = index.affectedKeys(event.changes)
      if (!materialization) return
      if (isTreecrdtLocalMaterialization(event)) {
        queueRefresh(keys)
        return
      }
      void enqueueMaterializedThoughtsToStore(event, {
        bridge: materialization,
        db: clientDb,
        indexed,
        keys,
        readUpdates,
      }).catch(err => console.error('TreeCRDT materialized UI sync failed', err))
    })

    activeDb = clientDb
    providerReadiness.resolve(clientDb)
    // A rebind can retain populated Redux entries that have never been read on this client.
    // Skip initialState's empty root placeholders. Subsequent reads register their own dependencies.
    if (materialization) {
      const retained = materialization.getSnapshot().lexemeIndex
      queueRefresh(Object.keys(retained).filter(key => retained[key].contexts.length))
    }
    return async () => {
      unsubscribeMaterialized()
      await indexes.close()
    }
  }

  return {
    db,
    bindClient,
    resetBinding,
  }
}

export default createTreecrdtDataProvider
