/**
 * IOS Safari footer tests.
 * Uses WDIO test runner with Mocha framework.
 */
import $ from '../helpers/$'
import gesture from '../helpers/gesture'
import getElementRectByScreen from '../helpers/getElementRectByScreen'
import getNativeElementRect from '../helpers/getNativeElementRect'
import hideKeyboardByTappingDone from '../helpers/hideKeyboardByTappingDone'
import newThought from '../helpers/newThought'
import waitUntil from '../helpers/waitUntil'

/** Returns the computed visibility of the element. */
const getVisibility = (selector: string) =>
  browser.execute((selector: string) => getComputedStyle(document.querySelector(selector)!).visibility, selector)

/** Returns true if any part of the element is drawn above the top of the virtual keyboard. */
const isVisibleAboveKeyboard = async (selector: string, keyboardTop: number) => {
  const visibility = await getVisibility(selector)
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

    // Once the keyboard closes, the nav bar and footer are shown again.
    await hideKeyboardByTappingDone()
    await waitUntil(async () => (await getVisibility('[aria-label="nav"]')) === 'visible')
    expect({
      nav: await getVisibility('[aria-label="nav"]'),
      footer: await getVisibility('[aria-label="footer"]'),
    }).toEqual({ nav: 'visible', footer: 'visible' })
  })
})
