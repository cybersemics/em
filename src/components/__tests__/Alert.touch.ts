import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MotionGlobalConfig, processFrame, time } from 'motion/react'
import { act, createElement } from 'react'
import { Provider } from 'react-redux'
import { alertActionCreator as alert } from '../../actions/alert'
import store from '../../stores/app'
import dispatch from '../../test-helpers/dispatch'
import initStore from '../../test-helpers/initStore'
import Alert from '../Notifications/Alert'

// The whole app cannot be mounted with isTouch true, since TraceGesture renders a signature pad onto a canvas
// that jsdom does not implement, so Alert is rendered on its own.
vi.mock('../../browser', async importOriginal => {
  const actual = await importOriginal<typeof import('../../browser')>()
  return { ...actual, isTouch: true }
})

beforeEach(initStore)
beforeEach(() => {
  // Motion's frameloop runs on the requestAnimationFrame it captured at import, which fake timers do not drive. Step
  // its frames on a timeline the test controls instead, so the alert's fade can be run to its end.
  MotionGlobalConfig.useManualTiming = true
})
afterEach(() => {
  cleanup()
  MotionGlobalConfig.useManualTiming = false
})

/** Runs the alert's fade to its end. The first frame starts the animation and the second finishes it. */
const finishFade = () =>
  act(async () => {
    processFrame(time.now() + 1000)
    processFrame(time.now() + 1000)
  })

/** Swipes the alert 200px sideways with one finger, which is further than the distance that dismisses it. */
const swipeAlert = () =>
  act(async () => {
    const alertContent = screen.getByTestId('alert-content')
    fireEvent.touchStart(alertContent, { touches: [{ pageX: 200, pageY: 20, clientY: 20 }] })
    fireEvent.touchMove(alertContent, { touches: [{ pageX: 0, pageY: 20, clientY: 20 }] })
    fireEvent.touchEnd(alertContent, { touches: [] })
  })

// https://github.com/cybersemics/em/issues/3789
it('auto-dismisses on touch after a tap synthesizes mouseover', async () => {
  await dispatch(alert('Permanently deleted a', { clearDelay: 1000 }))
  render(createElement(Provider, { store, children: createElement(Alert) }))

  // A touch browser synthesizes mouseover from a tap, but no mouseout until the user taps elsewhere.
  fireEvent.mouseOver(screen.getByTestId('alert-content'))
  await act(vi.runAllTimersAsync)
  await finishFade()

  expect(screen.queryByTestId('alert-content')).toBeNull()
})

it('pauses the auto-dismiss timer while the alert is being touched', async () => {
  await dispatch(alert('Permanently deleted a', { clearDelay: 1000 }))
  render(createElement(Provider, { store, children: createElement(Alert) }))

  await act(async () => {
    fireEvent.touchStart(screen.getByTestId('alert-content'), { touches: [{ pageY: 0 }] })
  })
  await act(() => vi.advanceTimersByTimeAsync(2000))
  expect(screen.queryByTestId('alert-content')).not.toBeNull()

  await act(async () => {
    fireEvent.touchEnd(screen.getByTestId('alert-content'), { touches: [{ pageY: 0 }] })
  })
  await act(vi.runAllTimersAsync)
  await finishFade()
  expect(screen.queryByTestId('alert-content')).toBeNull()
})

it('swipes away an alert that the user can dismiss', async () => {
  await dispatch(alert('Permanently deleted a'))
  render(createElement(Provider, { store, children: createElement(Alert) }))

  await swipeAlert()
  await finishFade()

  expect(screen.queryByTestId('alert-content')).toBeNull()
})

it('does not swipe away an alert that the user cannot dismiss', async () => {
  await dispatch(alert('Loading thoughts...', { clearDelay: null, userCanDismiss: false }))
  render(createElement(Provider, { store, children: createElement(Alert) }))

  await swipeAlert()
  await finishFade()

  expect(screen.getByTestId('alert-content').textContent).toBe('Loading thoughts...')
})

it('gives an alert that replaces another its own full delay before it auto-dismisses', async () => {
  await dispatch(alert('Permanently deleted a', { clearDelay: 1000 }))
  render(createElement(Provider, { store, children: createElement(Alert) }))
  await act(() => vi.advanceTimersByTimeAsync(800))

  await act(() => dispatch(alert('Permanently deleted b', { clearDelay: 1000 })))
  await act(() => vi.advanceTimersByTimeAsync(500))
  // A cleared alert keeps its text while it fades, so run any fade to its end before looking.
  await finishFade()
  expect(screen.getByTestId('alert-content').textContent).toBe('Permanently deleted b')

  await act(() => vi.advanceTimersByTimeAsync(500))
  await finishFade()
  expect(screen.queryByTestId('alert-content')).toBeNull()
})
