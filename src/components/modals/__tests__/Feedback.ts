import { render, screen } from '@testing-library/react'
import { act, createElement } from 'react'
import { Provider } from 'react-redux'
import * as browser from '../../../browser'
import store from '../../../stores/app'
import viewportStore from '../../../stores/viewportStore'
import virtualKeyboardStore from '../../../stores/virtualKeyboardStore'
import Feedback from '../Feedback'

vi.mock('../../../browser', async importOriginal => {
  const browser = await importOriginal<typeof import('../../../browser')>()
  return { ...browser, isAndroid: true, isCapacitor: () => true, isSafari: () => false, isTouch: true }
})

// https://github.com/cybersemics/em/pull/6073#issuecomment-6594233627
it.each([
  { viewportHeight: 341, case: 'resized' },
  { viewportHeight: 640, case: 'overlaid' },
])('fits the feedback dialog above the keyboard on Android Capacitor ($case)', async ({ viewportHeight }) => {
  const fullHeight = window.innerHeight
  try {
    window.innerHeight = 640
    render(createElement(Provider, { store, children: createElement(Feedback) }))

    await act(async () => {
      window.innerHeight = viewportHeight
      viewportStore.update({ innerHeight: viewportHeight, virtualKeyboardHeight: 299 })
      virtualKeyboardStore.update({ open: true, height: 299 })
      window.dispatchEvent(new Event('resize'))
    })
    expect(screen.getByTestId('dialog-overlay').style.height).toBe('341px')
  } finally {
    window.innerHeight = fullHeight
    await act(async () => {
      virtualKeyboardStore.update({ open: false, height: 0 })
    })
  }
})

// https://github.com/cybersemics/em/pull/6073#issuecomment-6773316738
it('expands feedback on the first viewport resize when the keyboard closes', async () => {
  const isCapacitor = vi.spyOn(browser, 'isCapacitor').mockReturnValue(false)
  const viewport = Object.assign(new EventTarget(), { height: 341 })
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport })
  vi.useFakeTimers()
  try {
    render(createElement(Provider, { store, children: createElement(Feedback) }))
    const overlay = screen.getByTestId('dialog-overlay')
    expect(overlay.style.height).toBe('341px')

    // Flush React without advancing the clock so a trailing resize cannot satisfy the assertion.
    await act(async () => {
      viewport.height = window.innerHeight
      viewport.dispatchEvent(new Event('resize'))
    })
    expect(overlay.style.height).toBe('')
  } finally {
    vi.useRealTimers()
    Reflect.deleteProperty(window, 'visualViewport')
    isCapacitor.mockRestore()
  }
})
