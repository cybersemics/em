/**
 * IOS Safari page selection tests that need a newer WebKit than the suite's default device. Runs on iOS 26.
 * Uses WDIO test runner with Mocha framework.
 */
import hideKeyboardByTappingDone from '../helpers/hideKeyboardByTappingDone'
import newThought from '../helpers/newThought'

describe('Page selection', () => {
  // A double tap on the placeholder of an empty thought selects the page for the same reason (#5877).
  // https://github.com/cybersemics/em/issues/6657
  it('a gesture drawn right after a tap does not select the page', async () => {
    await newThought()
    await hideKeyboardByTappingDone()

    // Tap the empty space in the middle of the screen, then press the same spot again within the double tap interval,
    // hold, and swipe left.
    const { width, height } = await browser.getWindowSize()
    await browser.performActions([
      {
        type: 'pointer',
        id: 'finger1',
        parameters: { pointerType: 'touch' },
        actions: [
          { type: 'pointerMove', duration: 0, origin: 'viewport', x: Math.round(width / 2), y: Math.round(height / 2) },
          { type: 'pointerDown', button: 0 },
          { type: 'pause', duration: 80 },
          { type: 'pointerUp', button: 0 },
          { type: 'pause', duration: 100 },
          { type: 'pointerDown', button: 0 },
          { type: 'pointerMove', duration: 700, origin: 'pointer', x: 0, y: 0 },
          { type: 'pointerMove', duration: 300, origin: 'pointer', x: -80, y: 0 },
          { type: 'pointerUp', button: 0 },
        ],
      },
    ])

    expect(await browser.execute(() => document.getSelection()?.type)).not.toBe('Range')
  })
})
