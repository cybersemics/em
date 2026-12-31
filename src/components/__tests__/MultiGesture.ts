import type {} from 'vitest/jsdom'
import viewportStore from '../../stores/viewportStore'
import recognizeGestureTrace from '../../test-helpers/recognizeGestureTrace'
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

describe('MultiGesture', () => {
  let multiGesture: MultiGesture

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
    it('reads an Outdent whose last ← starts with a downward curl as ←→←', () => {
      expect(
        recognizeGestureTrace(
          multiGesture,
          '0:239,416 73:231,416 88:229,416 91:223,416 105:215,416 122:204,416 138:192,417 155:179,419 171:167,420 188:156,422 205:147,423 221:139,424 238:134,425 255:131,426 272:130,426 288:130,427 322:130,427 355:130,427 372:132,428 388:135,429 405:142,431 422:152,435 438:164,438 455:175,442 472:186,445 489:196,449 505:206,452 522:215,455 538:221,457 555:225,460 572:227,461 588:228,462 605:228,463 622:228,463 639:228,464 689:227,464 706:222,464 722:212,464 739:196,465 756:179,467 773:162,469 789:146,473 805:133,476 822:123,478 839:118,480 856:116,480 939:117,480 956:118,480 972:119,480',
        ),
      ).toBe('lrl')
    })

    // https://github.com/cybersemics/em/issues/6616
    it('reads an Archive whose last ← slants downward as ←↓←', () => {
      expect(
        recognizeGestureTrace(
          multiGesture,
          '0:249,453 72:241,456 88:239,456 92:237,456 104:233,457 121:228,458 138:224,459 155:221,461 172:220,463 189:219,465 206:219,470 222:219,476 239:219,483 259:219,491 271:219,498 288:219,505 305:218,511 322:217,516 338:214,521 354:211,524 371:207,527 388:203,529 405:199,531 421:195,533 438:192,534 455:190,536',
        ),
      ).toBe('ldl')
    })

    // https://github.com/cybersemics/em/pull/6628
    it('reads an Archive whose last ← turns sharply but stays near the diagonal as ←↓←', () => {
      expect(
        recognizeGestureTrace(
          multiGesture,
          '0:254,430 109:244,425 130:238,425 141:228,425 158:217,425 174:206,425 191:197,426 208:188,428 224:181,432 241:174,437 258:169,442 275:166,448 291:163,454 308:162,462 324:161,470 341:161,478 358:161,487 374:161,495 391:161,504 408:161,512 425:160,520 441:159,528 458:158,536 475:156,542 491:153,548 508:149,553 525:144,558 541:139,563 558:134,568 575:129,572 591:125,576 608:120,580 625:117,584 641:114,586 658:112,588 674:110,588 691:110,589 708:109,589 758:109,589',
        ),
      ).toBe('ldl')
    })

    // https://github.com/cybersemics/em/pull/6628
    it('reads an Archive whose slanted ↓ turns just sharply enough into a last ← near the diagonal as ←↓←', () => {
      // The ↓ stroke is drawn 64° below horizontal and the last ← 42° below horizontal, a turn of 22°.
      expect(
        recognizeGestureTrace(
          multiGesture,
          '0:300,300 0:285,300 0:270,300 0:255,300 0:248,314 0:241,328 0:234,342 0:227,356 0:216,366 0:205,376 0:194,386 0:183,396',
        ),
      ).toBe('ldl')
    })

    it('reads an Outdent whose → briefly dips past the diagonal as ←→←', () => {
      // The → stroke dips 53° below horizontal for 15px before it levels out, which is too short to be a turn.
      expect(
        recognizeGestureTrace(
          multiGesture,
          '0:300,400 0:285,400 0:270,400 0:255,400 0:270,400 0:285,400 0:294,412 0:309,412 0:324,412 0:309,412 0:294,412 0:279,412',
        ),
      ).toBe('lrl')
    })

    it('reads an Outdent whose → bends sharply to just past the diagonal as ←→←', () => {
      // The → stroke starts level and then bends to 47° below horizontal for 62px.
      expect(
        recognizeGestureTrace(
          multiGesture,
          '0:300,400 0:285,400 0:270,400 0:255,400 0:270,400 0:285,400 0:299,415 0:313,430 0:327,445 0:312,445 0:297,445 0:282,445',
        ),
      ).toBe('lrl')
    })

    // https://github.com/cybersemics/em/issues/1983
    it('reads a ↓ that wavers around the diagonal as a single ↓', () => {
      // After the ↓ begins, its segments alternate between 37° and 53° below horizontal.
      expect(
        recognizeGestureTrace(
          multiGesture,
          '0:200,400 0:215,400 0:230,400 0:230,412 0:218,421 0:209,433 0:197,442 0:188,454 0:176,463 0:167,475',
        ),
      ).toBe('rd')
    })

    // https://github.com/cybersemics/em/issues/1983
    it('reads a ↓ that drifts just past the diagonal without a sharp turn as a single ↓', () => {
      // The ↓ begins 53° below horizontal and settles at 43°, a turn of only 10°.
      expect(
        recognizeGestureTrace(multiGesture, '0:200,400 0:215,400 0:230,400 0:221,412 0:206,426 0:191,440 0:176,454'),
      ).toBe('rd')
    })

    it('reads an Archive whose ↓ stroke drifts sideways as ←↓←', () => {
      // The ↓ stroke drifts 40° to the right of vertical. A zigzag already favoured the stroke in progress, and this keeps a
      // change to the bias from splitting the drift into an extra →.
      expect(
        recognizeGestureTrace(
          multiGesture,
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
