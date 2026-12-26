import { createTreecrdtClient } from '@treecrdt/wa-sqlite'
import type Index from '../../../@types/IndexType'
import type Lexeme from '../../../@types/Lexeme'
import type ThoughtId from '../../../@types/ThoughtId'
import type Timestamp from '../../../@types/Timestamp'
import { EM_TOKEN, SETTINGS_TOKEN, SETTINGS_VALUE } from '../../../constants'
import hashThought from '../../../util/hashThought'
import type { DataProvider } from '../../DataProvider'
import lexemes from '../lexemes'
import { encodeThoughtPayload } from '../payload'
import createTreecrdtThoughtspace from '../runtime'
import { waitForMaterializedThoughtsToStore } from '../sync/materializationQueue'
import createTreecrdtDataProvider, { createIndexedChildrenMap } from '../thoughtspace'

/** Initializes an isolated in-memory TreeCRDT client and thoughtspace for unit tests. */
const treecrdt = createTreecrdtThoughtspace()
const treecrdtThoughtspace = treecrdt.db

/** Initializes the bound in-memory test runtime. */
const initTestThoughtspace = async (): Promise<void> => {
  await treecrdt.init({ storage: 'memory' })
}

const PIN_ID = '00000000000000000000000000000101' as ThoughtId
const FALSE_ID = '00000000000000000000000000000102' as ThoughtId
const PIN_DUPLICATE_ID = '00000000000000000000000000000103' as ThoughtId
const PARENT_ID = '00000000000000000000000000000110' as ThoughtId
const OTHER_PARENT_ID = '00000000000000000000000000000111' as ThoughtId
const THOUGHT_A_ID = '00000000000000000000000000000112' as ThoughtId
const THOUGHT_Y_ID = '00000000000000000000000000000113' as ThoughtId
const THOUGHT_B_ID = '00000000000000000000000000000114' as ThoughtId
const THOUGHT_X_ID = '00000000000000000000000000000115' as ThoughtId

/** Creates a minimal thought fixture for provider-level ordering tests. */
const thought = (id: ThoughtId, parentId: ThoughtId, value: string, rank: number) => ({
  id,
  parentId,
  value,
  rank,
  childrenMap: {},
  created: 1 as Timestamp,
  lastUpdated: 1 as Timestamp,
  updatedBy: 'test',
})

/** Persists thoughts through the real TreeCRDT data provider. */
const persistThoughtsTo = (
  db: Pick<DataProvider, 'updateThoughts'>,
  thoughts: ReturnType<typeof thought>[],
  movePlacements?: Record<ThoughtId, ThoughtId | null>,
) =>
  db.updateThoughts({
    thoughtIndexUpdates: Object.fromEntries(thoughts.map(thought => [thought.id, thought])),
    lexemeIndexUpdates: {},
    movePlacements,
  })

/** Persists thoughts through the shared test thoughtspace. */
const persistThoughts = (
  thoughts: ReturnType<typeof thought>[],
  movePlacements?: Record<ThoughtId, ThoughtId | null>,
) => persistThoughtsTo(treecrdtThoughtspace, thoughts, movePlacements)

afterEach(async () => {
  await treecrdt.drop()
})

it('seeds fixed system thoughts in the TreeCRDT provider', async () => {
  await initTestThoughtspace()

  const em = await treecrdtThoughtspace.getThoughtById(EM_TOKEN)
  expect(em?.childrenMap[SETTINGS_TOKEN]).toBe(SETTINGS_TOKEN)

  const settings = await treecrdtThoughtspace.getThoughtById(SETTINGS_TOKEN)
  expect(settings).toMatchObject({
    id: SETTINGS_TOKEN,
    parentId: EM_TOKEN,
    value: SETTINGS_VALUE,
  })

  const settingsLexeme = await treecrdtThoughtspace.getLexemeById(hashThought(SETTINGS_VALUE))
  expect(settingsLexeme?.contexts).toEqual([SETTINGS_TOKEN])
})

