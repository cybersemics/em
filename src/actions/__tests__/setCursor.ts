import State from '../../@types/State'
import cursorBack from '../../actions/cursorBack'
import cursorCleared from '../../actions/cursorCleared'
import importText from '../../actions/importText'
import newSubthought from '../../actions/newSubthought'
import newThought from '../../actions/newThought'
import setCursorReducer from '../../actions/setCursor'
import toggleAbsoluteContext from '../../actions/toggleAbsoluteContext'
import toggleContextView from '../../actions/toggleContextView'
import { ABSOLUTE_TOKEN, HOME_TOKEN } from '../../constants'
import expectPathToEqual from '../../test-helpers/expectPathToEqual'
import setCursor from '../../test-helpers/setCursorFirstMatch'
import initialState from '../../util/initialState'
import reducerFlow from '../../util/reducerFlow'

it('set the cursor to a SimplePath', () => {
  const text = `
    - a
      - b
        - c`

  const steps = [importText({ text }), setCursor(['a', 'b', 'c']), toggleContextView]

  const stateNew = reducerFlow(steps)(initialState())

  expectPathToEqual(stateNew, stateNew.cursor, ['a', 'b', 'c'])
})

it('set the cursor to a Path across a context view', () => {
  const text = `
    - a
      - m
        - x
    - b
      - m
        - y
  `

  const steps = [importText({ text }), setCursor(['a', 'm']), toggleContextView, setCursor(['a', 'm', 'b', 'y'])]

  const stateNew = reducerFlow(steps)(initialState())

  expectPathToEqual(stateNew, stateNew.cursor, ['a', 'm', 'b', 'y'])
})

it('keep Clear Thought when the cursor is set on the thought it is already on', () => {
  const text = `
    - a
    - b`

  const steps = [
    importText({ text }),
    setCursor(['a']),
    // cursorCleared is not curried, so unlike its neighbors it cannot compose point-free
    (state: State) => cursorCleared(state, { value: true }),
    setCursor(['a']),
  ]

  const stateNew = reducerFlow(steps)(initialState())

  expect(stateNew.cursorCleared).toBe(true)
})

it('end Clear Thought when the cursor moves to another thought', () => {
  const text = `
    - a
    - b`

  const steps = [
    importText({ text }),
    setCursor(['a']),
    (state: State) => cursorCleared(state, { value: true }),
    setCursor(['b']),
  ]

  const stateNew = reducerFlow(steps)(initialState())

  expect(stateNew.cursorCleared).toBe(false)
})

// https://github.com/cybersemics/em/issues/5193
describe('root context', () => {
  it('switch to the home context when the cursor is set on a thought in it from the absolute context', () => {
    const steps = [newThought('a'), toggleAbsoluteContext, newThought('x'), setCursor(['a'])]

    const stateNew = reducerFlow(steps)(initialState())

    expect(stateNew.rootContext).toEqual([HOME_TOKEN])
    expectPathToEqual(stateNew, stateNew.cursor, ['a'])
  })

  it('switch to the absolute context when the cursor is set on a thought in it, and save the cursor to restore when it is left', () => {
    const stateWithX = reducerFlow([newThought('a'), toggleAbsoluteContext, newThought('x')])(initialState())
    const pathX = stateWithX.cursor

    const stateNew = reducerFlow([toggleAbsoluteContext, setCursorReducer({ path: pathX })])(stateWithX)

    expect(stateNew.rootContext).toEqual([ABSOLUTE_TOKEN])
    expectPathToEqual(stateNew, stateNew.cursor, ['x'])
    expectPathToEqual(stateNew, stateNew.cursorBeforeQuickAdd, ['a'])
  })

  it('clear the cursor history when the cursor switches the root context', () => {
    const inQuickAdd = reducerFlow([toggleAbsoluteContext, newThought('x')])(initialState())
    const pathX = inQuickAdd.cursor
    // Back from a subthought in the home context leaves it in the cursor history, for Forward to return to
    const home = reducerFlow([toggleAbsoluteContext, newThought('a'), newSubthought('b'), cursorBack, cursorBack])(
      inQuickAdd,
    )
    expect(home.cursorHistory).not.toEqual([])

    const stateNew = setCursorReducer(home, { path: pathX })

    expect(stateNew.rootContext).toEqual([ABSOLUTE_TOKEN])
    expect(stateNew.cursorHistory).toEqual([])
  })
})
