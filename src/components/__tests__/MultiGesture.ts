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

    // https://github.com/cybersemics/em/issues/6590. The last trace was recorded on review of the fix.
    it.each([
      '0:156,297 106:153,297 111:153,294 126:159,290 142:164,288 159:169,287 175:173,287 192:176,287 209:179,293 225:181,301 242:182,312 259:182,326 276:182,343 292:182,359 309:182,372 326:182,381 342:182,387 359:182,389 376:183,389 410:183,389 426:183,389 443:184,388 460:184,388 476:185,387 493:185,386 510:186,385',
      '0:137,292 72:141,284 88:143,283 92:149,278 104:159,271 120:169,264 137:178,259 154:186,259 170:193,259 187:200,260 204:207,265 220:212,270 237:217,277 254:220,284 271:221,294 288:221,305 304:221,316 321:221,326 337:220,334 354:218,341 370:215,349 387:212,356 404:209,362 420:206,366 437:205,367 454:205,367 521:205,367 537:205,367 554:205,366 570:205,366 587:205,366 604:205,365',
      '0:161,320 109:166,311 124:176,307 140:188,303 157:201,299 174:212,297 190:222,296 207:230,296 224:238,297 241:244,307 257:248,322 274:252,338 291:255,353 307:258,366 324:264,375 341:273,383 358:279,387',
    ])('reads a New Thought whose → starts with an upward curl as →↓ (%#)', trace => {
      expect(recognizeGestureTrace(multiGesture, trace)).toBe('rd')
    })

    it('reads a Generate Emoji whose short ↑ leans toward the → as ↑→↓', () => {
      // A 27px ↑ that leans 20° toward the →, longer than any curl recorded but one.
      expect(
        recognizeGestureTrace(
          multiGesture,
          '0:150,400 0:151,397 0:152,394 0:153,392 0:154,389 0:155,386 0:156,383 0:157,380 0:158,377 0:159,375 0:169,375 0:179,375 0:189,375 0:199,375 0:199,385 0:199,395 0:199,405 0:199,415',
        ),
      ).toBe('urd')
    })

    it('reads a Generate Emoji whose ↑ rises 30px toward the → as ↑→↓', () => {
      // The first trace in #6590 was meant as New Thought, but it rises too far before levelling off to tell from a
      // deliberate ↑, so it keeps its ↑.
      expect(
        recognizeGestureTrace(
          multiGesture,
          '0:145,319 62:141,310 78:144,305 94:145,303 94:150,298 119:157,291 129:164,285 144:171,282 160:177,281 177:183,281 194:188,285 210:192,291 227:195,299 244:198,309 260:200,321 277:202,336 294:203,354 310:203,373 327:203,392 344:203,409 360:203,424 377:203,435 394:203,444 410:203,448 427:203,451 444:203,451 460:203,452 494:204,452 511:204,452 527:205,452',
        ),
      ).toBe('urd')
    })

    it('reads an Archive whose short first ← drifts toward the ↓ as ←↓←', () => {
      // Only a leading ↑ is read as a curl. A short ← that leans toward the turn into ↓ is drawn on purpose.
      expect(
        recognizeGestureTrace(
          multiGesture,
          '0:300,400 0:294,402 0:288,405 0:283,415 0:283,425 0:283,435 0:273,435 0:263,435 0:253,435',
        ),
      ).toBe('ldl')
    })

    it('reads an Archive whose short first ← reaches the recognizer as one diagonal move as ←↓←', () => {
      // Chrome withholds the moves within its touch slop, so a 12px ← that turns ↓ arrives as a single move that leans
      // toward the ↓.
      expect(
        recognizeGestureTrace(
          multiGesture,
          '0:150,350 0:138,360 0:138,370 0:138,380 0:138,390 0:138,400 0:128,400 0:118,400 0:108,400 0:98,400',
        ),
      ).toBe('ldl')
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
