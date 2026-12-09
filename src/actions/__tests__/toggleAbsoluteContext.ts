import Path from '../../@types/Path'
import State from '../../@types/State'
import { ABSOLUTE_TOKEN, EM_TOKEN, HOME_TOKEN } from '../../constants'
import contextToPath from '../../selectors/contextToPath'
import exportContext from '../../selectors/exportContext'
import findDescendant from '../../selectors/findDescendant'
import getThoughtById from '../../selectors/getThoughtById'
import linearizeTree from '../../selectors/linearizeTree'
import store from '../../stores/app'
import expectPathToEqual from '../../test-helpers/expectPathToEqual'
import initStore from '../../test-helpers/initStore'
import initialState from '../../util/initialState'
import reducerFlow from '../../util/reducerFlow'
import cursorBack from '../cursorBack'
import importText from '../importText'
import moveThought from '../moveThought'
import newSubthought from '../newSubthought'
import newThought from '../newThought'
import setCursor, { setCursorActionCreator } from '../setCursor'
import toggleAbsoluteContext, { toggleAbsoluteContextActionCreator } from '../toggleAbsoluteContext'

/** Gets the values of the thoughts that are rendered, in order. */
const renderedValues = (state: State) => linearizeTree(state).map(node => getThoughtById(state, node.thoughtId)?.value)

