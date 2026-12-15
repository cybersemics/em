import { page } from '../session'

/** Supplies a keyboard-resized viewport boundary, which headless Chromium cannot display. Page isolation restores the native API after each test. */
const setVisualViewportHeight = (height: number, { emulateSafari = false } = {}) =>
  page.evaluate(
    ({ height, emulateSafari }) => {
      if (emulateSafari)
        Object.defineProperty(navigator, 'vendor', { configurable: true, value: 'Apple Computer, Inc.' })
      Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: height })
      window.visualViewport!.dispatchEvent(new Event('resize'))
    },
    { height, emulateSafari },
  )

export default setVisualViewportHeight
