import { within } from '@testing-library/dom'
import { act } from 'react'
import Context from '../../@types/Context'
import Thought from '../../@types/Thought'
import { archiveThoughtActionCreator as archiveThought } from '../../actions/archiveThought'
import { clearActionCreator as clear } from '../../actions/clear'
import { closeModalActionCreator as closeModal } from '../../actions/closeModal'
import { deleteThoughtWithCursorActionCreator as deleteThoughtWithCursor } from '../../actions/deleteThoughtWithCursor'
import { importTextActionCreator as importText } from '../../actions/importText'
import { newThoughtActionCreator as newThought } from '../../actions/newThought'
import { redoActionCreator as redo } from '../../actions/redo'
import { toggleHiddenThoughtsActionCreator as toggleHiddenThoughts } from '../../actions/toggleHiddenThoughts'
import { undoActionCreator as undo } from '../../actions/undo'
import { HOME_TOKEN } from '../../constants'
import type { DataProvider } from '../../data-providers/DataProvider'
import getContext from '../../data-providers/data-helpers/getContext'
import getLexeme from '../../data-providers/data-helpers/getLexeme'
import getThoughtByIdFromDB from '../../data-providers/data-helpers/getThoughtById'
import db from '../../data-providers/thoughtspace'
import getContexts from '../../selectors/getContexts'
import getContextsSortedAndRanked from '../../selectors/getContextsSortedAndRanked'
import getThoughtById from '../../selectors/getThoughtById'
import store from '../../stores/app'
import contextToThought from '../../test-helpers/contextToThought'
import createTestApp, { cleanupTestApp, refreshTestApp } from '../../test-helpers/createTestApp'
import { deleteThoughtAtFirstMatchActionCreator } from '../../test-helpers/deleteThoughtAtFirstMatch'
import dispatch from '../../test-helpers/dispatch'
import { editThoughtByContextActionCreator as editThought } from '../../test-helpers/editThoughtByContext'
import getAllChildrenByContext from '../../test-helpers/getAllChildrenByContext'
import { moveThoughtAtFirstMatchActionCreator } from '../../test-helpers/moveThoughtAtFirstMatch'
import getThoughtByContext from '../../test-helpers/queries/getThoughtByContext'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import waitForThoughtspaceIdle from '../../test-helpers/waitForThoughtspaceIdle'

/*
  Note: sinon js fake timer is used to overcome some shortcomings we have with jest's fake timer.
  For details: https://github.com/cybersemics/em/issues/919#issuecomment-739135971
*/

/**
 * Match given children with for given context.
 */
const matchContextsChildren = async (provider: DataProvider, context: Context, children: Partial<Thought>[]) => {
  const parentThought = await getContext(provider, context)
  expect(parentThought).toBeTruthy()
  const childrenThoughts = await provider.getThoughtsByIds(Object.values(parentThought!.childrenMap))
  expect(childrenThoughts).toMatchObject(children)
}

/**
 * Calls getContext but automatically runs the timers forward.
 */
const getContextAsync = async (provider: DataProvider, context: Context) => {
  const ctxPromise = getContext(provider, context)
  await vi.runAllTimersAsync()

  return ctxPromise
}

beforeEach(createTestApp)
afterEach(cleanupTestApp)

it('disable isLoading after initialize', async () => {
  expect(store.getState().isLoading).toBe(false)
})

it('load thought', async () => {
  // create a thought, which will get persisted to local db
  await dispatch(newThought({ value: 'a' }))

  await act(vi.runOnlyPendingTimersAsync)

  const thoughtA = contextToThought(store.getState(), ['a'])!

  const root = await getContext(db, [HOME_TOKEN])
  expect(root).toMatchObject({
    childrenMap: { [thoughtA.id]: thoughtA.id },
  })

  // clear state
  await dispatch(clear())

  const children = getAllChildrenByContext(store.getState(), [HOME_TOKEN])
  expect(children).toHaveLength(0)

  // Note: Always use real timer before awaiting db calls. https://github.com/cybersemics/em/issues/919#issuecomment-739135971

  // confirm thought is still in local db after state has been cleared
  const rootAfterReload = await getContext(db, [HOME_TOKEN])
  expect(rootAfterReload).toMatchObject({
    childrenMap: { [thoughtA.id]: thoughtA.id },
  })

  await refreshTestApp()

  const childrenAfterInitialize = getAllChildrenByContext(store.getState(), [HOME_TOKEN])
  expect(childrenAfterInitialize).toMatchObject([thoughtA?.id])
})

