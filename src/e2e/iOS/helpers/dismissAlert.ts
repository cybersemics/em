import getElementRectByScreen from './getElementRectByScreen.js'
import waitForElement from './waitForElement.js'

/** Dismiss the visible alert with a touch swipe, then wait until its content is gone. Throws if the alert cannot be dismissed by the user. */
const dismissAlert = async () => {
  const alertContent = await waitForElement('[data-testid="alert-content"]')
  const rect = await getElementRectByScreen(alertContent)
  const viewportWidth = await browser.execute(() => window.innerWidth)
  // Swipe from the text toward the farther screen edge, without depending on the app's dismissal threshold.
  const swipeRight = rect.x + rect.width / 2 <= viewportWidth / 2
  const fromX = Math.round(swipeRight ? rect.x + 1 : rect.x + rect.width - 1)
  const toX = Math.round(swipeRight ? viewportWidth - 8 : 8)
  const y = Math.round(rect.y + rect.height / 2)

  // Use real device input and let XCUITest deliver the release, without the unsupported releaseActions endpoint.
  await browser.performActions([
    {
      type: 'pointer',
      id: 'finger1',
      parameters: { pointerType: 'touch' },
      actions: [
        { type: 'pointerMove', duration: 0, x: fromX, y, origin: 'viewport' },
        { type: 'pointerDown', button: 0 },
        { type: 'pointerMove', duration: 400, x: toX, y, origin: 'viewport' },
        { type: 'pointerUp', button: 0 },
      ],
    },
  ])

  await browser.waitUntil(() => browser.execute(() => !document.querySelector('[data-testid="alert-content"]')), {
    timeout: 5000,
    timeoutMsg: 'The alert is still showing after a dismissal swipe.',
  })
}

export default dismissAlert
