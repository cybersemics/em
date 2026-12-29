import { page } from '../session'
import refresh from './refresh'

/**
 * Reloads the page with the browser identifying itself as Safari, so that the app takes its Mobile Safari paths, such as positioning fixed elements absolutely while the keyboard is open. Use on an emulated touch device, before arranging any thoughts. The rendering is still Chrome's.
 */
const emulateSafari = async () => {
  await page.evaluateOnNewDocument(() => {
    Object.defineProperty(Navigator.prototype, 'vendor', { configurable: true, get: () => 'Apple Computer, Inc.' })
    // Safari does not have the VirtualKeyboard API, which the app uses to detect the keyboard on Android.
    Reflect.deleteProperty(Navigator.prototype, 'virtualKeyboard')
  })
  await refresh()
}

export default emulateSafari
