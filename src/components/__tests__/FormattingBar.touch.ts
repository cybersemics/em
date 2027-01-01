import { createEvent, fireEvent, render } from '@testing-library/react'
import { processFrame, time } from 'motion/react'
import { Children, act, createElement } from 'react'
import { Provider } from 'react-redux'
import { clearActionCreator as clear } from '../../actions/clear'
import { importTextActionCreator as importText } from '../../actions/importText'
import { toggleDropdownActionCreator as toggleDropdown } from '../../actions/toggleDropdown'
import { toggleFormattingBarActionCreator as toggleFormattingBar } from '../../actions/toggleFormattingBar'
import { HOME_TOKEN } from '../../constants'
import testFlags from '../../e2e/testFlags'
import exportContext from '../../selectors/exportContext'
import store from '../../stores/app'
import formattingBarPopoverInfoStore from '../../stores/formattingBarPopoverInfoStore'
import virtualKeyboardStore from '../../stores/virtualKeyboardStore'
import contextToPathOrThrow from '../../test-helpers/contextToPathOrThrow'
import dispatch from '../../test-helpers/dispatch'
import initStore from '../../test-helpers/initStore'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import initialState from '../../util/initialState'
import ColorPicker from '../ColorPicker'
import Editable from '../Editable'
import FormattingBar from '../FormattingBar'

// The Formatting Bar is only rendered on a touch device. The whole app cannot be mounted with isTouch true, since
// TraceGesture renders a signature pad onto a canvas that jsdom does not implement, so the bar is rendered on its own.
vi.mock('../../browser', async importOriginal => {
  const actual = await importOriginal<typeof import('../../browser')>()
  return { ...actual, isTouch: true }
})

const initialAnimationEnabled = testFlags.animationEnabled

beforeEach(async () => {
  await initStore()
  // The bar is shown above the virtual keyboard, which jsdom does not have.
  virtualKeyboardStore.update({ open: true, height: 300 })
  // The info button's state is shared by every picker and outlives a test.
  formattingBarPopoverInfoStore.update(false)
})

afterEach(async () => {
  act(() => virtualKeyboardStore.update({ open: false, height: 0 }))
  // Closing the keyboard closes any open picker; let its closing animation finish inside act.
  await act(vi.runAllTimersAsync)
  testFlags.animationEnabled = initialAnimationEnabled
})

/** Renders the bar and optional picker with the application store. */
const renderWithStore = (...children: React.ReactElement[]) =>
  render(createElement(Provider, { store, children: Children.toArray(children) }))

/** Taps an element within act blocks, simulating touchstart and touchend separately. Returns the touchend event, whose defaultPrevented says whether the tap was consumed, i.e. whether the browser would go on to move the focus out of the editable and close the virtual keyboard. */
const tap = async (selector: string): Promise<Event> => {
  const el = document.querySelector(selector)
  if (!el) {
    throw new Error(`Element not found for selector: ${selector}`)
  }
  await act(async () => {
    fireEvent.touchStart(el)
  })
  const touchEnd = createEvent.touchEnd(el)
  await act(async () => {
    fireEvent(el, touchEnd)
  })
  return touchEnd
}

it('set a heading level from the Formatting Bar heading picker', async () => {
  await dispatch([importText({ text: '- hello' }), setCursor(['hello']), toggleFormattingBar({ value: true })])
  renderWithStore(createElement(FormattingBar))

  const buttonTouchEnd = await tap('[aria-label="Heading"]')
  const optionTouchEnd = await tap('[aria-label="Heading Picker"] [aria-label="Heading 2"]')
  await act(vi.runAllTimersAsync)

  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toEqual(`- ${HOME_TOKEN}
  - hello
    - =heading2`)
  // Both taps are consumed, so neither moves the focus out of the editable and closes the virtual keyboard.
  expect(buttonTouchEnd.defaultPrevented).toBe(true)
  expect(optionTouchEnd.defaultPrevented).toBe(true)
})

it('open the Color Picker only in the Formatting Bar when its Text Color button is tapped', async () => {
  await dispatch([importText({ text: '- hello' }), setCursor(['hello']), toggleFormattingBar({ value: true })])
  // The Toolbar renders its own Color Picker inside its Text Color button, which must stay closed.
  renderWithStore(createElement(FormattingBar), createElement(ColorPicker))

  await tap('[aria-label="Text Color"]')

  expect(document.querySelectorAll('[aria-label="Color Picker"]')).toHaveLength(1)
})

it('close a picker opened from the Formatting Bar when the bar is closed', async () => {
  // The picker stays mounted until its closing animation ends, so make the animation instant.
  testFlags.animationEnabled = false
  await dispatch([importText({ text: '- hello' }), setCursor(['hello']), toggleFormattingBar({ value: true })])
  renderWithStore(createElement(FormattingBar))

  await tap('[aria-label="Heading"]')
  expect(document.querySelector('[aria-label="Heading Picker"]')).not.toBeNull()

  await tap('[aria-label="Close formatting bar"]')
  await act(vi.runAllTimersAsync)

  expect(document.querySelector('[aria-label="Heading Picker"]')).toBeNull()
})

