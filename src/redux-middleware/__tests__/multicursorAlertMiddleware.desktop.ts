import { alertActionCreator as alert } from '../../actions/alert'
import { clearMulticursorsActionCreator as clearMulticursors } from '../../actions/clearMulticursors'
import { importTextActionCreator as importText } from '../../actions/importText'
import { undoActionCreator as undo } from '../../actions/undo'
import { executeCommandWithMulticursor } from '../../commands'
import boldCommand from '../../commands/bold'
import deleteCommand from '../../commands/delete'
import favoriteCommand from '../../commands/favorite'
import store from '../../stores/app'
import { addMulticursorAtFirstMatchActionCreator as addMulticursor } from '../../test-helpers/addMulticursorAtFirstMatch'
import initStore from '../../test-helpers/initStore'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'

// The multicursor alert is only shown on desktop (touch devices get the Command Center instead), so emulate a desktop.
vi.mock('../../browser', async importOriginal => {
  const actual = await importOriginal<typeof import('../../browser')>()
  return { ...actual, isTouch: false }
})

beforeEach(initStore)

it('shows and clears the multicursor alert as the selection changes', async () => {
  store.dispatch([
    importText({
      text: `
        - a
        - b`,
    }),
    setCursor(['a']),
    addMulticursor(['a']),
    addMulticursor(['b']),
  ])
  await vi.runAllTimersAsync()
  expect(store.getState().alert?.value).toBe('2 thoughts selected')

  store.dispatch(clearMulticursors())
  await vi.runAllTimersAsync()
  expect(store.getState().alert).toBeFalsy()
})

// https://github.com/cybersemics/em/issues/5257
it('does not dismiss an alert that replaced the multicursor alert before the throttled clear fires', async () => {
  store.dispatch([
    importText({
      text: `
        - a
        - b`,
    }),
    setCursor(['a']),
    addMulticursor(['a']),
    addMulticursor(['b']),
  ])
  await vi.runAllTimersAsync()
  expect(store.getState().alert?.value).toBe('2 thoughts selected')

  // The clear is throttled; another alert lands before it fires.
  store.dispatch([clearMulticursors(), alert('Rate limit reached. Please try again later.')])
  await vi.runAllTimersAsync()
  expect(store.getState().alert?.value).toBe('Rate limit reached. Please try again later.')
})

// https://github.com/cybersemics/em/pull/6382#pullrequestreview-6068513847
it('restores the multicursor alert when an alert that replaced it is dismissed', async () => {
  store.dispatch([
    importText({
      text: `
        - a
        - b`,
    }),
    setCursor(['a']),
    addMulticursor(['a']),
    addMulticursor(['b']),
  ])
  await vi.runAllTimersAsync()
  expect(store.getState().alert?.value).toBe('2 thoughts selected')

  // An error alert replaces the multicursor alert, then times out.
  store.dispatch(alert('Cannot bump down thoughts from different parents.'))
  store.dispatch(alert(null))
  await vi.runAllTimersAsync()
  expect(store.getState().alert?.value).toBe('2 thoughts selected')
})

// https://github.com/cybersemics/em/issues/3962
it('shows the alert of a command until it is dismissed, then restores the multicursor alert', async () => {
  store.dispatch([
    importText({
      text: `
        - a
        - b`,
    }),
    setCursor(['a']),
    addMulticursor(['a']),
    addMulticursor(['b']),
  ])
  await vi.runAllTimersAsync()
  expect(store.getState().alert?.value).toBe('2 thoughts selected')

  executeCommandWithMulticursor(favoriteCommand, { store })
  await vi.runAllTimersAsync()
  expect(store.getState().alert?.value).toBe('Added 2 thoughts to favorites.')

  store.dispatch(alert(null))
  await vi.runAllTimersAsync()
  expect(store.getState().alert?.value).toBe('2 thoughts selected')
})

it('keeps the multicursor alert when a command that raises no alert is executed', async () => {
  store.dispatch([
    importText({
      text: `
        - a
        - b`,
    }),
    setCursor(['a']),
    addMulticursor(['a']),
    addMulticursor(['b']),
  ])
  await vi.runAllTimersAsync()

  executeCommandWithMulticursor(boldCommand, { store })
  await vi.runAllTimersAsync()
  expect(store.getState().alert?.value).toBe('2 thoughts selected')
})

it('shows the undo alert when undo restores the selection', async () => {
  store.dispatch([
    importText({
      text: `
        - a
        - b
        - c`,
    }),
    setCursor(['a']),
    addMulticursor(['a']),
    addMulticursor(['b']),
  ])
  await vi.runAllTimersAsync()
  executeCommandWithMulticursor(deleteCommand, { store })
  await vi.runAllTimersAsync()
  expect(store.getState().alert?.value).toBe('Deleted 2 thoughts.')

  store.dispatch(undo())
  await vi.runAllTimersAsync()
  expect(store.getState().alert?.value).toBe('Undo: Delete')

  store.dispatch(alert(null))
  await vi.runAllTimersAsync()
  expect(store.getState().alert?.value).toBe('2 thoughts selected')
})

it('updates the multicursor alert when the selection changes while another alert is shown', async () => {
  store.dispatch([
    importText({
      text: `
        - a
        - b`,
    }),
    setCursor(['a']),
    addMulticursor(['a']),
  ])
  await vi.runAllTimersAsync()
  executeCommandWithMulticursor(favoriteCommand, { store })
  await vi.runAllTimersAsync()
  expect(store.getState().alert?.value).toBe('Added 1 thought to favorites.')

  store.dispatch(addMulticursor(['b']))
  await vi.runAllTimersAsync()
  expect(store.getState().alert?.value).toBe('2 thoughts selected')
})