it('does not write seed operations again when binding a seeded client', async () => {
  const client = await createTreecrdtClient({ docId: 'seeded-client', payloadSchema: lexemes.payloadSchema })
  const replicaId = new Uint8Array(32).fill(1)
  try {
    const close = await createTreecrdtDataProvider().bindClient(client, replicaId)
    const operations = await client.ops.all()
    await close()
    await createTreecrdtDataProvider().bindClient(client, replicaId)
    await expect(client.ops.all()).resolves.toEqual(operations)
  } finally {
    await client.drop()
  }
})

it('preserves requested order, duplicates, and missing entries when reading persisted thoughts and lexemes', async () => {
  await initTestThoughtspace()
  await treecrdtThoughtspace.updateThoughts({
    thoughtIndexUpdates: { [PARENT_ID]: thought(PARENT_ID, EM_TOKEN, 'parent', 0) },
    lexemeIndexUpdates: {
      [hashThought('parent')]: {
        contexts: [PARENT_ID],
        created: 1 as Timestamp,
        lastUpdated: 1 as Timestamp,
        updatedBy: 'test',
      },
    },
  })

  await expect(treecrdtThoughtspace.getThoughtById(OTHER_PARENT_ID)).resolves.toBeUndefined()
  await expect(treecrdtThoughtspace.getLexemeById(hashThought('missing'))).resolves.toBeUndefined()

  const thoughts = await treecrdtThoughtspace.getThoughtsByIds([PARENT_ID, OTHER_PARENT_ID, SETTINGS_TOKEN, PARENT_ID])
  expect(thoughts.map(thought => thought?.id)).toEqual([PARENT_ID, undefined, SETTINGS_TOKEN, PARENT_ID])

  const lexemes = await treecrdtThoughtspace.getLexemesByIds(
    ['parent', 'missing', SETTINGS_VALUE, 'parent'].map(hashThought),
  )
  expect(lexemes.map(lexeme => lexeme?.contexts)).toEqual([[PARENT_ID], undefined, [SETTINGS_TOKEN], [PARENT_ID]])
})

it('returns only occurrences with a live path to the root and takes metadata from the first live occurrence', async () => {
  await initTestThoughtspace()
  await persistThoughts([
    thought(PARENT_ID, EM_TOKEN, 'branch', 0),
    thought(OTHER_PARENT_ID, PARENT_ID, 'nested', 0),
    { ...thought(THOUGHT_A_ID, OTHER_PARENT_ID, 'Cats', 0), updatedBy: 'nested author' },
    { ...thought(THOUGHT_B_ID, EM_TOKEN, 'cat', 1), updatedBy: 'surviving author' },
  ])
  const key = hashThought('cat')
  await expect(treecrdtThoughtspace.getLexemeById(key)).resolves.toMatchObject({
    contexts: [THOUGHT_A_ID, THOUGHT_B_ID],
    updatedBy: 'nested author',
  })

  await treecrdtThoughtspace.updateThoughts({ thoughtIndexUpdates: { [PARENT_ID]: null }, lexemeIndexUpdates: {} })
  await expect(treecrdtThoughtspace.getLexemeById(key)).resolves.toMatchObject({
    contexts: [THOUGHT_B_ID],
    updatedBy: 'surviving author',
  })

  await persistThoughts([thought(OTHER_PARENT_ID, EM_TOKEN, 'nested', 0)], { [OTHER_PARENT_ID]: null })
  await expect(treecrdtThoughtspace.getLexemeById(key)).resolves.toMatchObject({
    contexts: [THOUGHT_A_ID, THOUGHT_B_ID],
    updatedBy: 'nested author',
  })
})

it('does not delete persisted lexemes when freeing cache', async () => {
  await initTestThoughtspace()

  const settingsKey = hashThought(SETTINGS_VALUE)
  await treecrdtThoughtspace.freeLexeme(settingsKey)

  const settingsLexeme = await treecrdtThoughtspace.getLexemeById(settingsKey)
  expect(settingsLexeme?.contexts).toEqual([SETTINGS_TOKEN])
})

it('does not require an initialized TreeCRDT client when freeing lexeme cache', async () => {
  await expect(treecrdtThoughtspace.freeLexeme(hashThought('missing'))).resolves.toBeUndefined()
})