it('mark the default text color swatch for a thought with no color', async () => {
  await dispatch([importText({ text: '- hello' }), setCursor(['hello']), toggleFormattingBar({ value: true })])
  renderWithStore(createElement(FormattingBar))

  await tap('[aria-label="Text Color"]')

  const selected = Array.from(document.querySelectorAll('[aria-label="Color Picker"] [data-selected="true"]'))
  expect(selected.map(option => option.getAttribute('aria-label'))).toEqual(['default'])
})

it('highlight a picker button in the Formatting Bar only while its picker is open', async () => {
  await dispatch([importText({ text: '- hello' }), setCursor(['hello']), toggleFormattingBar({ value: true })])
  renderWithStore(createElement(FormattingBar))

  const textColorButton = '[aria-label="Text Color"]'
  expect(document.querySelector(textColorButton)?.getAttribute('data-active')).toBe('false')

  await tap(textColorButton)

  expect(document.querySelector(textColorButton)?.getAttribute('data-active')).toBe('true')
})

it('keep the keyboard open when a tap in the Formatting Bar misses its buttons', async () => {
  await dispatch([importText({ text: '- hello' }), setCursor(['hello']), toggleFormattingBar({ value: true })])
  renderWithStore(createElement(FormattingBar))

  // The bar itself, i.e. a tap between the buttons or near the edge of the bar.
  const touchEnd = await tap('[role="toolbar"][aria-label="Formatting Bar"]')

  expect(touchEnd.defaultPrevented).toBe(true)
})

it('show the description of a Formatting Bar picker when its info button is tapped', async () => {
  await dispatch([importText({ text: '- hello' }), setCursor(['hello']), toggleFormattingBar({ value: true })])
  renderWithStore(createElement(FormattingBar))

  await tap('[aria-label="Heading"]')
  const picker = '[aria-label="Heading Picker"]'
  /** Returns the picker's description element, which stays mounted while hidden so that it can animate in. */
  const description = () => document.querySelector(`${picker} [aria-hidden]`)
  expect(description()?.textContent).toContain('headings of different sizes')
  expect(description()?.getAttribute('aria-hidden')).toBe('true')

  const infoTouchEnd = await tap(`${picker} [aria-label="Info"]`)

  expect(description()?.getAttribute('aria-hidden')).toBe('false')
  // The picker stays open, and the tap is consumed so the keyboard stays open too.
  expect(infoTouchEnd.defaultPrevented).toBe(true)
})

it('show the description in every Formatting Bar picker once the info button is tapped in one', async () => {
  await dispatch([importText({ text: '- hello' }), setCursor(['hello']), toggleFormattingBar({ value: true })])
  renderWithStore(createElement(FormattingBar))

  await tap('[aria-label="Heading"]')
  await tap('[aria-label="Heading Picker"] [aria-label="Info"]')
  await tap('[aria-label="Text Color"]')

  expect(document.querySelector('[aria-label="Color Picker"] [aria-label="Info"]')?.getAttribute('aria-pressed')).toBe(
    'true',
  )
})

it('starts closed and persists opening and closing without releasing editor focus', async () => {
  // initStore cleared storage; reconstruct state from that fresh preference.
  await dispatch(clear())
  renderWithStore(createElement(FormattingBar))
  const bar = document.querySelector('[aria-label="Formatting Bar"]')
  expect(bar?.hasAttribute('inert')).toBe(true)
  expect(initialState().showFormattingBar).toBe(false)

  const open = await tap('[aria-label="Open formatting bar"]')
  expect(open.defaultPrevented).toBe(true)
  expect(bar?.hasAttribute('inert')).toBe(false)
  expect(initialState().showFormattingBar).toBe(true)

  const close = await tap('[aria-label="Close formatting bar"]')
  expect(close.defaultPrevented).toBe(true)
  expect(bar?.hasAttribute('inert')).toBe(true)
  expect(initialState().showFormattingBar).toBe(false)
})

