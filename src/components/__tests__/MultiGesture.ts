import type {} from 'vitest/jsdom'
import viewportStore from '../../stores/viewportStore'
import debugLog from '../../util/debugLog'
import MultiGesture from '../MultiGesture'

vi.mock('../../browser', async importOriginal => {
  const actual = await importOriginal<typeof import('../../browser')>()
  return { ...actual, isTouch: true, isSafari: () => true }
})

interface TouchPoint {
  clientX: number
  clientY: number
}

/**
 * A point within the gesture zone of the default jsdom viewport (1024×768).
 * The gesture zone (right-handed) is x < innerWidth - scrollZoneWidth and y > TOOLBAR_HEIGHT.
 */
const gestureZonePoint = { clientX: 100, clientY: 400 }
/** A second point offset from the first, also within the gesture zone. */
const secondFingerPoint = { clientX: 140, clientY: 440 }

/** Dispatches a synthetic touch event on document.body with the given touch points. */
const dispatchTouch = (type: 'touchstart' | 'touchmove', touches: TouchPoint[]): Event => {
  const event = new Event(type, { bubbles: true, cancelable: true })
  // jsdom does not construct TouchEvent.touches, so attach the touch list directly. MultiGesture only
  // reads touches.length and touches[0].clientX/clientY.
  Object.defineProperty(event, 'touches', { value: touches })
  document.body.dispatchEvent(event)
  return event
}

/** Dispatches a synthetic touchend with every finger up. */
const dispatchTouchEnd = (changedTouches: TouchPoint[] = []) => {
  const touchend = new Event('touchend', { bubbles: true })
  // jsdom does not construct TouchEvent.changedTouches or touches, which the touchend listener reads. An empty
  // touches list means every finger is up.
  Object.defineProperty(touchend, 'changedTouches', { value: changedTouches })
  Object.defineProperty(touchend, 'touches', { value: [] })
  document.body.dispatchEvent(touchend)
}

/**
 * MultiGesture registers its touch listeners on document.body in the constructor, so instantiating it is
 * enough to activate them. Returning it from a function avoids the no-new lint rule.
 */
const createMultiGesture = () => new MultiGesture({ minDistance: 10 })

/**
 * Parses a gesture trace from the Debug Log, given as space-separated `ms:x,y` points measured from touchstart, into
 * points.
 */
const parseTrace = (trace: string) =>
  trace.split(' ').map(point => {
    const [x, y] = point.split(':')[1].split(',').map(Number)
    return { x, y }
  })

