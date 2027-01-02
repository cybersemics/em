import { ElementHandle } from 'puppeteer'
import { page } from '../session'
import waitForSelector from './waitForSelector'

/**
 * How long the finger rests on the alert before it lifts. Puppeteer delivers the whole swipe within a few milliseconds,
 * which Chrome reads as a flick, and Chrome then spends the next tap on stopping the flick: the tap's touch events
 * arrive, but no click follows them, so a tap on anything that listens for click, such as the menu, does nothing. A rest
 * of 50ms still loses the click, and a rest of 100ms keeps it.
 */
const REST_BEFORE_LIFT = 100

/**
 * Dismisses the alert the way a person does, then waits until it is gone. Swipes it away with a finger when the page
 * emulates a touch device, and clicks its Clear or Close link otherwise.
 *
 * Alerts never dismiss themselves under Puppeteer, so a test whose next click lands where the alert sits has to dismiss
 * it first. Throws when the user cannot dismiss the alert, as with a drag hint or the multiselect count, which the app
 * clears itself.
 */
const dismissAlert = async () => {
  const alertContent = await waitForSelector('[data-testid="alert-content"]')

  if (page.viewport()?.hasTouch) {
    const boundingBox = await alertContent?.boundingBox()
    const viewportWidth = page.viewport()?.width
    if (!boundingBox || !viewportWidth) throw new Error('Bounding box of the alert not found.')
    // The swipe runs from the alert's text to the far edge of the screen, the longest swipe there is room for, so
    // that the helper does not depend on the distance at which the app dismisses the alert.
    const swipeRight = boundingBox.x + boundingBox.width / 2 <= viewportWidth / 2
    // Just inside the edge of the text that is further from where the swipe ends.
    const xStart = swipeRight ? boundingBox.x + 1 : boundingBox.x + boundingBox.width - 1
    // Just short of the edge of the screen.
    const xEnd = swipeRight ? viewportWidth - 8 : 8
    const y = boundingBox.y + boundingBox.height / 2
    await page.touchscreen.touchStart(xStart, y)
    await page.touchscreen.touchMove((xStart + xEnd) / 2, y)
    await page.touchscreen.touchMove(xEnd, y)
    await new Promise(resolve => setTimeout(resolve, REST_BEFORE_LIFT))
    await page.touchscreen.touchEnd()
  } else {
    // The link reads Clear beside the toolbar and Close on a narrow window. A Cancel link is not a way to dismiss the
    // alert, since it also cancels the import or multiselect that the alert reports.
    const link = await page.evaluateHandle(
      () =>
        Array.from(document.querySelectorAll('[data-testid="alert"] [role="button"]')).find(
          button => button.textContent === 'Clear' || button.textContent === 'Close',
        ) ?? null,
    )
    const linkElement = link.asElement()
    if (!linkElement) throw new Error('The alert has no Clear or Close link, so it cannot be dismissed.')
    await (linkElement as ElementHandle<Element>).click()
  }

  await page
    .waitForFunction(() => !document.querySelector('[data-testid="alert-content"]'), { timeout: 5000 })
    .catch(async () => {
      const text = await page.$eval('[data-testid="alert-content"]', alertContent => alertContent.textContent)
      throw new Error(`The alert "${text}" is still showing, so it is not one the user can dismiss.`)
    })
}

export default dismissAlert
