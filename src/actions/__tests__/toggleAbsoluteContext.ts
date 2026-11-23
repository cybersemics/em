import State from '../../@types/State'
import { ABSOLUTE_TOKEN, HOME_TOKEN } from '../../constants'
import exportContext from '../../selectors/exportContext'
import getThoughtById from '../../selectors/getThoughtById'
import linearizeTree from '../../selectors/linearizeTree'
import expectPathToEqual from '../../test-helpers/expectPathToEqual'
import initialState from '../../util/initialState'
import reducerFlow from '../../util/reducerFlow'
import cursorBack from '../cursorBack'
import newSubthought from '../newSubthought'
import newThought from '../newThought'
import toggleAbsoluteContext from '../toggleAbsoluteContext'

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
})
