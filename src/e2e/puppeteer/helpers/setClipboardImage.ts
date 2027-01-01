import { page } from '../session'

/** A 1×1 transparent PNG. */
const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

/** Loads a PNG into the browser clipboard with no text/plain or text/html, as Copy Image in a browser does, for a subsequent user paste action. */
const setClipboardImage = async () => {
  await page.evaluate(async png => {
    const blob = await (await fetch(`data:image/png;base64,${png}`)).blob()
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
  }, PNG_BASE64)
}

export default setClipboardImage
