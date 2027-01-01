import getPixels from './getPixels'
import waitForBackgroundImage from './waitForBackgroundImage'
import waitUntil from './waitUntil'

/** Samples the empty left margin beside and just below the alert text after its fade-in. */
const getAlertGlow = async () => {
  await waitForBackgroundImage('[data-testid="alert"]', 'tip-glow-alpha.webp')
  await waitUntil(() => {
    const wrapper = document.querySelector('[data-testid="alert"] [data-notification-opacity-wrapper]')
    return !!wrapper && getComputedStyle(wrapper).opacity === '1'
  })
  // Keep the viewport fixed. Resizing it for a clipped screenshot changes the full-screen glow.
  const pixels = await getPixels(
    { x: 2, y: 8, width: 10, height: 68 },
    { preserveFilters: true, captureBeyondViewport: false },
  )
  return pixels.flat()
}

export default getAlertGlow