// https://github.com/cybersemics/em/pull/5790#issuecomment-7363163189
it('slides away on Safari blur and returns if editing resumes before the keyboard settles', async () => {
  const vendor = vi.spyOn(navigator, 'vendor', 'get').mockReturnValue('Apple Computer, Inc.')
  const scrollHeight = vi.spyOn(document.body, 'scrollHeight', 'get').mockReturnValue(1200)
  onTestFinished(() => {
    vendor.mockRestore()
    scrollHeight.mockRestore()
  })
  await dispatch([importText({ text: '- hello' }), setCursor(['hello']), toggleFormattingBar({ value: true })])
  const path = contextToPathOrThrow(store.getState(), ['hello'], 'FormattingBar')
  const { container } = renderWithStore(
    createElement(Editable, { key: 'editor', isEditing: true, isVisible: true, path, rank: 0, simplePath: path }),
    createElement(FormattingBar, { key: 'bar' }),
  )
  const editable = container.querySelector<HTMLElement>('[data-editable]')!
  const bar = container.querySelector<HTMLElement>('[data-formatting-bar-open=true]')!
  fireEvent.focus(editable)
  expect(bar.hasAttribute('inert')).toBe(false)
  const keyboardTop = bar.style.top
  expect(keyboardTop).toContain('calc(')

  // Safari has blurred the editor but still reports the full keyboard height.
  fireEvent.blur(editable)
  expect(bar.style.getPropertyValue('--keyboard-height')).toBe('300px')
  expect(bar.hasAttribute('inert')).toBe(true)

  // The keyboard spring must not move the bar a second time under its own slide.
  act(() => virtualKeyboardStore.update({ height: 100 }))
  act(() => processFrame(time.now() + 20))
  expect(bar.style.top).toBe(keyboardTop)
  expect(bar.style.translate).toContain('-300px')

  fireEvent.focus(editable)
  act(() => processFrame(time.now() + 40))
  expect(bar.style.top).toBe(keyboardTop)
  expect(bar.style.translate).toContain('-100px')
  expect(bar.style.getPropertyValue('--keyboard-height')).toBe('0px')
  expect(bar.hasAttribute('inert')).toBe(false)
})

it('apply a format once on touch release and consume the following click', async () => {
  await dispatch([importText({ text: '- hello' }), setCursor(['hello']), toggleFormattingBar({ value: true })])
  const path = contextToPathOrThrow(store.getState(), ['hello'], 'formatting button fixture')
  const view = renderWithStore(
    createElement(Editable, { path, simplePath: path, isEditing: true, isVisible: true }),
    createElement(FormattingBar),
  )
  const bold = view.getByRole('button', { name: 'Bold' })

  const release = await tap('[aria-label="Bold"]')
  await act(async () => {
    fireEvent.click(bold)
    await vi.runAllTimersAsync()
  })

  expect(release.defaultPrevented).toBe(true)
  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - **hello**`)
})

it('cancel a formatting press when the finger moves or the browser cancels the touch', async () => {
  await dispatch([importText({ text: '- hello' }), setCursor(['hello']), toggleFormattingBar({ value: true })])
  const path = contextToPathOrThrow(store.getState(), ['hello'], 'formatting button fixture')
  const view = renderWithStore(
    createElement(Editable, { path, simplePath: path, isEditing: true, isVisible: true }),
    createElement(FormattingBar),
  )
  const bold = view.getByRole('button', { name: 'Bold' })

  await act(async () => {
    fireEvent.touchStart(bold, { touches: [{ clientX: 50, clientY: 50 }] })
    fireEvent.touchMove(bold, { touches: [{ clientX: 80, clientY: 50 }] })
    fireEvent.touchEnd(bold)
    fireEvent.touchStart(bold, { touches: [{ clientX: 50, clientY: 50 }] })
    fireEvent.touchCancel(bold)
    fireEvent.touchEnd(bold)
    await vi.runAllTimersAsync()
  })

  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - hello`)
})

it('consume a disabled formatting button tap without executing it', async () => {
  const view = renderWithStore(createElement(FormattingBar))
  const bold = view.getByRole('button', { name: 'Bold' })
  expect(bold.getAttribute('aria-disabled')).toBe('true')

  const release = await tap('[aria-label="Bold"]')
  await act(vi.runAllTimersAsync)

  expect(release.defaultPrevented).toBe(true)
  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}`)
})

it('moves an open Color Picker from the Toolbar to the formatting bar in one tap', async () => {
  await dispatch([
    importText({ text: '- hello' }),
    setCursor(['hello']),
    toggleFormattingBar({ value: true }),
    toggleDropdown({ dropDownType: 'colorPicker', value: true }),
  ])
  renderWithStore(createElement(FormattingBar), createElement(ColorPicker))
  expect(document.querySelectorAll('[aria-label="Color Picker"]')).toHaveLength(1)
  // Only the formatting-bar presentation has an Info button.
  expect(document.querySelector('[aria-label="Color Picker"] [aria-label="Info"]')).toBeNull()

  const touchEnd = await tap('[aria-label="Text Color"]')

  expect(document.querySelectorAll('[aria-label="Color Picker"]')).toHaveLength(1)
  expect(document.querySelector('[aria-label="Color Picker"] [aria-label="Info"]')).not.toBeNull()
  expect(touchEnd.defaultPrevented).toBe(true)
})
