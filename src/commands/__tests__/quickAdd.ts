import { newThoughtActionCreator as newThought } from '../../actions/newThought'
import { undoActionCreator as undo } from '../../actions/undo'
import { executeCommand, keyDown } from '../../commands'
import { ABSOLUTE_PATH, HOME_PATH } from '../../constants'
import getRootPath from '../../selectors/getRootPath'
import store from '../../stores/app'
import expectPathToEqual from '../../test-helpers/expectPathToEqual'
import initStore from '../../test-helpers/initStore'
import cursorBackCommand from '../cursorBack'
import homeCommand from '../home'
import quickAddCommand from '../quickAdd'

beforeEach(initStore)

// https://github.com/cybersemics/em/issues/5193
describe('quickAdd', () => {
  it('open and close the absolute context', () => {
    executeCommand(quickAddCommand, { store })

    expect(quickAddCommand.isActive(store.getState())).toBe(true)

    executeCommand(quickAddCommand, { store })

    expect(quickAddCommand.isActive(store.getState())).toBe(false)
  })

  it('Undo after opening Quick Add returns to the home context', () => {
    store.dispatch([newThought({ value: 'a' }), newThought({ value: 'b' })])
    executeCommand(quickAddCommand, { store })

    store.dispatch(undo())

    // Undo groups the navigation with the edit before it, so it also undoes the creation of b
    expect(getRootPath(store.getState())).toEqual(HOME_PATH)
    expectPathToEqual(store.getState(), store.getState().cursor, ['a'])
  })

  it('Back leaves the absolute context once there is no cursor', () => {
    store.dispatch(newThought({ value: 'a' }))
    executeCommand(quickAddCommand, { store })
    store.dispatch(newThought({ value: 'x' }))

    // the first Back clears the cursor
    executeCommand(cursorBackCommand, { store })
    vi.advanceTimersToNextFrame()

    expect(getRootPath(store.getState())).toEqual(ABSOLUTE_PATH)
    expect(store.getState().cursor).toBeNull()

    executeCommand(cursorBackCommand, { store })

    expect(getRootPath(store.getState())).toEqual(HOME_PATH)
    expectPathToEqual(store.getState(), store.getState().cursor, ['a'])
  })

  it('Home leaves the absolute context', () => {
    store.dispatch(newThought({ value: 'a' }))
    executeCommand(quickAddCommand, { store })
    store.dispatch(newThought({ value: 'x' }))

    executeCommand(homeCommand, { store })

    expect(getRootPath(store.getState())).toEqual(HOME_PATH)
    expect(store.getState().cursor).toBeNull()
  })

  it('Ctrl + Shift + A opens Quick Add outside macOS, where Control falls back to Shift', () => {
    keyDown(new KeyboardEvent('keydown', { key: 'A', code: 'KeyA', keyCode: 65, ctrlKey: true, shiftKey: true }))

    expect(quickAddCommand.isActive(store.getState())).toBe(true)
  })
})
