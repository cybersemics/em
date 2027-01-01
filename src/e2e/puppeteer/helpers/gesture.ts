import type { CDPSession, Page } from 'puppeteer'
import Command from '../../../@types/Command'
import Direction from '../../../@types/Direction'
import Gesture from '../../../@types/Gesture'
import { page } from '../session'

interface Point {
  x: number
  y: number
}

/**
 * Helper function to smoothly move touch from one point to another.
 * Creates a series of touchMove events to simulate realistic gesture movement.
 *
 * @param x1 - Starting X coordinate.
 * @param y1 - Starting Y coordinate.
 * @param x2 - Ending X coordinate.
 * @param y2 - Ending Y coordinate.
 * @param stepSize - Distance between successive touch points.
 */
const getMovePoints = (x1: number, y1: number, x2: number, y2: number, stepSize: number): Point[] => {
  // Calculate total distance and number of steps
  const deltaX = x2 - x1
  const deltaY = y2 - y1
  const distance = Math.sqrt(deltaX * deltaX + deltaY * deltaY)

  if (distance === 0) return []

  const numSteps = Math.max(1, Math.ceil(distance / stepSize))
  const xStep = deltaX / numSteps
  const yStep = deltaY / numSteps

  return Array.from({ length: numSteps }, (_, i) => ({
    x: x1 + xStep * (i + 1),
    y: y1 + yStep * (i + 1),
  }))
}

/** Type predicate for Command. */
function isCommand(value: unknown): value is Command {
  return typeof value === 'object' && value !== null && 'id' in value && 'label' in value && 'exec' in value
}

interface GesturePositionOptions {
  /** CSS selector for the element where the gesture should begin. */
  target?: string
  /** Horizontal coordinate where the gesture should begin. */
  xStart?: number
  /** Vertical coordinate where the gesture should begin. */
  yStart?: number
}

interface GestureMoveOptions {
  /** Distance in pixels to move for each direction in the gesture. */
  segmentLength?: number
  /** Distance between successive touch events. Larger steps produce faster flicks with fewer browser round trips. */
  stepSize?: number
}

interface GestureFlickOptions {
  /** Distance in pixels to move for each direction in the gesture. */
  segmentLength?: number
  /** Distance between successive touch events. */
  stepSize?: number
  /** Milliseconds from the start of the flick to the release. */
  duration: number
}

interface ActiveGesture {
  /** Move the active touch through a gesture path. */
  move: (gestureOrCommand: Gesture | Command, options?: GestureMoveOptions) => Promise<void>
  /** Move the active touch through a gesture path over the given duration and lift it at the end of the path without pausing. */
  flick: (gestureOrCommand: Gesture | Command, options: GestureFlickOptions) => Promise<void>
  /** End the active touch. */
  end: () => Promise<void>
}

/** One DevTools session per page carries every touch started by startGesture. Chromium tracks active touch points per session, so fingers that share a session form one multi-touch sequence. */
const touchSessions = new WeakMap<Page, Promise<CDPSession>>()

/** Identifies each touch point within its session, as Puppeteer's touchscreen does. */
let nextTouchId = 0

/** Resolve a gesture or command to its sequence of directions. */
const getDirections = (gestureOrCommand: Gesture | Command): Direction[] => {
  if (isCommand(gestureOrCommand) && !gestureOrCommand.gesture) {
    throw new Error(
      `Command "${gestureOrCommand.id}" does not have a gesture defined so cannot be activated with swipe.`,
    )
  }

  const gestureObject = isCommand(gestureOrCommand)
    ? gestureOrCommand.gesture instanceof Array
      ? gestureOrCommand.gesture[0]
      : // gesture must be defined because of runtime validation above
        gestureOrCommand.gesture!
    : gestureOrCommand

  return typeof gestureObject === 'string' ? (gestureObject.split('') as Direction[]) : gestureObject
}

/**
 * Start a touch and return controls for moving it through one or more gestures before ending it.
 * This allows other real input, such as scrolling or another finger, to occur between phases of the same touch.
 * Each call starts a separate touch point, so two active gestures move two fingers independently.
 */
