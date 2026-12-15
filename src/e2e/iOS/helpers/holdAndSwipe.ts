import getScreenOffsetY from './getScreenOffsetY.js'
import getTextOffsetCoordinates from './getTextOffsetCoordinates.js'

/**
 * Press an element, hold the finger still, then drag it without lifting.
 *
 * A W3C `pause` between `pointerDown` and `pointerMove` is not a reliable hold on a device: in a measured run the touch
 * started moving within 100ms of a 1000ms pause, so the press never became a long press. XCUITest's
 * `dragFromToForDuration` presses for the whole `duration` before it begins to drag.
 * Uses the global browser object from WDIO.
 */
const holdAndSwipe = async (
  element: WebdriverIO.Element,
  {
    dx = 0,
    dy = 0,
    holdMs,
    offset,
  }: {
    /** Horizontal distance to drag after the hold, in pixels. Negative drags left. */
    dx?: number
    /** Vertical distance to drag after the hold, in pixels. Negative drags up. */
    dy?: number
    /** Milliseconds to hold the finger still before dragging. */
    holdMs: number
    /** Character offset to press. Defaults to the center of the element. */
    offset?: number
  },
) => {
  const rect = await browser.getElementRect(element.elementId)
  const point =
    offset === undefined
      ? { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
      : await getTextOffsetCoordinates(element, offset)
  if (!point) throw new Error('No text at the requested hold position.')
  const x = Math.round(point.x)
  const y = Math.round(point.y + (await getScreenOffsetY()))

  await browser.execute('mobile: dragFromToForDuration', {
    duration: holdMs / 1000,
    fromX: x,
    fromY: y,
    toX: x + dx,
    toY: y + dy,
  })
}

export default holdAndSwipe
