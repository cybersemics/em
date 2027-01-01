import type Index from '../../../../@types/IndexType'
import type Thought from '../../../../@types/Thought'
import type ThoughtId from '../../../../@types/ThoughtId'
import type Timestamp from '../../../../@types/Timestamp'
import { HOME_TOKEN, ROOT_PARENT_ID } from '../../../../constants'
import initialState from '../../../../util/initialState'
import type { DataProvider } from '../../../DataProvider'
import { refreshThoughtsFromMaterializationChanges } from '../materializationThoughtUpdates'

const A_ID = 'a-id' as ThoughtId
const B_ID = 'b-id' as ThoughtId
const C_ID = 'c-id' as ThoughtId
const LEFT_ID = 'left-id' as ThoughtId
const RIGHT_ID = 'right-id' as ThoughtId

/** Creates a childrenMap that preserves the provided insertion order for Object.values. */
const childrenMap = (children: ThoughtId[]): Index<ThoughtId> =>
  Object.fromEntries(children.map(childId => [childId, childId]))

/** Creates a minimal Thought for materialization projection tests. */
const thought = (
  id: ThoughtId,
  value: string,
  rank: number,
  parentId: ThoughtId,
  children: ThoughtId[] = [],
): Thought => ({
  id,
  value,
  rank,
  parentId,
  childrenMap: childrenMap(children),
  created: 0 as Timestamp,
  lastUpdated: 0 as Timestamp,
  updatedBy: '',
})

/** Creates the minimal thoughtspace provider surface needed by refreshThoughtsFromMaterializationChanges. */
const fakeProvider = (thoughts: Index<Thought>): DataProvider => ({
  clear: async () => undefined,
  getLexemeById: async () => undefined,
  getLexemesByIds: async keys => keys.map(() => undefined),
  getThoughtById: async (id: ThoughtId) => thoughts[id],
  getThoughtsByIds: async ids => ids.map(id => thoughts[id]),
  updateThoughts: async () => undefined,
  freeThought: async () => undefined,
  freeLexeme: async () => undefined,
})

/** Converts test state to the provider-facing materialization snapshot. */
const materializationSnapshot = (state: ReturnType<typeof initialState>) => ({
  thoughtIndex: state.thoughts.thoughtIndex,
  lexemeIndex: state.thoughts.lexemeIndex,
})

it('preserves sibling ranks when another move lands after the parent read', async () => {
  const oldParent = thought(HOME_TOKEN, HOME_TOKEN, 0, ROOT_PARENT_ID, [A_ID, B_ID, C_ID])
  const newParent = thought(HOME_TOKEN, HOME_TOKEN, 0, ROOT_PARENT_ID, [C_ID, A_ID, B_ID])
  const thoughtA = thought(A_ID, 'a', 0, HOME_TOKEN)
  const thoughtB = thought(B_ID, 'b', 1, HOME_TOKEN)
  const thoughtC = thought(C_ID, 'c', 2, HOME_TOKEN)
  const state = {
    ...initialState(),
    thoughts: {
      thoughtIndex: {
        [HOME_TOKEN]: oldParent,
        [A_ID]: thoughtA,
        [B_ID]: thoughtB,
        [C_ID]: thoughtC,
      },
      lexemeIndex: {},
    },
  }

  const result = await refreshThoughtsFromMaterializationChanges(
    [{ kind: 'move', node: C_ID, parentBefore: HOME_TOKEN, parentAfter: HOME_TOKEN }],
    fakeProvider({
      [HOME_TOKEN]: newParent,
      [C_ID]: { ...thoughtC, rank: 0 },
      // The parent listed C, A, B. B moved ahead of A before the sibling read.
      [A_ID]: { ...thoughtA, rank: 2 },
      [B_ID]: thoughtB,
    }),
    materializationSnapshot(state),
  )

  const updates = Object.fromEntries(result.thoughts.map(nextThought => [nextThought.id, nextThought]))

  expect(Object.values(updates[HOME_TOKEN].childrenMap)).toEqual([C_ID, A_ID, B_ID])
  expect(updates[C_ID].rank).toBe(0)
  expect(updates[B_ID].rank).toBe(1)
  expect(updates[A_ID].rank).toBe(2)
})

it('reads untouched siblings in one batch after a cross-parent move', async () => {
  const oldLeft = thought(LEFT_ID, 'left', 0, HOME_TOKEN, [A_ID, B_ID])
  const oldRight = thought(RIGHT_ID, 'right', 1, HOME_TOKEN, [C_ID])
  const newLeft = thought(LEFT_ID, 'left', 0, HOME_TOKEN, [B_ID])
  const newRight = thought(RIGHT_ID, 'right', 1, HOME_TOKEN, [C_ID, A_ID])
  const thoughtAOld = thought(A_ID, 'a', 0, LEFT_ID)
  const thoughtANew = thought(A_ID, 'a', 1, RIGHT_ID)
  const thoughtB = thought(B_ID, 'b', 1, LEFT_ID)
  const thoughtC = thought(C_ID, 'c', 0, RIGHT_ID)
  const state = {
    ...initialState(),
    thoughts: {
      thoughtIndex: {
        [LEFT_ID]: oldLeft,
        [RIGHT_ID]: oldRight,
        [A_ID]: thoughtAOld,
        [B_ID]: thoughtB,
        [C_ID]: thoughtC,
      },
      lexemeIndex: {},
    },
  }

  const db = fakeProvider({
    [LEFT_ID]: newLeft,
    [RIGHT_ID]: newRight,
    [A_ID]: thoughtANew,
    [B_ID]: { ...thoughtB, rank: 0 },
    [C_ID]: thoughtC,
  })
  const read = vi.spyOn(db, 'getThoughtsByIds')
  const result = await refreshThoughtsFromMaterializationChanges(
    [{ kind: 'move', node: A_ID, parentBefore: LEFT_ID, parentAfter: RIGHT_ID }],
    db,
    materializationSnapshot(state),
  )

  const updates = Object.fromEntries(result.thoughts.map(nextThought => [nextThought.id, nextThought]))

  expect(Object.values(updates[LEFT_ID].childrenMap)).toEqual([B_ID])
  expect(Object.values(updates[RIGHT_ID].childrenMap)).toEqual([C_ID, A_ID])
  expect(read).toHaveBeenCalledWith(expect.arrayContaining([B_ID, C_ID]))
  expect(updates[B_ID].rank).toBe(0)
  expect(updates[C_ID].rank).toBe(0)
  expect(updates[A_ID]).toMatchObject({
    parentId: RIGHT_ID,
    rank: 1,
  })
})