it('uses indexed attribute values as childrenMap keys without changing TreeCRDT node ids', async () => {
  const valueById = {
    [PIN_ID]: '=pin',
    [PIN_DUPLICATE_ID]: '=pin',
  }

  const childrenMap = createIndexedChildrenMap([PIN_ID, PIN_DUPLICATE_ID, FALSE_ID], valueById)

  expect(childrenMap['=pin']).toBe(PIN_ID)
  expect(childrenMap[PIN_DUPLICATE_ID]).toBe(PIN_DUPLICATE_ID)
  expect(childrenMap[FALSE_ID]).toBe(FALSE_ID)
  expect(childrenMap.false).toBeUndefined()
  expect(Object.values(childrenMap)).toEqual([PIN_ID, PIN_DUPLICATE_ID, FALSE_ID])
})

it('keys an attribute under its new parent and drops the key once it is renamed', async () => {
  await initTestThoughtspace()
  await persistThoughts([thought(PARENT_ID, EM_TOKEN, 'parent', 0), thought(OTHER_PARENT_ID, EM_TOKEN, 'other', 1)])
  await persistThoughts([thought(PIN_ID, PARENT_ID, '=pin', 0)])

  await persistThoughts([thought(PIN_ID, OTHER_PARENT_ID, '=pin', 0)], { [PIN_ID]: null })
  // The attribute index catches up after the write; waiting for idle includes it.
  await treecrdt.waitForIdle()
  expect((await treecrdtThoughtspace.getThoughtById(OTHER_PARENT_ID))?.childrenMap['=pin']).toBe(PIN_ID)

  await persistThoughts([thought(PIN_ID, OTHER_PARENT_ID, 'pin', 0)])
  await treecrdt.waitForIdle()
  expect((await treecrdtThoughtspace.getThoughtById(OTHER_PARENT_ID))?.childrenMap['=pin']).toBeUndefined()
})

it('falls back to rank placement when explicit afterId is stale', async () => {
  await initTestThoughtspace()

  await persistThoughts([thought(PARENT_ID, EM_TOKEN, 'parent', 0), thought(OTHER_PARENT_ID, EM_TOKEN, 'other', 1)])
  await persistThoughts([thought(THOUGHT_A_ID, PARENT_ID, 'a', 0)])
  await persistThoughts([thought(THOUGHT_Y_ID, PARENT_ID, 'y', 1)])
  await persistThoughts([thought(THOUGHT_B_ID, PARENT_ID, 'b', 2)])
  await persistThoughts([thought(THOUGHT_X_ID, PARENT_ID, 'x', 3)])

  await persistThoughts([thought(THOUGHT_Y_ID, OTHER_PARENT_ID, 'y', 0)], {
    [THOUGHT_Y_ID]: null,
  })

  await expect(
    persistThoughts([thought(THOUGHT_X_ID, PARENT_ID, 'x', 1)], {
      [THOUGHT_X_ID]: THOUGHT_Y_ID,
    }),
  ).resolves.toBeDefined()

  const parent = await treecrdtThoughtspace.getThoughtById(PARENT_ID)
  expect(Object.values(parent?.childrenMap ?? {})).toEqual([THOUGHT_A_ID, THOUGHT_X_ID, THOUGHT_B_ID])
})

it('excludes the moving thought from stale rank placement', async () => {
  await initTestThoughtspace()

  await persistThoughts([thought(PARENT_ID, EM_TOKEN, 'parent', 0), thought(OTHER_PARENT_ID, EM_TOKEN, 'other', 1)])
  await persistThoughts([thought(THOUGHT_X_ID, PARENT_ID, 'x', 0)])
  await persistThoughts([thought(THOUGHT_Y_ID, PARENT_ID, 'y', 1)])
  await persistThoughts([thought(THOUGHT_A_ID, PARENT_ID, 'a', 2)])

  await persistThoughts([thought(THOUGHT_Y_ID, OTHER_PARENT_ID, 'y', 0)], {
    [THOUGHT_Y_ID]: null,
  })

  await expect(
    persistThoughts([thought(THOUGHT_X_ID, PARENT_ID, 'x', 1)], {
      [THOUGHT_X_ID]: THOUGHT_Y_ID,
    }),
  ).resolves.toBeDefined()

  const parent = await treecrdtThoughtspace.getThoughtById(PARENT_ID)
  expect(Object.values(parent?.childrenMap ?? {})).toEqual([THOUGHT_X_ID, THOUGHT_A_ID])
})