export const startGesture = async ({ target, xStart, yStart }: GesturePositionOptions = {}): Promise<ActiveGesture> => {
  // Starting position more reliably in gesture zone
  // For iPhone 15 Pro (393px wide), gesture zone is approximately x < 295px
  // Use center-left area to ensure we're in the gesture zone
  let x = xStart ?? 150
  let y = yStart ?? 350

  if (target) {
    const rect = await page.$eval(target, element => {
      const { height, left, top, width } = element.getBoundingClientRect()
      return { height, left, top, width }
    })
    x = rect.left + rect.width / 2
    y = rect.top + rect.height / 2
  }

  if (!touchSessions.has(page)) touchSessions.set(page, page.createCDPSession())
  const client = await touchSessions.get(page)!
  const id = nextTouchId++
  // Every event carries an explicit timestamp so a flick can be dated before the current time without going backwards.
  let lastTimestamp = Date.now()

  /** Dispatches a touch event for this finger at the given epoch milliseconds. */
  const dispatch = (type: 'touchStart' | 'touchMove' | 'touchEnd', timestamp: number) => {
    lastTimestamp = timestamp
    return client.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: [{ x: Math.round(x), y: Math.round(y), radiusX: 0.5, radiusY: 0.5, force: 0.5, id }],
      timestamp: timestamp / 1000,
    })
  }

  /** Lists the points along a gesture path from the current position, and advances the current position to its end. */
  const advance = (gestureOrCommand: Gesture | Command, segmentLength: number, stepSize: number): Point[] =>
    getDirections(gestureOrCommand).flatMap(direction => {
      const previous = { x, y }
      switch (direction) {
        case 'r':
          x += segmentLength
          break
        case 'l':
          x -= segmentLength
          break
        case 'd':
          y += segmentLength
          break
        case 'u':
          y -= segmentLength
          break
      }
      return getMovePoints(previous.x, previous.y, x, y, stepSize)
    })

  await dispatch('touchStart', lastTimestamp)

  return {
    move: async (gestureOrCommand, { segmentLength = 80, stepSize = 10 }: GestureMoveOptions = {}) => {
      for (const point of advance(gestureOrCommand, segmentLength, stepSize)) {
        x = point.x
        y = point.y
        await dispatch('touchMove', Date.now())
      }
    },
    flick: async (gestureOrCommand, { segmentLength = 80, stepSize = 40, duration }) => {
      const points = advance(gestureOrCommand, segmentLength, stepSize)
      // Date the flick to end now, as swipeWithDuration does, so CDP round trips cannot insert a pause before the release.
      const end = Date.now()
      const start = Math.max(end - duration, lastTimestamp)
      for (const [index, point] of points.entries()) {
        x = point.x
        y = point.y
        await dispatch('touchMove', start + ((end - start) * (index + 1)) / points.length)
      }
      await dispatch('touchEnd', end)
    },
    end: () => dispatch('touchEnd', Date.now()).then(() => undefined),
  }
}

/**
 * Swipes over the given milliseconds and returns the scroll position just before the finger lifts.
 * Puppeteer's touch.move timestamps each step on arrival, so a slow CDP round trip can turn a flick into a pause.
 */
export const swipeWithDuration = async ({ from, to, duration }: { from: Point; to: Point; duration: number }) => {
  const points = getMovePoints(from.x, from.y, to.x, to.y, 20)
  const client = await page.createCDPSession()
  // CDP expects epoch seconds. End at the current time so no input is dated in the future.
  const start = Date.now() - duration
  try {
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from], timestamp: start / 1000 })
    for (const [index, point] of points.entries()) {
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [point],
        timestamp: (start + (duration * (index + 1)) / points.length) / 1000,
      })
    }
    const scrollAtRelease = await page.evaluate(() => window.scrollY)
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
      timestamp: (start + duration) / 1000,
    })
    return scrollAtRelease
  } finally {
    await client.detach()
  }
}

/**
 * Swipe gesture helper for testing.
 * Creates a series of touch events to simulate realistic gesture movement.
 * Uses fixed step sizes for simplicity and reliability.
 */
const gesture = async (
  /** String of directions (e.g., "rd" for right-down) or a Command object with a gesture property. */
  gestureOrCommand: Gesture | Command,
  {
    hold,
    ...position
  }: GesturePositionOptions & {
    /** If true, the gesture will be held and not completed with touchEnd. */
    hold?: boolean
  } = {},
) => {
  const activeGesture = await startGesture(position)
  await activeGesture.move(gestureOrCommand)
  if (!hold) await activeGesture.end()
}

export default gesture