describe('MultiGesture', () => {
  let multiGesture: MultiGesture

  /** Feeds the points of a gesture trace through the recognizer, starting from the first point, and returns the recognized sequence. */
  const recognize = (trace: string) => {
    const [start, ...points] = parseTrace(trace)
    multiGesture.reset()
    multiGesture.clientStart = start
    multiGesture.currentStart = start
    points.forEach(point => multiGesture.swipe(point, {} as Parameters<MultiGesture['swipe']>[1]))
    const sequence = multiGesture.sequence
    multiGesture.reset()
    return sequence
  }

  beforeAll(() => {
    // Pin the viewport so gestureZonePoint reliably falls within the gesture zone regardless of the
    // environment's default window size.
    viewportStore.update({ innerWidth: 1024, innerHeight: 768, scrollZoneWidth: 192 })
    multiGesture = createMultiGesture()
  })

  beforeEach(() => {
    // touchend resets disableScroll/abandon between scenarios (window 'touchend' → reset()).
    dispatchTouchEnd()
  })

  it('disables scroll for a single-finger touch in the gesture zone', () => {
    dispatchTouch('touchstart', [gestureZonePoint])
    const move = dispatchTouch('touchmove', [gestureZonePoint])
    // A single-finger gesture disables scroll by preventing the touchmove default.
    expect(move.defaultPrevented).toBe(true)
  })

  it('does not recognize a gesture when tracing with two fingers', () => {
    // Regression test for #4233: two-finger tracing must not be interpreted as a gesture.
    dispatchTouch('touchstart', [gestureZonePoint, secondFingerPoint])
    const move = dispatchTouch('touchmove', [gestureZonePoint, secondFingerPoint])
    // With two fingers the gesture is abandoned, so scroll is not disabled and no trace/menu/command is triggered.
    expect(move.defaultPrevented).toBe(false)
  })

  describe('recognizer', () => {
    // https://github.com/cybersemics/em/issues/6508
    it.skip('reads an Outdent whose last ← starts with a downward curl as ←→←', () => {
      expect(
        recognize(
          '0:239,416 73:231,416 88:229,416 91:223,416 105:215,416 122:204,416 138:192,417 155:179,419 171:167,420 188:156,422 205:147,423 221:139,424 238:134,425 255:131,426 272:130,426 288:130,427 322:130,427 355:130,427 372:132,428 388:135,429 405:142,431 422:152,435 438:164,438 455:175,442 472:186,445 489:196,449 505:206,452 522:215,455 538:221,457 555:225,460 572:227,461 588:228,462 605:228,463 622:228,463 639:228,464 689:227,464 706:222,464 722:212,464 739:196,465 756:179,467 773:162,469 789:146,473 805:133,476 822:123,478 839:118,480 856:116,480 939:117,480 956:118,480 972:119,480',
        ),
      ).toBe('lrl')
    })

    it('reads an Archive whose ↓ stroke drifts sideways as ←↓←', () => {
      // The ↓ stroke drifts 40° to the right of vertical, so it reads as ↓ only while the bias favours the stroke in progress.
      expect(
        recognize(
          '0:300,400 0:285,400 0:270,400 0:255,400 0:265,412 0:275,424 0:285,436 0:295,448 0:280,448 0:265,448 0:250,448',
        ),
      ).toBe('ldl')
    })
  })

  describe('Safari edge taps', () => {
    const edgePoint = { clientX: 9, clientY: 30 }
    const onClick = vi.fn()

    beforeEach(() => {
      // MouseEvent requires the jsdom Window as its view. Vitest aliases window to the Node global.
      vi.stubGlobal('window', jsdom.window)
      const button = document.createElement('button')
      button.addEventListener('click', onClick)
      document.body.appendChild(button)
      // jsdom has no layout or hit testing.
      Object.defineProperty(document, 'elementsFromPoint', { configurable: true, value: () => [button] })
      onClick.mockClear()
    })

    afterEach(() => {
      vi.unstubAllGlobals()
      Reflect.deleteProperty(document, 'elementsFromPoint')
      document.body.replaceChildren()
    })

    it('replays an edge tap with slight finger movement', () => {
      const nextPoint = { ...edgePoint, clientX: 12 }
      dispatchTouch('touchstart', [edgePoint])
      dispatchTouch('touchmove', [nextPoint])
      dispatchTouchEnd([nextPoint])

      expect(onClick).toHaveBeenCalledTimes(1)
    })

    it('does not replay an edge swipe that returns to its starting point as a tap', () => {
      dispatchTouch('touchstart', [edgePoint])
      dispatchTouch('touchmove', [{ ...edgePoint, clientX: 89 }])
      dispatchTouch('touchmove', [edgePoint])
      dispatchTouchEnd([edgePoint])

      expect(onClick).not.toHaveBeenCalled()
    })
  })

  describe('debug log', () => {
    beforeEach(() => {
      debugLog.setEnabled(true)
      debugLog.clear()
    })

    afterEach(() => {
      document.body.replaceChildren()
      vi.useRealTimers()
    })

    // A touch that iOS swallows gets no touchmove at all (#4222).
    it('records how many touchmoves a touch received', () => {
      dispatchTouch('touchstart', [gestureZonePoint])
      dispatchTouch('touchmove', [gestureZonePoint])
      dispatchTouch('touchmove', [secondFingerPoint])
      dispatchTouchEnd()
      dispatchTouch('touchstart', [gestureZonePoint])
      dispatchTouchEnd()

      expect(debugLog.read().filter(entry => entry.type === 'touchend')).toMatchObject([{ moves: 2 }, { moves: 0 }])
    })

    it('records the caret and the thought being edited on the frame after a touch begins', () => {
      vi.useFakeTimers({ toFake: ['requestAnimationFrame'] })
      const editable = document.createElement('div')
      editable.setAttribute('data-editable', 'true')
      editable.setAttribute('contenteditable', 'true')
      document.body.appendChild(editable)
      editable.focus()

      dispatchTouch('touchstart', [gestureZonePoint])
      expect(debugLog.read().some(entry => entry.type === 'touchCaret')).toBe(false)

      vi.advanceTimersToNextFrame()
      // jsdom has no layout, so the geometry is all zeros; the entry's presence and shape is what is under test.
      expect(debugLog.read().filter(entry => entry.type === 'touchCaret')).toMatchObject([
        { x: 0, y: 0, editableLeft: 0, editableTop: 0, editableRight: 0, editableBottom: 0 },
      ])
    })

    it('records no caret when no thought is being edited', () => {
      vi.useFakeTimers({ toFake: ['requestAnimationFrame'] })
      dispatchTouch('touchstart', [gestureZonePoint])
      vi.advanceTimersToNextFrame()
      expect(debugLog.read().some(entry => entry.type === 'touchCaret')).toBe(false)
    })
  })
})