// https://github.com/cybersemics/em/pull/4325#issuecomment-5248342036
it('reads sibling order once per thought when inserting a wide batch', async () => {
  const client = await createTreecrdtClient({ docId: 'wide-batch', payloadSchema: lexemes.payloadSchema })
  const provider = createTreecrdtDataProvider()

  try {
    await provider.bindClient(client, new Uint8Array(32).fill(1))
    await persistThoughtsTo(provider.db, [thought(PARENT_ID, EM_TOKEN, 'parent', 0)])

    const childIds = Array.from({ length: 40 }, (_, index) => (index + 512).toString(16).padStart(32, '0') as ThoughtId)
    const nodeSpy = vi.spyOn(client.tree, 'node')

    await persistThoughtsTo(
      provider.db,
      childIds.map((id, index) => thought(id, PARENT_ID, `child-${index}`, index + 0.5)),
    )

    // Each sibling-order read goes through the parent's node.
    expect(nodeSpy.mock.calls.filter(([id]) => id === PARENT_ID)).toHaveLength(childIds.length)
    const children = await client.tree.node(PARENT_ID).children()
    expect(children.map(child => child.id)).toEqual(childIds)
  } finally {
    await client.drop()
  }
})

it('queues writes issued before initialization and applies them to the bound client', async () => {
  let writeSettled = false
  const write = persistThoughts([thought(PARENT_ID, EM_TOKEN, 'queued', 0)]).finally(() => {
    writeSettled = true
  })

  await Promise.resolve()
  expect(writeSettled).toBe(false)

  await initTestThoughtspace()
  await expect(write).resolves.toBeDefined()
  await expect(treecrdtThoughtspace.getThoughtById(PARENT_ID)).resolves.toMatchObject({ value: 'queued' })
})

it('keeps separately created thoughtspace instances isolated', async () => {
  const first = createTreecrdtThoughtspace()
  const second = createTreecrdtThoughtspace()

  try {
    await first.init({ storage: 'memory' })
    await second.init({ storage: 'memory' })

    await persistThoughtsTo(first.db, [thought(PARENT_ID, EM_TOKEN, 'first', 0)])
    await persistThoughtsTo(second.db, [thought(PARENT_ID, EM_TOKEN, 'second', 0)])

    await expect(first.db.getThoughtById(PARENT_ID)).resolves.toMatchObject({ value: 'first' })
    await expect(second.db.getThoughtById(PARENT_ID)).resolves.toMatchObject({ value: 'second' })
  } finally {
    await first.drop()
    await second.drop()
  }
})

it('resumes from its cursor after an interrupted index update', async () => {
  const client = await createTreecrdtClient({ docId: 'partial-index-update', payloadSchema: lexemes.payloadSchema })
  const replicaId = new Uint8Array(32).fill(1)
  try {
    const close = await createTreecrdtDataProvider().bindClient(client, replicaId)
    await close()
    // A commit that no provider indexed: the state the app leaves when it stops before the index update.
    const payload = encodeThoughtPayload({
      value: '=pin',
      valueHash: hashThought('=pin'),
      created: 1,
      lastUpdated: 1,
      updatedBy: 'test',
    })
    await client.local.insert(replicaId, EM_TOKEN, PIN_ID, { type: 'last' }, payload)

    const reopened = createTreecrdtDataProvider()
    const closeReopened = await reopened.bindClient(client, replicaId)
    expect((await reopened.db.getThoughtById(EM_TOKEN))?.childrenMap['=pin']).toBe(PIN_ID)
    await expect(reopened.db.getLexemeById(hashThought('=pin'))).resolves.toMatchObject({ contexts: [PIN_ID] })
    await closeReopened()
  } finally {
    await client.drop()
  }
})

