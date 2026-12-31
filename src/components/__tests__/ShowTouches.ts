import { act } from 'react'
import showTouchesStore from '../../stores/showTouchesStore'
import createTestApp, { cleanupTestApp } from '../../test-helpers/createTestApp'
import dispatchTouchEvent from '../../test-helpers/dispatchTouchEvent'
import storage from '../../util/storage'

// Which touches are drawn, and where, is covered by src/util/__tests__/trackPrimaryTouch.ts.

/** Turns Show Touches on or off on this device. */
const setShowTouches = (value: boolean) => act(() => showTouchesStore.update({ enabled: value }))

/** Returns the Show Touches canvas, or null while the setting is off. */
const canvas = () => document.querySelector<HTMLCanvasElement>('[data-testid="show-touches"]')

const finger = { identifier: 0, clientX: 10, clientY: 20 }

beforeEach(createTestApp)
afterEach(cleanupTestApp)
afterEach(() => vi.restoreAllMocks())

it('draws nothing while the setting is off', () => {
  dispatchTouchEvent('touchstart', [finger])

  expect(canvas()).toBeNull()
})

it('draws over the app while the setting is on, and remembers it on this device only', async () => {
  await setShowTouches(true)

  expect(canvas()).not.toBeNull()
  expect(storage.getItem('showTouches')).toBe('true')

  await setShowTouches(false)

  expect(canvas()).toBeNull()
  expect(storage.getItem('showTouches')).toBeNull()
})

it('fades touches by default, and remembers Auto Fade turned off on this device only', async () => {
  expect(showTouchesStore.getState().autoFade).toBe(true)
  expect(storage.getItem('showTouchesAutoFade')).toBeNull()

  await act(() => showTouchesStore.update({ autoFade: false }))
  expect(storage.getItem('showTouchesAutoFade')).toBe('false')

  await act(() => showTouchesStore.update({ autoFade: true }))
  expect(storage.getItem('showTouchesAutoFade')).toBeNull()
})

it('does not prevent or stop the touch events it draws', async () => {
  await setShowTouches(true)
  const received: string[] = []
  /** Records each touch event that reaches the body. */
  const record = (e: Event) => received.push(e.type)
  const types = ['touchstart', 'touchmove', 'touchend'] as const
  types.forEach(type => document.body.addEventListener(type, record))

  const events = [
    dispatchTouchEvent('touchstart', [finger]),
    dispatchTouchEvent('touchmove', [{ ...finger, clientX: 30 }]),
    dispatchTouchEvent('touchend', [finger], { touches: [] }),
  ]
  types.forEach(type => document.body.removeEventListener(type, record))

  expect(received).toEqual(['touchstart', 'touchmove', 'touchend'])
  expect(events.map(e => e.defaultPrevented)).toEqual([false, false, false])
})

// jsdom has no layout, so the browser's measurements are stubbed. What a touch is drawn at is only right on the screen
// when the canvas is drawn at the size it is displayed at.
it('is drawn at the size it is displayed at after the address bar of a mobile browser collapses', async () => {
  const displayed = { height: 775 }
  // the document element keeps its height when the address bar collapses, while the fixed canvas grows
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (this: Element) {
    return this === canvas() ? displayed.height : 775
  })

  /** Reports a new size to the page as a browser does, through the canvas's ResizeObserver and a window resize. */
  const resizeViewport = () =>
    act(() => {
      const { calls, instances } = vi.mocked(ResizeObserver).mock
      instances.forEach((observer, i) => {
        if (vi.mocked(observer.observe).mock.calls.some(([target]) => target === canvas())) calls[i][0]([], observer)
      })
      window.dispatchEvent(new Event('resize'))
    })

  await setShowTouches(true)
  await resizeViewport()
  expect(canvas()!.height).toBe(775 * window.devicePixelRatio)

  displayed.height = 815
  await resizeViewport()
  expect(canvas()!.height).toBe(815 * window.devicePixelRatio)
})
