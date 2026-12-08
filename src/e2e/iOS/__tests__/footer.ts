/**
 * IOS Safari footer tests.
 * Uses WDIO test runner with Mocha framework.
 */
import $ from '../helpers/$'
import gesture from '../helpers/gesture'
import getElementRectByScreen from '../helpers/getElementRectByScreen'
import getNativeElementRect from '../helpers/getNativeElementRect'
import newThought from '../helpers/newThought'
import waitUntil from '../helpers/waitUntil'

describe('Footer', () => {
  // https://github.com/cybersemics/em/issues/6487
  it.skip('stays hidden below the keyboard when scrolled to the bottom', async () => {
    await newThought()

    // Swipe up in the scroll zone on the right, which scrolls the page instead of activating a gesture.
    const { width, height } = await browser.getWindowSize()
    await gesture('uuu', { xStart: width - 50, yStart: height / 2 })
    await gesture('uuu', { xStart: width - 50, yStart: height / 2 })
    await waitUntil(() =>
      browser.execute(() => window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1),
    )

    const footer = await $('[aria-label="footer"]')
    const visibility = await browser.execute(
      () => getComputedStyle(document.querySelector('[aria-label="footer"]')!).visibility,
    )
    const footerTop = (await getElementRectByScreen(footer)).y
    const keyboardTop = (await getNativeElementRect('//XCUIElementTypeKeyboard')).y

    const isFooterVisibleAboveKeyboard = visibility !== 'hidden' && footerTop < keyboardTop
    expect(isFooterVisibleAboveKeyboard).toBe(false)
  })
})
