import { importTextActionCreator as importText } from '../../actions/importText'
import { keyboardOpenActionCreator as keyboardOpen } from '../../actions/keyboardOpen'
import { newThoughtActionCreator as newThought } from '../../actions/newThought'
import { undoActionCreator as undo } from '../../actions/undo'
import { executeCommandWithMulticursor } from '../../commands'
import openCommandCenterCommand from '../../commands/openCommandCenter'
import redoCommand from '../../commands/redo'
import redoOptions from '../../selectors/redoOptions'
import store from '../../stores/app'
import initStore from '../../test-helpers/initStore'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'

vi.mock('../../browser', async importOriginal => {
  const actual = await importOriginal<typeof import('../../browser')>()
  return { ...actual, isTouch: true }
})

beforeEach(initStore)

it('Redo at a fork closes the virtual keyboard, so that it does not stay up beside the chooser, and keeps the fork', () => {
  store.dispatch([
    importText({
      text: `
        - a`,
    }),
    setCursor(['a']),
    newThought({ value: 'b', insertNewSubthought: true }),
    undo(),
  ])
  vi.advanceTimersByTime(60_000)
  store.dispatch([newThought({ value: 'c', insertNewSubthought: true }), undo(), keyboardOpen({ value: true })])

  executeCommandWithMulticursor(redoCommand, { store, type: 'gesture' })

  expect(store.getState().showRedoChooser).toBe(true)
  expect(store.getState().isKeyboardOpen).toBe(false)
  // closing the keyboard is not an undo step, so both branches are still offered
  expect(redoOptions(store.getState()).map(option => option.value)).toEqual(['c', 'b'])
})

it('opening the Command Center closes the Redo chooser', () => {
  store.dispatch([
    importText({
      text: `
        - a`,
    }),
    setCursor(['a']),
    newThought({ value: 'b', insertNewSubthought: true }),
    undo(),
    newThought({ value: 'c', insertNewSubthought: true }),
    undo(),
  ])
  executeCommandWithMulticursor(redoCommand, { store, type: 'gesture' })
  expect(store.getState().showRedoChooser).toBe(true)

  executeCommandWithMulticursor(openCommandCenterCommand, { store, type: 'gesture' })

  expect(store.getState().showCommandCenter).toBe(true)
  expect(store.getState().showRedoChooser).toBe(false)
})

it('Redo at a fork closes the Command Center and ends its multiselect', () => {
  store.dispatch([
    importText({
      text: `
        - a`,
    }),
    setCursor(['a']),
    newThought({ value: 'b', insertNewSubthought: true }),
    undo(),
    newThought({ value: 'c', insertNewSubthought: true }),
    undo(),
  ])
  executeCommandWithMulticursor(openCommandCenterCommand, { store, type: 'gesture' })
  expect(store.getState().showCommandCenter).toBe(true)

  executeCommandWithMulticursor(redoCommand, { store, type: 'gesture' })

  expect(store.getState().showRedoChooser).toBe(true)
  expect(store.getState().showCommandCenter).toBe(false)
  expect(store.getState().multicursors).toEqual({})
})