it('do not repopulate deleted thought', async () => {
  await dispatch([
    newThought({}),
    deleteThoughtAtFirstMatchActionCreator(['']),
    // Need to setCursor to trigger the pullQueue
    // Must set cursor manually since deleteThought does not.
    // (The cursor is normally set after deleting via the deleteThoughtWithCursor reducer).
    setCursor(null),
  ])

  await act(vi.runOnlyPendingTimersAsync)

  const root = contextToThought(store.getState(), [HOME_TOKEN])
  expect(root).toMatchObject({
    childrenMap: {},
  })

  const parentEntryChild = contextToThought(store.getState(), [''])
  expect(parentEntryChild).toBe(undefined)
})

it('load buffered thoughts', async () => {
  await dispatch(
    importText({
      text: `
      - a
        - b
          - c
            - d
              - e`,
    }),
  )

  await act(vi.runOnlyPendingTimersAsync)

  const thoughtA = contextToThought(store.getState(), ['a'])!
  const thoughtB = contextToThought(store.getState(), ['a', 'b'])!
  const thoughtC = contextToThought(store.getState(), ['a', 'b', 'c'])!
  const thoughtD = contextToThought(store.getState(), ['a', 'b', 'c', 'd'])!
  const thoughtE = contextToThought(store.getState(), ['a', 'b', 'c', 'd', 'e'])!

  await matchContextsChildren(db, [HOME_TOKEN], [{ value: 'a' }])
  await matchContextsChildren(db, ['a'], [{ value: 'b' }])
  await matchContextsChildren(db, ['a', 'b'], [{ value: 'c' }])
  await matchContextsChildren(db, ['a', 'b', 'c'], [{ value: 'd' }])
  await matchContextsChildren(db, ['a', 'b', 'c', 'd'], [{ value: 'e' }])
  await matchContextsChildren(db, ['a', 'b', 'c', 'd', 'e'], [])

  // clear state
  // call initialize again to reload from db (simulating page refresh)

  await refreshTestApp()

  const state = store.getState()
  expect(getAllChildrenByContext(state, [HOME_TOKEN])).toMatchObject([thoughtA.id])
  expect(getAllChildrenByContext(state, ['a'])).toMatchObject([thoughtB.id])
  expect(getAllChildrenByContext(state, ['a', 'b'])).toMatchObject([thoughtC.id])
  expect(getAllChildrenByContext(state, ['a', 'b', 'c'])).toMatchObject([thoughtD.id])
  expect(getAllChildrenByContext(state, ['a', 'b', 'c', 'd'])).toMatchObject([thoughtE.id])
  expect(getAllChildrenByContext(state, ['a', 'b', 'c', 'd', 'e'])).toMatchObject([])
})

