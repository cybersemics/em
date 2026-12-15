import { importTextActionCreator as importText } from '../../../../actions/importText'
import { keyboardOpenActionCreator as keyboardOpen } from '../../../../actions/keyboardOpen'
import store from '../../../../stores/app'
import virtualKeyboardStore from '../../../../stores/virtualKeyboardStore'
import initStore from '../../../../test-helpers/initStore'
import selectRange from '../../../../test-helpers/selectRange'
import { setCursorFirstMatchActionCreator as setCursor } from '../../../../test-helpers/setCursorFirstMatch'
import * as selection from '../../../selection'
import iOSSafariHandler from '../iOSSafariHandler'

vi.mock('../../../../browser', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../../browser')>()
  return { ...actual, isTouch: true, isSafari: () => true }
})

beforeEach(initStore)
afterEach(() => iOSSafariHandler.destroy())

// Since iOS 27, Safari keeps a selected range alive across the blur that closes the keyboard, so the edit menu
// stayed on screen after the keyboard was gone.
it('clears a selected range when the keyboard closes', async () => {
  store.dispatch([
    importText({ text: '- Cybersemics Institute' }),
    setCursor(['Cybersemics Institute']),
    keyboardOpen({ value: true }),
  ])

  const editable = document.createElement('div')
  editable.setAttribute('contenteditable', 'true')
  editable.textContent = 'Cybersemics Institute'
  document.body.appendChild(editable)
  editable.focus()

  iOSSafariHandler.init()

  expect(selectRange(editable, 0, 'Cybersemics'.length)).toBe('Cybersemics')
  document.dispatchEvent(new Event('selectionchange'))
  await vi.runAllTimersAsync()
  expect(virtualKeyboardStore.getState().open).toBe(true)

  // the keyboard is dismissed natively, which blurs the editable and exits edit mode but leaves the range behind
  editable.blur()
  store.dispatch(keyboardOpen({ value: false }))
  expect(selection.isCollapsed()).toBe(false)

  window.dispatchEvent(new Event('resize'))
  await vi.runAllTimersAsync()

  // the range is gone, so the edit menu has nothing left to display
  expect(selection.isActive()).toBe(false)

  document.body.removeChild(editable)
})

// iOS also shows the edit menu (Paste | Select | Select All) for a tapped caret, which stayed on screen after the
// keyboard was gone.
it('clears a collapsed caret when the keyboard closes', async () => {
  store.dispatch([importText({ text: '- Cybersemics' }), setCursor(['Cybersemics']), keyboardOpen({ value: true })])

  const editable = document.createElement('div')
  editable.setAttribute('contenteditable', 'true')
  editable.setAttribute('data-editable', 'true')
  editable.textContent = 'Cybersemics'
  document.body.appendChild(editable)
  editable.focus()

  iOSSafariHandler.init()

  selectRange(editable, 'Cyber'.length, 'Cyber'.length)
  document.dispatchEvent(new Event('selectionchange'))
  await vi.runAllTimersAsync()
  expect(virtualKeyboardStore.getState().open).toBe(true)

  // the keyboard is dismissed natively, which blurs the editable and exits edit mode but leaves the caret behind
  editable.blur()
  store.dispatch(keyboardOpen({ value: false }))
  expect(selection.isActive()).toBe(true)

  window.dispatchEvent(new Event('resize'))
  await vi.runAllTimersAsync()

  // the caret is gone, so the edit menu has nothing left to display
  expect(selection.isActive()).toBe(false)

  document.body.removeChild(editable)
})

it('keeps the caret of a thought that has focus when the keyboard closes', async () => {
  store.dispatch([importText({ text: '- Cybersemics' }), setCursor(['Cybersemics']), keyboardOpen({ value: true })])

  const editable = document.createElement('div')
  editable.setAttribute('contenteditable', 'true')
  editable.setAttribute('data-editable', 'true')
  editable.textContent = 'Cybersemics'
  document.body.appendChild(editable)
  editable.focus()

  iOSSafariHandler.init()

  selectRange(editable, 'Cyber'.length, 'Cyber'.length)
  document.dispatchEvent(new Event('selectionchange'))
  await vi.runAllTimersAsync()
  expect(virtualKeyboardStore.getState().open).toBe(true)

  // edit mode ends while the thought still has focus
  store.dispatch(keyboardOpen({ value: false }))

  window.dispatchEvent(new Event('resize'))
  await vi.runAllTimersAsync()

  expect(selection.isActive()).toBe(true)
  expect(document.activeElement).toBe(editable)

  document.body.removeChild(editable)
})

// https://github.com/cybersemics/em/pull/6073#issuecomment-7348544841
it.skip('keeps the caret when a native input takes focus from a thought', async () => {
  store.dispatch([importText({ text: '- Cybersemics' }), setCursor(['Cybersemics']), keyboardOpen({ value: true })])
  const editable = document.createElement('div')
  editable.setAttribute('contenteditable', 'true')
  editable.setAttribute('data-editable', 'true')
  document.body.appendChild(editable)
  editable.focus()

  iOSSafariHandler.init()
  document.dispatchEvent(new Event('selectionchange'))
  await vi.runAllTimersAsync()
  expect(virtualKeyboardStore.getState().open).toBe(true)

  // Opening Feedback ends thought editing, but the keyboard stays up for Name.
  const input = document.createElement('input')
  document.body.appendChild(input)
  input.focus()
  expect(window.getSelection()?.focusNode).toBe(input)
  store.dispatch(keyboardOpen({ value: false }))
  document.dispatchEvent(new Event('selectionchange'))
  await vi.runAllTimersAsync()

  expect(document.activeElement).toBe(input)
  expect(window.getSelection()?.focusNode).toBe(input)
  input.remove()
  editable.remove()
})