/** Seeds two branches before attaching a bridge. Only requested lexemes enter the cache. */
const withLexemeCache = async (
  run: (fixture: {
    client: Awaited<ReturnType<typeof createTreecrdtClient>>
    replicaId: Uint8Array
    db: ReturnType<typeof createTreecrdtDataProvider>['db']
    cache: Index<Lexeme>
  }) => Promise<void>,
) => {
  const client = await createTreecrdtClient({ docId: 'lexeme-cache', payloadSchema: lexemes.payloadSchema })
  const replicaId = new Uint8Array(32).fill(1)
  try {
    const seed = createTreecrdtDataProvider()
    const closeSeed = await seed.bindClient(client, replicaId)
    await persistThoughtsTo(seed.db, [
      thought(PARENT_ID, EM_TOKEN, 'left', 0),
      thought(OTHER_PARENT_ID, EM_TOKEN, 'right', 1),
      thought(THOUGHT_A_ID, PARENT_ID, 'branch', 0),
      thought(THOUGHT_Y_ID, THOUGHT_A_ID, 'plum', 0),
      thought(THOUGHT_B_ID, EM_TOKEN, 'plum', 2),
      thought(THOUGHT_X_ID, EM_TOKEN, 'pear', 3),
      thought(PIN_ID, THOUGHT_A_ID, '=favorite', 1),
    ])
    await closeSeed()

    const cache: Index<Lexeme> = {}
    const provider = createTreecrdtDataProvider()
    const close = await provider.bindClient(client, replicaId, {
      getSnapshot: () => ({ thoughtIndex: {}, lexemeIndex: { ...cache } }),
      apply: ({ lexemeIndex }) => {
        for (const [key, value] of Object.entries(lexemeIndex)) {
          if (value) cache[key] = value
          else delete cache[key]
        }
      },
    })
    try {
      await run({ client, replicaId, db: provider.db, cache })
    } finally {
      await close()
    }
  } finally {
    await client.drop()
  }
}

it('follows a moved subtree to its new parent and restores even its last hidden occurrence', async () => {
  await withLexemeCache(async ({ client, replicaId, db, cache }) => {
    const plum = hashThought('plum')
    const favorite = hashThought('=favorite')
    const pear = hashThought('pear')
    for (const key of [plum, favorite, pear]) cache[key] = (await db.getLexemeById(key))!

    // A move between live parents changes no memberships, but the next delete depends on it.
    await client.local.move(replicaId, THOUGHT_A_ID, OTHER_PARENT_ID, { type: 'last' })
    await waitForMaterializedThoughtsToStore()
    expect(cache[plum].contexts).toEqual([THOUGHT_Y_ID, THOUGHT_B_ID])

    const reads = vi.spyOn(client.runner, 'getText')
    await client.local.delete(replicaId, PARENT_ID)
    await waitForMaterializedThoughtsToStore()
    expect(JSON.stringify(reads.mock.calls)).not.toContain(plum)
    reads.mockClear()
    await client.local.delete(replicaId, OTHER_PARENT_ID)
    await waitForMaterializedThoughtsToStore()
    expect(cache[plum].contexts).toEqual([THOUGHT_B_ID])
    expect(cache[favorite]).toBeUndefined()
    expect(JSON.stringify(reads.mock.calls)).not.toContain(pear)

    // The local provider emits a restore without any explicit lexeme updates for the descendants.
    await persistThoughtsTo(db, [thought(OTHER_PARENT_ID, EM_TOKEN, 'right', 1)])
    await waitForMaterializedThoughtsToStore()
    expect(cache[plum].contexts).toEqual([THOUGHT_Y_ID, THOUGHT_B_ID])
    expect(cache[favorite].contexts).toEqual([PIN_ID])
  })
})