it('delete thought with buffered descendants', async () => {
  await dispatch([
    importText({
      text: `
        - x
        - a
          - b
            - c
              - d
                - e
    `,
    }),
    setCursor(['x']),
  ])

  await act(vi.runOnlyPendingTimersAsync)

  await matchContextsChildren(db, [HOME_TOKEN], [{ value: 'x' }, { value: 'a' }])
  await matchContextsChildren(db, ['a'], [{ value: 'b' }])
  await matchContextsChildren(db, ['a', 'b'], [{ value: 'c' }])
  await matchContextsChildren(db, ['a', 'b', 'c'], [{ value: 'd' }])
  await matchContextsChildren(db, ['a', 'b', 'c', 'd'], [{ value: 'e' }])
  await matchContextsChildren(db, ['a', 'b', 'c', 'd', 'e'], [])

  await refreshTestApp()

  // delete thought with buffered descendants
  // this causes getContext to hang
  await dispatch(deleteThoughtAtFirstMatchActionCreator(['a']))

  await matchContextsChildren(db, [HOME_TOKEN], [{ value: 'x' }])
  expect(await getContextAsync(db, ['a'])).toBeFalsy()
  expect(await getContextAsync(db, ['a', 'b'])).toBeFalsy()
  expect(await getContextAsync(db, ['a', 'b', 'c'])).toBeFalsy()
  expect(await getContextAsync(db, ['a', 'b', 'c', 'd'])).toBeFalsy()
  expect(await getContextAsync(db, ['a', 'b', 'c', 'd', 'e'])).toBeFalsy()
})

it('move thought with buffered descendants', async () => {
  await dispatch([
    importText({
      text: `
        - x
        - a
          - m
          - b
            - c
              - d
                - e
    `,
    }),
    setCursor(['x']),
  ])

  await act(vi.runOnlyPendingTimersAsync)

  const thoughtX = contextToThought(store.getState(), ['x'])!
  const thoughtA = contextToThought(store.getState(), ['a'])!
  const thoughtM = contextToThought(store.getState(), ['a', 'm'])!
  const thoughtB = contextToThought(store.getState(), ['a', 'b'])!
  const thoughtC = contextToThought(store.getState(), ['a', 'b', 'c'])!
  const thoughtD = contextToThought(store.getState(), ['a', 'b', 'c', 'd'])!
  const thoughtE = contextToThought(store.getState(), ['a', 'b', 'c', 'd', 'e'])!

  expect(await getThoughtByIdFromDB(db, HOME_TOKEN)).toMatchObject({
    childrenMap: { [thoughtX.id]: thoughtX.id, [thoughtA.id]: thoughtA.id },
  })
  expect(await getThoughtByIdFromDB(db, thoughtA.id)).toMatchObject({
    childrenMap: { [thoughtM.id]: thoughtM.id, [thoughtB.id]: thoughtB.id },
  })
  expect(await getThoughtByIdFromDB(db, thoughtB.id)).toMatchObject({ childrenMap: { [thoughtC.id]: thoughtC.id } })
  expect(await getThoughtByIdFromDB(db, thoughtM.id)).toMatchObject({ childrenMap: {} })
  expect(await getThoughtByIdFromDB(db, thoughtC.id)).toMatchObject({ childrenMap: { [thoughtD.id]: thoughtD.id } })
  expect(await getThoughtByIdFromDB(db, thoughtD.id)).toMatchObject({ childrenMap: { [thoughtE.id]: thoughtE.id } })
  expect(await getThoughtByIdFromDB(db, thoughtE.id)).toMatchObject({ childrenMap: {} })

  await refreshTestApp()

  // delete thought with buffered descendants
  await dispatch(
    moveThoughtAtFirstMatchActionCreator({
      from: ['a'],
      to: ['x', 'a'],
      newRank: 0,
    }),
  )

  await act(vi.runOnlyPendingTimersAsync)

  await matchContextsChildren(db, [HOME_TOKEN], [{ value: 'x' }])
  expect(await getContext(db, ['a'])).toBeFalsy()
  expect(await getContext(db, ['a', 'b'])).toBeFalsy()
  expect(await getContext(db, ['a', 'b', 'c'])).toBeFalsy()
  expect(await getContext(db, ['a', 'b', 'c', 'd'])).toBeFalsy()
  expect(await getContext(db, ['a', 'b', 'c', 'd', 'e'])).toBeFalsy()

  await matchContextsChildren(db, ['x'], [{ value: 'a' }])
  await matchContextsChildren(db, ['x', 'a'], [{ value: 'm' }, { value: 'b' }])
  await matchContextsChildren(db, ['x', 'a', 'b'], [{ value: 'c' }])
  await matchContextsChildren(db, ['x', 'a', 'b', 'c'], [{ value: 'd' }])
  await matchContextsChildren(db, ['x', 'a', 'b', 'c', 'd'], [{ value: 'e' }])
  await matchContextsChildren(db, ['x', 'a', 'b', 'c', 'd', 'e'], [])
})

