import { newThoughtActionCreator as newThought } from '../../actions/newThought'
import { undoActionCreator as undo } from '../../actions/undo'
import { executeCommand, keyDown } from '../../commands'
import { ABSOLUTE_PATH, HOME_PATH } from '../../constants'
import getRootPath from '../../selectors/getRootPath'
import store from '../../stores/app'
import heldKeysStore from '../../stores/heldKeysStore'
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

  it('Option + N deletes the accent that its dead key composed, but not the composition of an input method', () => {
    const execCommand = vi.spyOn(document, 'execCommand').mockReturnValue(true)
    /** Presses Option + N during a composition, as WebKit dispatches it after composing. */
    const pressOptionN = () =>
      keyDown(
        new KeyboardEvent('keydown', { altKey: true, code: 'KeyN', key: 'Dead', keyCode: 229, isComposing: true }),
      )

    // unconverted Japanese text
    heldKeysStore.update({ composition: 'にほ' })
    pressOptionN()
    expect(execCommand).not.toHaveBeenCalled()

    // the accent of Option + N on macOS
    heldKeysStore.update({ composition: '˜' })
    pressOptionN()
    expect(execCommand).toHaveBeenCalledWith('delete')

    execCommand.mockRestore()
  })
})
