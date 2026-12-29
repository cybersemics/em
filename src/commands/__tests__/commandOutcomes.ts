import { errorActionCreator as error } from '../../actions/error'
import { importTextActionCreator as importText } from '../../actions/importText'
import { commandEmitter, executeCommandWithMulticursor } from '../../commands'
import store from '../../stores/app'
import initStore from '../../test-helpers/initStore'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import archiveCommand from '../archive'
import deleteCommand from '../delete'
import toggleDone from '../toggleDone'

beforeEach(initStore)
afterEach(() => vi.restoreAllMocks())

it('reports the command and actual source for a completed user invocation', () => {
  const report = vi.spyOn(commandEmitter, 'trigger')
  const onStateChange = vi.fn()
  const unsubscribe = store.subscribe(onStateChange)
  executeCommandWithMulticursor({ ...toggleDone, canExecute: () => true, exec: () => {} }, { store, type: 'gesture' })
  expect(report).toHaveBeenCalledExactlyOnceWith('commandSucceeded', {
    commandId: 'toggleDone',
    source: 'gesture',
  })
  expect(onStateChange).not.toHaveBeenCalled()
  unsubscribe()
})

it('reports an asynchronous command without waiting for its work to settle', () => {
  const report = vi.spyOn(commandEmitter, 'trigger')
  executeCommandWithMulticursor(
    { ...toggleDone, canExecute: () => true, exec: () => new Promise<void>(() => {}) },
    { store, type: 'keyboard' },
  )
  expect(report).toHaveBeenCalledOnce()
})

it('does not report a command that cannot execute', () => {
  const report = vi.spyOn(commandEmitter, 'trigger')
  executeCommandWithMulticursor({ ...toggleDone, canExecute: () => false, exec: () => {} }, { store, type: 'keyboard' })
  expect(report).not.toHaveBeenCalled()
})

it('does not report a command that raises an error', () => {
  const report = vi.spyOn(commandEmitter, 'trigger')
  executeCommandWithMulticursor(
    { ...toggleDone, canExecute: () => true, exec: dispatch => dispatch(error({ value: 'Read-only' })) },
    { store, type: 'keyboard' },
  )
  expect(report).not.toHaveBeenCalled()
})

it('does not report a command that could not act on the cursor', () => {
  const report = vi.spyOn(commandEmitter, 'trigger')
  executeCommandWithMulticursor(
    { ...toggleDone, canExecute: () => true, exec: () => false },
    { store, type: 'gesture' },
  )
  expect(report).not.toHaveBeenCalled()
})

it('does not report deleting a read-only thought', () => {
  store.dispatch([importText({ text: '- a\n  - =readonly' }), setCursor(['a'])])
  const report = vi.spyOn(commandEmitter, 'trigger')
  executeCommandWithMulticursor(deleteCommand, { store, type: 'gesture' })
  expect(report).not.toHaveBeenCalled()
})

it('does not report archiving a read-only thought', () => {
  store.dispatch([importText({ text: '- a\n  - =readonly' }), setCursor(['a'])])
  const report = vi.spyOn(commandEmitter, 'trigger')
  executeCommandWithMulticursor(archiveCommand, { store, type: 'gesture' })
  expect(report).not.toHaveBeenCalled()
})
