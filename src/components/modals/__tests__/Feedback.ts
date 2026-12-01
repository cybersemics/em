import { render, screen } from '@testing-library/react'
import { act, createElement } from 'react'
import { Provider } from 'react-redux'
import store from '../../../stores/app'
import viewportStore from '../../../stores/viewportStore'
import virtualKeyboardStore from '../../../stores/virtualKeyboardStore'
import Feedback from '../Feedback'

vi.mock('../../../browser', async importOriginal => {
  const browser = await importOriginal<typeof import('../../../browser')>()
  return { ...browser, isAndroid: true, isCapacitor: () => true, isTouch: true }
})

/** Shows the keyboard as Capacitor's Keyboard plugin reports it, with the WebView at the given height. */
const openKeyboard = async ({ innerHeight, keyboardHeight }: { innerHeight: number; keyboardHeight: number }) => {
  await act(async () => {
    window.innerHeight = innerHeight
    viewportStore.update({ innerHeight, virtualKeyboardHeight: keyboardHeight })
    virtualKeyboardStore.update({ open: true, height: keyboardHeight })
    window.dispatchEvent(new Event('resize'))
  })
}

const fullHeight = window.innerHeight

beforeEach(() => {
  vi.spyOn(window.screen, 'height', 'get').mockReturnValue(640)
})

afterEach(() => {
  window.innerHeight = fullHeight
  vi.restoreAllMocks()
})

// https://github.com/cybersemics/em/pull/6073#issuecomment-6594233627
it('uses the resized Android Capacitor viewport above the keyboard', async () => {
  render(createElement(Provider, { store, children: createElement(Feedback) }))
  await openKeyboard({ innerHeight: 341, keyboardHeight: 299 })
  expect(screen.getByTestId('dialog-overlay').style.height).toBe('341px')
})

// https://github.com/cybersemics/em/pull/6073#issuecomment-6594233627
it('fits above a keyboard drawn over an edge-to-edge Android Capacitor WebView', async () => {
  render(createElement(Provider, { store, children: createElement(Feedback) }))
  await openKeyboard({ innerHeight: 640, keyboardHeight: 299 })
  expect(screen.getByTestId('dialog-overlay').style.height).toBe('341px')
})
