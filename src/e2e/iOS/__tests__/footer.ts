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

/** Returns true if any part of the element is drawn above the top of the virtual keyboard. */
const isVisibleAboveKeyboard = async (selector: string, keyboardTop: number) => {
  const visibility = await browser.execute(
    (selector: string) => getComputedStyle(document.querySelector(selector)!).visibility,
    selector,
  )
  const top = (await getElementRectByScreen(await $(selector))).y
  return visibility !== 'hidden' && top < keyboardTop
}

describe('Footer', () => {
  // https://github.com/cybersemics/em/issues/6487
  it('stays hidden below the keyboard when scrolled to the bottom', async () => {
    await newThought()

    // Swipe up in the scroll zone on the right, which scrolls the page instead of activating a gesture.
    const { width, height } = await browser.getWindowSize()
    await gesture('uuu', { xStart: width - 50, yStart: height / 2 })
    await gesture('uuu', { xStart: width - 50, yStart: height / 2 })
    await waitUntil(() =>
      browser.execute(() => window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1),
    )

    // While editing, the nav bar is in normal flow just above the footer, so both are at the end of the document.
    const keyboardTop = (await getNativeElementRect('//XCUIElementTypeKeyboard')).y
    expect({
      nav: await isVisibleAboveKeyboard('[aria-label="nav"]', keyboardTop),
      footer: await isVisibleAboveKeyboard('[aria-label="footer"]', keyboardTop),
    }).toEqual({ nav: false, footer: false })
  })
})