it('discovers a blocked path on first read and drops it on explicit eviction', async () => {
  await withLexemeCache(async ({ db, cache }) => {
    const plum = hashThought('plum')
    await db.updateThoughts({ thoughtIndexUpdates: { [PARENT_ID]: null }, lexemeIndexUpdates: {} })
    await waitForMaterializedThoughtsToStore()
    cache[plum] = (await db.getLexemeById(plum))!
    expect(cache[plum].contexts).toEqual([THOUGHT_B_ID])
    await persistThoughtsTo(db, [thought(PARENT_ID, EM_TOKEN, 'left', 0)])
    await waitForMaterializedThoughtsToStore()
    expect(cache[plum].contexts).toEqual([THOUGHT_Y_ID, THOUGHT_B_ID])

    await db.freeLexeme(plum)
    delete cache[plum]
    await db.updateThoughts({ thoughtIndexUpdates: { [PARENT_ID]: null }, lexemeIndexUpdates: {} })
    await waitForMaterializedThoughtsToStore()
    expect(cache[plum]).toBeUndefined()
  })
})

it('refreshes both keys when an unloaded occurrence changes value and removes a cleared payload', async () => {
  await withLexemeCache(async ({ client, replicaId, db, cache }) => {
    const plum = hashThought('plum')
    const pear = hashThought('pear')
    for (const key of [plum, pear]) cache[key] = (await db.getLexemeById(key))!
    const payload = encodeThoughtPayload({
      value: 'pear',
      valueHash: pear,
      created: 1,
      lastUpdated: 2,
      updatedBy: 'new author',
    })
    await client.local.payload(replicaId, THOUGHT_Y_ID, payload)
    await waitForMaterializedThoughtsToStore()
    expect(cache[plum].contexts).toEqual([THOUGHT_B_ID])
    expect(cache[pear].contexts).toEqual([THOUGHT_Y_ID, THOUGHT_X_ID])
    expect(cache[pear].updatedBy).toBe('new author')

    await client.local.payload(replicaId, THOUGHT_Y_ID, null)
    await waitForMaterializedThoughtsToStore()
    expect(cache[pear].contexts).toEqual([THOUGHT_X_ID])
    expect(cache[pear].updatedBy).toBe('test')
  })
})

it('retries a first lookup if its newly discovered ancestor is deleted during the read', async () => {
  await withLexemeCache(async ({ client, db }) => {
    const plum = hashThought('plum')
    const getText = client.runner.getText.bind(client.runner)
    let deleted = false
    const reads = vi.spyOn(client.runner, 'getText').mockImplementation(async (sql, args) => {
      const result = await getText(sql, args)
      if (!deleted && JSON.stringify(args).includes(plum)) {
        deleted = true
        await db.updateThoughts({ thoughtIndexUpdates: { [PARENT_ID]: null }, lexemeIndexUpdates: {} })
      }
      return result
    })
    try {
      expect((await db.getLexemeById(plum))?.contexts).toEqual([THOUGHT_B_ID])
      await waitForMaterializedThoughtsToStore()
    } finally {
      reads.mockRestore()
    }
  })
})

it('refreshes dependent visibility only when a rename changes whether the ancestor is an attribute', async () => {
  await withLexemeCache(async ({ client, db, cache }) => {
    const plum = hashThought('plum')
    const pear = hashThought('pear')
    for (const key of [plum, pear]) cache[key] = (await db.getLexemeById(key))!
    const reads = vi.spyOn(client.runner, 'getText')

    await persistThoughtsTo(db, [thought(PARENT_ID, EM_TOKEN, 'renamed', 0)])
    await waitForMaterializedThoughtsToStore()
    expect(JSON.stringify(reads.mock.calls)).not.toContain(plum)

    await persistThoughtsTo(db, [thought(PARENT_ID, EM_TOKEN, '=archive', 0)])
    await waitForMaterializedThoughtsToStore()
    expect(cache[plum].contexts).toEqual([THOUGHT_Y_ID, THOUGHT_B_ID])
    expect(cache[plum].hiddenContexts).toEqual({ [THOUGHT_Y_ID]: true })

    // Formatted text hashes to the same key but is not an attribute.
    await persistThoughtsTo(db, [thought(PARENT_ID, EM_TOKEN, '<b>=archive</b>', 0)])
    await waitForMaterializedThoughtsToStore()
    expect(cache[plum].hiddenContexts).toBeUndefined()
    expect(JSON.stringify(reads.mock.calls)).not.toContain(pear)
  })
})
