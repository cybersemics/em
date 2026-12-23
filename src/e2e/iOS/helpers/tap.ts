import getScreenOffsetY from './getScreenOffsetY.js'
import getTextOffsetCoordinates from './getTextOffsetCoordinates.js'

interface Options {
  // Where in the horizontal line (inside) of the target node should be tapped. Defaults to center, which
  // matches how a person taps: told to tap a button, they aim for the middle, not the exact edge. Adjacent
  // toolbar buttons are inline-block with no margin, so their padding boxes touch and an edge tap is half a
  // pixel of rounding away from landing on the neighboring command.
  horizontalTapLine?: 'left' | 'center' | 'right'
  // Pointer type to use for the tap action. Defaults to 'mouse'.
  pointerType?: 'mouse' | 'touch'
  // Specify specific node on editable to tap. Overrides horizontalTapLine
  offset?: number
  // Number of pixels of x offset to add to the tap coordinates
  x?: number
  // Number of pixels of y offset to add to the tap coordinates, on top of the page-to-screen conversion applied
  // automatically. Use it to aim somewhere other than the element, e.g. the empty space below it.
  y?: number
  // Milliseconds to delay the release of the tap.
  releaseDelayMs?: number
  // Number of taps, e.g. 2 for a double tap.
  count?: number
}

/**
 * Reads an element's rect once it has stopped moving. When a tap opens the keyboard, Safari scrolls the page to keep
 * the caret in view, and the scroll is still running when the next action starts. A rect read during that scroll
 * aims the tap at where the element was, which by the time the touch arrives can be another thought (#6550). The
 * rect is at rest once two consecutive reads agree.
 */
const getRestingRect = async (elementId: string): ReturnType<typeof browser.getElementRect> => {
  const rects: Awaited<ReturnType<typeof browser.getElementRect>>[] = [await browser.getElementRect(elementId)]
  await browser.waitUntil(
    async () => {
      const previous = rects[rects.length - 1]
      const rect = await browser.getElementRect(elementId)
      rects.push(rect)
      return (
        rect.x === previous.x &&
        rect.y === previous.y &&
        rect.width === previous.width &&
        rect.height === previous.height
      )
    },
    { timeout: 5000, interval: 50, timeoutMsg: 'The element to tap did not stop moving within 5s.' },
  )
  return rects[rects.length - 1]
}

/**
 * Tap a node with an optional text offset or x,y offset.
 * Uses the global browser object from WDIO.
 */
const tap = async (
  nodeHandle: WebdriverIO.Element,
  {
    horizontalTapLine = 'center',
    offset,
    x = 0,
    y = 0,
    pointerType = 'mouse',
    releaseDelayMs = 100,
    count = 1,
  }: Options = {},
) => {
  // Ensure element exists and has an elementId
  const exists = await nodeHandle.isExisting()
  if (!exists) {
    throw new Error('Element does not exist in the DOM.')
  }

  // Get elementId - it's a property, not a promise
  const elementId = nodeHandle.elementId
  if (!elementId) {
    throw new Error(
      'Element does not have an elementId. Make sure the element was obtained from a browser query (e.g., browser.$() or getEditable()).',
    )
  }

  const boundingBox = await getRestingRect(elementId)
  if (!boundingBox) throw new Error('Bounding box of editable not found.')

  const coordinate = !offset
    ? {
        x:
          boundingBox.x +
          (horizontalTapLine === 'left'
            ? 1
            : horizontalTapLine === 'right'
              ? boundingBox.width - 1
              : boundingBox.width / 2),
        y: boundingBox.y + boundingBox.height / 2,
      }
    : await getTextOffsetCoordinates(nodeHandle, offset)

  if (!coordinate) throw new Error('Coordinate not found.')

  console.info(
    `Coordinates: x ${coordinate.x} y ${coordinate.y} x-offset ${x} y-offset ${y} bb-x ${boundingBox.x} bby ${boundingBox.y}`,
  )

  const finalCoords = {
    x: coordinate.x + x,
    // element rects are viewport-relative while touches are delivered in screen coordinates
    y: coordinate.y + y + (await getScreenOffsetY()),
  }

  console.info(`Tapping at coordinates {x: ${finalCoords.x}, y: ${finalCoords.y}}`)

  // Use performActions directly to avoid the automatic releaseActions call
  // Safari/XCUITest doesn't support the DELETE /actions endpoint (releaseActions)
  // which WebDriverIO's action().perform() calls automatically after performing
  // Note: pointerType defaults to 'mouse' in WebDriverIO's action API
  await browser.performActions([
    {
      type: 'pointer',
      id: 'pointer1',
      parameters: { pointerType },
      actions: [
        {
          type: 'pointerMove',
          duration: 0,
          x: Math.round(finalCoords.x),
          y: Math.round(finalCoords.y),
          origin: 'viewport',
        },
        ...Array.from({ length: count }, (_, i) => [
          // without a pause between them, the taps overlap
          ...(i > 0 ? [{ type: 'pause', duration: 100 }] : []),
          { type: 'pointerDown', button: 0 },
          { type: 'pause', duration: releaseDelayMs },
          { type: 'pointerUp', button: 0 },
        ]).flat(),
      ],
    },
  ])
}

export default tap
