import { page } from '../session'
import waitForBrowserSettled from './waitForBrowserSettled'

/** Waits until the element's CSS background image has been decoded and painted. An element that carries a background image is in the DOM before its image is available to the renderer, so waiting for the selector alone leaves a screenshot taken immediately afterwards nondeterministic: the frame may be captured without the image. Decoding the same URL resolves once the bitmap is ready, and settling the browser lets the frame that includes it be painted. */
const waitForBackgroundImage = async (selector: string, descendantImage?: string) => {
  await page.waitForFunction(
    async (selector: string, descendantImage?: string) => {
      const root = document.querySelector(selector)
      if (!root) return false

      // Find a decorative layer by its image within a named surface, independent of generated CSS classes.
      const element = descendantImage
        ? Array.from(root.querySelectorAll('*')).find(child =>
            getComputedStyle(child).backgroundImage.includes(descendantImage),
          )
        : root
      if (!element) return false

      const url = getComputedStyle(element).backgroundImage.match(/url\("?(.+?)"?\)/)?.[1]
      if (!url) return false

      const image = new Image()
      image.src = url
      await image.decode()
      return true
    },
    {},
    selector,
    descendantImage,
  )

  await waitForBrowserSettled()
}

export default waitForBackgroundImage
