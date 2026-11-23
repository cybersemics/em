import importText from '../../actions/importText'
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
})
