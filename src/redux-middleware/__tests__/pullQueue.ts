import { act } from 'react'
import Context from '../../@types/Context'
import Thought from '../../@types/Thought'
import { clearActionCreator as clear } from '../../actions/clear'
import { cursorBackActionCreator as cursorBack } from '../../actions/cursorBack'
import { importTextActionCreator as importText } from '../../actions/importText'
import { newThoughtActionCreator as newThought } from '../../actions/newThought'
import { pullActionCreator as pull } from '../../actions/pull'
import { toggleContextViewActionCreator as toggleContextView } from '../../actions/toggleContextView'
import { HOME_TOKEN } from '../../constants'
import type { DataProvider } from '../../data-providers/DataProvider'
import getContext from '../../data-providers/data-helpers/getContext'
import getThoughtByIdFromDB from '../../data-providers/data-helpers/getThoughtById'
import db from '../../data-providers/thoughtspace'
import store from '../../stores/app'
import contextToThought from '../../test-helpers/contextToThought'
import createTestApp, { cleanupTestApp, refreshTestApp } from '../../test-helpers/createTestApp'
import { deleteThoughtAtFirstMatchActionCreator } from '../../test-helpers/deleteThoughtAtFirstMatch'
import dispatch from '../../test-helpers/dispatch'
import { editThoughtByContextActionCreator as editThought } from '../../test-helpers/editThoughtByContext'
import getAllChildrenByContext from '../../test-helpers/getAllChildrenByContext'
import { moveThoughtAtFirstMatchActionCreator } from '../../test-helpers/moveThoughtAtFirstMatch'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'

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

// https://github.com/cybersemics/em/issues/6505
it('requests superscript links for displayed contexts but not their ancestors or hidden notes', async () => {
  await dispatch([
    importText({
      text: `
        - x
          - topic
        - work
          - north
            - office
              - topic
        - memo
          - =note
            - topic
        - other
          - south
            - second
              - third
                - fourth
                  - office
                  - north
                  - =note
                    - milk
      `,
    }),
    setCursor(['x', 'topic']),
  ])
  await act(() => vi.runAllTimersAsync())
  const state = store.getState()
  const branch = ['other', 'south', 'second', 'third', 'fourth']
  const office = contextToThought(state, [...branch, 'office'])!
  const north = contextToThought(state, [...branch, 'north'])!
  const note = contextToThought(state, [...branch, '=note'])!

  await refreshTestApp()
  await dispatch(setCursor(['x', 'topic']))
  await act(() => vi.runAllTimersAsync())
  const getContextLinks = vi.spyOn(db, 'getContextLinks')
  onTestFinished(() => getContextLinks.mockRestore())
  await dispatch(toggleContextView())
  await act(() => vi.runAllTimersAsync())

  const requested = getContextLinks.mock.calls.flatMap(([ids]) => ids)
  expect(requested).toContain(office.id)
  expect.soft(requested).not.toContain(north.id)
  expect.soft(requested).not.toContain(note.id)
})

// https://github.com/cybersemics/em/issues/6505
it('skips superscript reads below a Context View with no other contexts', async () => {
  await dispatch([
    importText({
      text: `
        - x
          - topic
            - single
              - value
              - word
        - far
          - b
            - c
              - d
                - e
                  - value
                  - =note
                    - word
        - rest
      `,
    }),
    setCursor(['x', 'topic']),
  ])
  await act(() => vi.runAllTimersAsync())
  const value = contextToThought(store.getState(), ['far', 'b', 'c', 'd', 'e', 'value'])!

  await refreshTestApp()
  const getContextLinks = vi.spyOn(db, 'getContextLinks')
  onTestFinished(() => getContextLinks.mockRestore())
  await dispatch(setCursor(['x', 'topic']))
  await act(() => vi.runAllTimersAsync())
  expect(getContextLinks.mock.calls.flatMap(([ids]) => ids)).toContain(value.id)

  await dispatch(toggleContextView())
  await act(() => vi.runAllTimersAsync())
  await dispatch([cursorBack(), cursorBack()])
  await act(() => vi.runAllTimersAsync())
  getContextLinks.mockClear()

  await dispatch(setCursor(['x']))
  await act(() => vi.runAllTimersAsync())
  expect(getContextLinks).not.toHaveBeenCalled()
})

// https://github.com/cybersemics/em/issues/6505
it.skip('defers superscript reads for an autofocus-hidden ancestor until it becomes visible', async () => {
  await dispatch([
    importText({
      text: `
        - work
          - Todo
            - project
              - task
                - inside
                  - sub
        - Meetings
          - 2026
            - December
              - Meeting
                - =note
                  - Todo
      `,
    }),
    setCursor(['work', 'Todo', 'project', 'task', 'inside']),
  ])
  await act(() => vi.runAllTimersAsync())
  const match = contextToThought(store.getState(), ['Meetings', '2026', 'December', 'Meeting', '=note', 'Todo'])!
  const { cursor } = store.getState()

  // Load the cursor path as initializeCursor does on reload.
  await refreshTestApp()
  await act(async () => {
    await store.dispatch(pull(cursor!, { maxDepth: 0 }))
  })
  await act(() => vi.runAllTimersAsync())
  const getContextLinks = vi.spyOn(db, 'getContextLinks')
  onTestFinished(() => getContextLinks.mockRestore())

  await dispatch(setCursor(['work', 'Todo', 'project', 'task', 'inside']))
  await act(() => vi.runAllTimersAsync())
  expect(getContextLinks).not.toHaveBeenCalled()

  await dispatch([cursorBack(), cursorBack()])
  await act(() => vi.runAllTimersAsync())
  expect(getContextLinks.mock.calls.flatMap(([ids]) => ids)).toContain(match.id)
})