// https://github.com/cybersemics/em/issues/5193
describe('toggleAbsoluteContext', () => {
  it('clear the cursor when entering the absolute context and restore it when leaving', () => {
    const entered = reducerFlow([newThought('a'), newThought('b'), toggleAbsoluteContext])(initialState())

    expect(entered.rootContext).toEqual([ABSOLUTE_TOKEN])
    expect(entered.cursor).toBeNull()

    const left = toggleAbsoluteContext(entered)

    expect(left.rootContext).toEqual([HOME_TOKEN])
    expectPathToEqual(left, left.cursor, ['b'])
  })

  // On main, the cursor with the caret in a note is the thought the note belongs to, and the caret is not restored into the note (#5491).
  it('restore the thought whose note had the caret when leaving the absolute context', () => {
    const entered = reducerFlow([
      importText({
        text: `
        - a
          - =note
            - Note
        - b
      `,
      }),
      state => setCursor(state, { path: contextToPath(state, ['a', '=note', 'Note']) }),
      toggleAbsoluteContext,
    ])(initialState())

    expectPathToEqual(toggleAbsoluteContext(entered), toggleAbsoluteContext(entered).cursor, ['a'])
  })

  it('restore the thought whose note had the caret when leaving the absolute context entered by moving the cursor into it', () => {
    let xPath: Path | null = null
    const entered = reducerFlow([
      importText({
        text: `
        - a
          - =note
            - Note
      `,
      }),
      toggleAbsoluteContext,
      newThought('x'),
      state => {
        xPath = state.cursor
        return state
      },
      toggleAbsoluteContext,
      state => setCursor(state, { path: contextToPath(state, ['a', '=note', 'Note']) }),
      state => setCursor(state, { path: xPath }),
    ])(initialState())

    expect(entered.rootContext).toEqual([ABSOLUTE_TOKEN])
    const left = toggleAbsoluteContext(entered)
    expectPathToEqual(left, left.cursor, ['a'])
  })

  it('add new thoughts to the absolute context', () => {
    const stateNew = reducerFlow([newThought('a'), toggleAbsoluteContext, newThought('x'), newThought('y')])(
      initialState(),
    )

    expect(exportContext(stateNew, [ABSOLUTE_TOKEN], 'text/plain')).toBe(`- ${ABSOLUTE_TOKEN}
  - x
  - y`)
    expect(exportContext(stateNew, [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a`)
  })

  it('add a thought to the end of the absolute context when there is no cursor', () => {
    const stateNew = reducerFlow([
      toggleAbsoluteContext,
      newThought('x'),
      newThought('y'),
      // clear the cursor
      cursorBack,
      newThought('z'),
    ])(initialState())

    expect(exportContext(stateNew, [ABSOLUTE_TOKEN], 'text/plain')).toBe(`- ${ABSOLUTE_TOKEN}
  - x
  - y
  - z`)
  })

  it('expand the cursor thought in the absolute context', () => {
    const stateNew = reducerFlow([toggleAbsoluteContext, newThought('x'), newSubthought('y')])(initialState())

    expect(renderedValues(stateNew)).toEqual(['x', 'y'])
  })

  it('render thoughts added before the absolute context was last entered', () => {
    const stateNew = reducerFlow([
      toggleAbsoluteContext,
      newThought('x'),
      // clear the cursor, then leave
      cursorBack,
      cursorBack,
      toggleAbsoluteContext,
    ])(initialState())

    expect(stateNew.rootContext).toEqual([ABSOLUTE_TOKEN])
    expect(renderedValues(stateNew)).toEqual(['x'])
  })

  it('move a thought from the home context into the absolute context, and leave for the home context afterwards', () => {
    let aPath: Path | null = null
    const moved = reducerFlow([
      newThought('a'),
      newThought('b'),
      state => {
        aPath = contextToPath(state, ['a'])
        return setCursor(state, { path: aPath })
      },
      toggleAbsoluteContext,
      // a top-level thought moved to the top level of the absolute context, as when a favorite is dropped into Quick Add
      state => moveThought(state, { oldPath: aPath!, newPath: aPath!, newRank: 0 }),
    ])(initialState())

    expect(exportContext(moved, [ABSOLUTE_TOKEN], 'text/plain')).toBe(`- ${ABSOLUTE_TOKEN}
  - a`)
    expect(exportContext(moved, [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - b`)

    // the cursor saved on entering is now in the absolute context, so it is not restored
    const left = toggleAbsoluteContext(moved)

    expect(left.rootContext).toEqual([HOME_TOKEN])
    expect(left.cursor).toBeNull()
  })

  it('clear the cursor history when entering and leaving the absolute context', () => {
    const home = reducerFlow([newThought('a'), newSubthought('b'), cursorBack, cursorBack])(initialState())
    expect(home.cursor).toBeNull()
    expect(home.cursorHistory).not.toEqual([])

    const entered = toggleAbsoluteContext(home)
    expect(entered.cursorHistory).toEqual([])

    const absolute = reducerFlow([newThought('x'), newSubthought('y'), cursorBack, cursorBack])(entered)
    expect(absolute.cursorHistory).not.toEqual([])

    const left = toggleAbsoluteContext(absolute, { restoreCursor: false })
    expect(left.cursorHistory).toEqual([])
  })

  it('does not restore a cursor whose path no longer exists, e.g. after a sync from another device', () => {
    const entered = reducerFlow([newThought('a'), newSubthought('b'), newSubthought('c'), toggleAbsoluteContext])(
      initialState(),
    )
    const saved = entered.cursorBeforeQuickAdd!
    const bPath = saved.slice(0, 2) as Path

    // b is moved to the top level of the home context by an update that does not rebase the saved cursor
    const moved = moveThought(entered, { oldPath: bPath, newPath: [bPath[1]] as Path, newRank: 1 })
    const stale = { ...moved, cursorBeforeQuickAdd: saved }

    const left = toggleAbsoluteContext(stale)

    expect(left.rootContext).toEqual([HOME_TOKEN])
    expect(left.cursor).toBeNull()
  })

  it('restore a cursor in the em context when leaving the absolute context', async () => {
    await initStore()
    const settingsId = findDescendant(store.getState(), EM_TOKEN, ['Settings'])
    expect(settingsId).toBeTruthy()
    const settings = [EM_TOKEN, settingsId] as Path

    store.dispatch([setCursorActionCreator({ path: settings }), toggleAbsoluteContextActionCreator()])
    store.dispatch(toggleAbsoluteContextActionCreator())

    expect(store.getState().cursor).toEqual(settings)
  })
})
