import { importDataActionCreator as importData } from '../../actions/importData'
import { newThoughtActionCreator as newThought } from '../../actions/newThought'
import { redoActionCreator as redo } from '../../actions/redo'
import { undoActionCreator as undo } from '../../actions/undo'
import { executeCommand, keyDown } from '../../commands'
import { ABSOLUTE_PATH, ABSOLUTE_TOKEN, HOME_PATH, HOME_TOKEN } from '../../constants'
import contextToPath from '../../selectors/contextToPath'
import exportContext from '../../selectors/exportContext'
import getRootPath from '../../selectors/getRootPath'
import store from '../../stores/app'
import expectPathToEqual from '../../test-helpers/expectPathToEqual'
import initStore from '../../test-helpers/initStore'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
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

  // https://github.com/cybersemics/em/issues/6648
  it('Undo after opening Quick Add after a paste closes it and keeps the pasted thoughts', async () => {
    store.dispatch(newThought({}))
    store.dispatch(
      importData({
        path: contextToPath(store.getState(), [''])!,
        text: '- one two three\n- four five six',
      }),
    )
    await vi.runAllTimersAsync()
    executeCommand(quickAddCommand, { store })

    store.dispatch(undo())

    expect(getRootPath(store.getState())).toEqual(HOME_PATH)
    expectPathToEqual(store.getState(), store.getState().cursor, ['one two three'])
    expect(exportContext(store.getState(), HOME_PATH, 'text/plain')).toBe(`- ${HOME_TOKEN}
  - one two three
  - four five six`)
    expect(store.getState().alert?.value).toBe('Undo: Quick Add')
  })

  it('Undo after moving the cursor and opening Quick Add keeps the thoughts', () => {
    store.dispatch([newThought({ value: 'a' }), newThought({ value: 'b' }), setCursor(['a'])])
    executeCommand(quickAddCommand, { store })

    store.dispatch(undo())

    expect(getRootPath(store.getState())).toEqual(HOME_PATH)
    expectPathToEqual(store.getState(), store.getState().cursor, ['a'])
    expect(exportContext(store.getState(), HOME_PATH, 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a
  - b`)
  })

  it('Undo after closing Quick Add reopens it and keeps the thoughts', () => {
    store.dispatch([newThought({ value: 'a' }), newThought({ value: 'b' })])
    executeCommand(quickAddCommand, { store })
    executeCommand(quickAddCommand, { store })

    store.dispatch(undo())

    expect(getRootPath(store.getState())).toEqual(ABSOLUTE_PATH)
    expect(exportContext(store.getState(), HOME_PATH, 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a
  - b`)
  })

  it('Undo and Redo treat Quick Add as a step of its own', () => {
    store.dispatch([newThought({ value: 'a' }), newThought({ value: 'b' })])
    executeCommand(quickAddCommand, { store })
    store.dispatch(newThought({ value: 'x' }))
    store.dispatch([undo(), undo(), undo()])

    expect(exportContext(store.getState(), HOME_PATH, 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a`)

    // b is restored without opening Quick Add
    store.dispatch(redo())
    expect(getRootPath(store.getState())).toEqual(HOME_PATH)
    expect(exportContext(store.getState(), HOME_PATH, 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a
  - b`)

    // Quick Add is opened without restoring x
    store.dispatch(redo())
    expect(getRootPath(store.getState())).toEqual(ABSOLUTE_PATH)
    expect(exportContext(store.getState(), ABSOLUTE_PATH, 'text/plain')).toBe(`- ${ABSOLUTE_TOKEN}`)

    store.dispatch(redo())
    expect(exportContext(store.getState(), ABSOLUTE_PATH, 'text/plain')).toBe(`- ${ABSOLUTE_TOKEN}
  - x`)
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