it('edit thought with buffered descendants', async () => {
  await dispatch([
    importText({
      text: `
        - x
        - a
          - m
          - b
            - c
              - d
                - e
    `,
    }),
    setCursor(['x']),
  ])

  await act(vi.runOnlyPendingTimersAsync)

  await matchContextsChildren(db, [HOME_TOKEN], [{ value: 'x' }, { value: 'a' }])
  await matchContextsChildren(db, ['a'], [{ value: 'm' }, { value: 'b' }])
  await matchContextsChildren(db, ['a', 'b'], [{ value: 'c' }])
  await matchContextsChildren(db, ['a', 'm'], [])
  await matchContextsChildren(db, ['a', 'b', 'c'], [{ value: 'd' }])
  await matchContextsChildren(db, ['a', 'b', 'c', 'd'], [{ value: 'e' }])
  await matchContextsChildren(db, ['a', 'b', 'c', 'd', 'e'], [])

  await refreshTestApp()

  // edit thought with buffered descendants
  await dispatch(editThought(['a'], 'k'))

  await act(vi.runOnlyPendingTimersAsync)

  await matchContextsChildren(db, [HOME_TOKEN], [{ value: 'x' }, { value: 'k' }])

  expect(await getContextAsync(db, ['a'])).toBeFalsy()
  expect(await getContextAsync(db, ['a', 'b'])).toBeFalsy()
  expect(await getContextAsync(db, ['a', 'b', 'c'])).toBeFalsy()
  expect(await getContextAsync(db, ['a', 'b', 'c', 'd'])).toBeFalsy()
  expect(await getContextAsync(db, ['a', 'b', 'c', 'd', 'e'])).toBeFalsy()

  await matchContextsChildren(db, ['k'], [{ value: 'm' }, { value: 'b' }])
  await matchContextsChildren(db, ['k!', 'b'], [{ value: 'c' }])
  await matchContextsChildren(db, ['k!', 'b', 'c'], [{ value: 'd' }])
  await matchContextsChildren(db, ['k!', 'b', 'c', 'd'], [{ value: 'e' }])
  await matchContextsChildren(db, ['k!', 'b', 'c', 'd', 'e'], [])
})

// https://github.com/cybersemics/em/pull/6409
it('restores the visible context count when undoing deletion of a branch with an unloaded occurrence', async () => {
  await dispatch(
    importText({
      text: `
        - plum
        - branch
          - a
            - b
              - c
                - d
                  - plum
            - other child of a
          - other child of branch
        - tail`,
    }),
  )
  const state = store.getState()
  const outside = contextToThought(state, ['plum'])!
  const inside = contextToThought(state, ['branch', 'a', 'b', 'c', 'd', 'plum'])!
  const branch = contextToThought(state, ['branch'])!
  const buffered = contextToThought(state, ['branch', 'a', 'b', 'c'])!
  const expectedIds = [outside.id, inside.id]

  await refreshTestApp()
  await dispatch([closeModal(), setCursor(['branch'])])
  await act(vi.runAllTimersAsync)
  await act(waitForThoughtspaceIdle)
  expect(getThoughtById(store.getState(), inside.id)).toBeUndefined()
  expect(getContexts(store.getState(), 'plum')).toIncludeSameMembers(expectedIds)
  // The buffer has c's lexeme. Its child d is outside the buffer, even after Undo.
  expect(getContexts(store.getState(), 'c')).toEqual([buffered.id])
  expect(getContexts(store.getState(), 'd')).toEqual([])
  expect(within(getThoughtByContext(['plum'])).getByRole('superscript')).toHaveTextContent('2')

  await dispatch(deleteThoughtWithCursor())
  await act(vi.runAllTimersAsync)
  await act(waitForThoughtspaceIdle)
  expect(getThoughtById(store.getState(), branch.id)).toBeUndefined()
  expect(getContexts(store.getState(), 'plum')).toEqual([outside.id])
  expect(getContexts(store.getState(), 'c')).toEqual([])
  expect(within(getThoughtByContext(['plum'])).queryByRole('superscript')).toBeNull()

  await dispatch(undo())
  await act(vi.runAllTimersAsync)
  await act(waitForThoughtspaceIdle)
  expect(getThoughtById(store.getState(), branch.id)?.value).toBe('branch')
  expect(getContexts(store.getState(), 'c')).toEqual([buffered.id])
  expect(getContexts(store.getState(), 'd')).toEqual([])
  expect((await getLexeme(db, 'plum'))?.contexts).toIncludeSameMembers(expectedIds)
  expect(getContexts(store.getState(), 'plum')).toIncludeSameMembers(expectedIds)
  expect(within(getThoughtByContext(['plum'])).queryByRole('superscript')?.textContent).toBe('2')

  await dispatch(redo())
  await act(vi.runAllTimersAsync)
  await act(waitForThoughtspaceIdle)
  expect(getContexts(store.getState(), 'plum')).toEqual([outside.id])
  expect(getContexts(store.getState(), 'c')).toEqual([])
  expect(within(getThoughtByContext(['plum'])).queryByRole('superscript')).toBeNull()
})

// https://github.com/cybersemics/em/pull/6667
it.skip('hides archived occurrences outside the buffer from the count and portal across Undo, Redo and reload', async () => {
  await dispatch(
    importText({
      text: `
        - plum
        - branch
          - a
            - b
              - c
                - d
                  - plum
            - other child of a
          - other child of branch
        - tail`,
    }),
  )
  const outside = contextToThought(store.getState(), ['plum'])!
  const inside = contextToThought(store.getState(), ['branch', 'a', 'b', 'c', 'd', 'plum'])!

  await refreshTestApp()
  await dispatch([closeModal(), setCursor(['branch'])])
  await act(vi.runAllTimersAsync)
  await act(waitForThoughtspaceIdle)
  expect(getThoughtById(store.getState(), inside.id)).toBeUndefined()
  expect(within(getThoughtByContext(['plum'])).getByRole('superscript')).toHaveTextContent('2')

  await dispatch(archiveThought({}))
  await act(vi.runAllTimersAsync)
  await act(waitForThoughtspaceIdle)
  expect(getContexts(store.getState(), 'plum')).toIncludeSameMembers([outside.id, inside.id])
  expect(within(getThoughtByContext(['plum'])).queryByRole('superscript')).toBeNull()
  expect(getContextsSortedAndRanked(store.getState(), 'plum').map(thought => thought.id)).toEqual([outside.id])

  await dispatch(undo())
  await act(vi.runAllTimersAsync)
  await act(waitForThoughtspaceIdle)
  expect(within(getThoughtByContext(['plum'])).getByRole('superscript')).toHaveTextContent('2')

  await dispatch(redo())
  await act(vi.runAllTimersAsync)
  await act(waitForThoughtspaceIdle)
  expect(within(getThoughtByContext(['plum'])).queryByRole('superscript')).toBeNull()

  await refreshTestApp()
  await dispatch(closeModal())
  await act(vi.runAllTimersAsync)
  await act(waitForThoughtspaceIdle)
  expect(getThoughtById(store.getState(), inside.id)).toBeUndefined()
  expect(within(getThoughtByContext(['plum'])).queryByRole('superscript')).toBeNull()
  expect(getContextsSortedAndRanked(store.getState(), 'plum').map(thought => thought.id)).toEqual([outside.id])

  await dispatch(toggleHiddenThoughts())
  await act(vi.runAllTimersAsync)
  expect(within(getThoughtByContext(['plum'])).getByRole('superscript')).toHaveTextContent('2')
  expect(getContextsSortedAndRanked(store.getState(), 'plum').map(thought => thought.id)).toIncludeSameMembers([
    outside.id,
    inside.id,
  ])
})
