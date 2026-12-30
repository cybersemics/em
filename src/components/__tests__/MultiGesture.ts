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

/** A point within the scroll zone, which is the rightmost 192px of the viewport. */
const scrollZonePoint = { clientX: 950, clientY: 400 }

/** Dispatches a synthetic touch event with the given touch points, on document.body by default. */
const dispatchTouch = (
  type: 'touchstart' | 'touchmove',
  touches: TouchPoint[],
  target: Element = document.body,
): Event => {
  const event = new Event(type, { bubbles: true, cancelable: true })
  // jsdom does not construct TouchEvent.touches, so attach the touch list directly. MultiGesture only
  // reads touches.length and touches[0].clientX/clientY.
  Object.defineProperty(event, 'touches', { value: touches })
  target.dispatchEvent(event)
  return event
}

/** Dispatches a synthetic touchend with every finger up. */
const dispatchTouchEnd = (
  changedTouches: TouchPoint[] = [gestureZonePoint],
  target: Element = document.body,
): Event => {
  const touchend = new Event('touchend', { bubbles: true, cancelable: true })
  // jsdom does not construct TouchEvent.changedTouches or touches, which the touchend listener reads. An empty
  // touches list means every finger is up.
  Object.defineProperty(touchend, 'changedTouches', { value: changedTouches })
  Object.defineProperty(touchend, 'touches', { value: [] })
  target.dispatchEvent(touchend)
  return touchend
}

/** Whether a gesture is abandoned, as it is over the sidebar, a modal or the Redo chooser. */
const shouldCancelGesture = vi.fn(() => false)

/**
 * MultiGesture registers its touch listeners on document.body in the constructor, so instantiating it is
 * enough to activate them. Returning it from a function avoids the no-new lint rule.
 */
const createMultiGesture = () => new MultiGesture({ minDistance: 10, shouldCancelGesture })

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

  // https://github.com/cybersemics/em/issues/6657
  describe('taps', () => {
    const onClick = vi.fn()

    /** Adds an element that touches can land on, which cannot be selected unless selectable is set. */
    const addElement = ({ selectable }: { selectable?: boolean } = {}) => {
      const element = document.createElement('div')
      element.style.setProperty('-webkit-user-select', selectable ? 'text' : 'none')
      element.addEventListener('click', onClick)
      document.body.appendChild(element)
      return element
    }

    beforeEach(() => {
      // the replayed tap waits for a timeout
      vi.useFakeTimers({ toFake: ['setTimeout'] })
      // MouseEvent requires the jsdom Window as its view. Vitest aliases window to the Node global.
      vi.stubGlobal('window', jsdom.window)
      // jsdom has no layout or hit testing.
      Object.defineProperty(document, 'elementsFromPoint', { configurable: true, value: () => [] })
      onClick.mockClear()
    })

    afterEach(() => {
      vi.useRealTimers()
      vi.unstubAllGlobals()
      Reflect.deleteProperty(document, 'elementsFromPoint')
      document.body.replaceChildren()
    })

    it.each([
      ['gesture zone', gestureZonePoint],
      ['scroll zone', scrollZonePoint],
    ])('replaces the click of a tap in the %s, so that iOS does not count a double tap', (_zone, point) => {
      const element = addElement()
      const touchstart = dispatchTouch('touchstart', [point], element)
      const touchend = dispatchTouchEnd([point], element)
      vi.runAllTimers()

      // left alone so that the touch can scroll
      expect(touchstart.defaultPrevented).toBe(false)
      expect(touchend.defaultPrevented).toBe(true)
      expect(onClick).toHaveBeenCalledTimes(1)
    })

    it('takes the focus from the thought being edited, as a tap does, unless a mousedown handler prevents it', () => {
      const element = addElement()
      const input = document.createElement('input')
      document.body.appendChild(input)

      input.focus()
      dispatchTouch('touchstart', [gestureZonePoint], element)
      dispatchTouchEnd([gestureZonePoint], element)
      vi.runAllTimers()
      expect(document.activeElement).toBe(document.body)

      input.focus()
      element.addEventListener('mousedown', e => e.preventDefault())
      dispatchTouch('touchstart', [gestureZonePoint], element)
      dispatchTouchEnd([gestureZonePoint], element)
      vi.runAllTimers()
      expect(document.activeElement).toBe(input)
    })

    it('leaves a tap alone beside or over an editable, which Safari would focus', () => {
      const element = addElement()
      const editable = document.createElement('div')
      editable.setAttribute('contenteditable', 'true')
      // the editable starts 3px to the right of the tap
      Object.defineProperty(document, 'elementsFromPoint', {
        configurable: true,
        value: (x: number) => (x > gestureZonePoint.clientX + 3 ? [element, editable] : [element]),
      })
      dispatchTouch('touchstart', [gestureZonePoint], element)
      const touchend = dispatchTouchEnd([gestureZonePoint], element)
      vi.runAllTimers()

      expect(touchend.defaultPrevented).toBe(false)
      expect(onClick).not.toHaveBeenCalled()
    })

    it('replaces the click of a tap beside a thought that is close to the text of the thought below', () => {
      const element = addElement()
      element.setAttribute('aria-label', 'thought-container')
      const rowBelow = document.createElement('div')
      rowBelow.setAttribute('aria-label', 'thought-container')
      const editable = document.createElement('div')
      editable.setAttribute('contenteditable', 'true')
      rowBelow.appendChild(editable)
      // the thought below starts 3px below the tap
      Object.defineProperty(document, 'elementsFromPoint', {
        configurable: true,
        value: (_x: number, y: number) => (y > gestureZonePoint.clientY + 3 ? [editable, rowBelow] : [element]),
      })
      dispatchTouch('touchstart', [gestureZonePoint], element)
      const touchend = dispatchTouchEnd([gestureZonePoint], element)
      vi.runAllTimers()

      expect(touchend.defaultPrevented).toBe(true)
      expect(onClick).toHaveBeenCalledTimes(1)
    })

    it('leaves a tap alone where text can be selected, so that a double tap selects a word', () => {
      const element = addElement({ selectable: true })
      dispatchTouch('touchstart', [gestureZonePoint], element)
      const touchend = dispatchTouchEnd([gestureZonePoint], element)
      vi.runAllTimers()

      expect(touchend.defaultPrevented).toBe(false)
      expect(onClick).not.toHaveBeenCalled()
    })

    it('does not click at the end of a gesture', () => {
      const element = addElement()
      dispatchTouch('touchstart', [gestureZonePoint], element)
      dispatchTouch('touchmove', [secondFingerPoint], element)
      const touchend = dispatchTouchEnd([secondFingerPoint], element)
      vi.runAllTimers()

      expect(touchend.defaultPrevented).toBe(false)
      expect(onClick).not.toHaveBeenCalled()
    })

    it('does not click when the tap only stops the page from scrolling', () => {
      const element = addElement()
      window.dispatchEvent(new Event('scroll'))
      dispatchTouch('touchstart', [scrollZonePoint], element)
      const touchend = dispatchTouchEnd([scrollZonePoint], element)
      vi.runAllTimers()

      expect(touchend.defaultPrevented).toBe(true)
      expect(onClick).not.toHaveBeenCalled()
    })
  })

  // https://github.com/cybersemics/em/issues/6691
  describe('taps on the sidebar and the Redo chooser', () => {
    /** The elements that were clicked. */
    const clicked: EventTarget[] = []

    /** Adds a surface of the given kind, over which no gesture can be drawn, with a control and a scrollable list in it. */
    const addSurface = (attribute: string) => {
      const surface = document.createElement('div')
      surface.setAttribute(attribute, '')
      surface.style.setProperty('-webkit-user-select', 'none')
      surface.addEventListener('click', e => clicked.push(e.target!))
      const list = document.createElement('div')
      list.style.setProperty('-webkit-user-select', 'none')
      const control = document.createElement('a')
      control.style.setProperty('-webkit-user-select', 'none')
      list.appendChild(control)
      surface.appendChild(list)
      document.body.appendChild(surface)
      return { surface, list, control }
    }

    beforeEach(() => {
      shouldCancelGesture.mockReturnValue(true)
      // An earlier test may have scrolled the page a moment ago, so make the last scroll one that no touch here can stop.
      document.body.appendChild(document.createElement('div')).dispatchEvent(new Event('scroll'))
      // the replayed tap waits for a timeout
      vi.useFakeTimers({ toFake: ['setTimeout'] })
      // MouseEvent requires the jsdom Window as its view. Vitest aliases window to the Node global.
      vi.stubGlobal('window', jsdom.window)
      // jsdom has no layout or hit testing.
      Object.defineProperty(document, 'elementsFromPoint', { configurable: true, value: () => [] })
      clicked.length = 0
    })

    afterEach(() => {
      shouldCancelGesture.mockReturnValue(false)
      vi.useRealTimers()
      vi.unstubAllGlobals()
      Reflect.deleteProperty(document, 'elementsFromPoint')
      document.body.replaceChildren()
    })

    it.each(['data-sidebar', 'data-redo-chooser'])(
      'replaces the click of a tap on empty space or a control in [%s]',
      attribute => {
        const { surface, control } = addSurface(attribute)
        const touchends = [surface, control].map(element => {
          dispatchTouch('touchstart', [gestureZonePoint], element)
          const touchend = dispatchTouchEnd([gestureZonePoint], element)
          vi.runAllTimers()
          return touchend
        })

        expect(touchends.map(touchend => touchend.defaultPrevented)).toEqual([true, true])
        expect(clicked).toEqual([surface, control])
      },
    )

    it('clicks a control just beside the tap, but not one beneath the surface', () => {
      const { surface, control } = addSurface('data-sidebar')
      const covered = document.createElement('a')
      document.body.appendChild(covered)
      // the control starts 3px to the right of the tap, and the covered one is everywhere
      Object.defineProperty(document, 'elementsFromPoint', {
        configurable: true,
        value: (x: number) => (x > gestureZonePoint.clientX + 3 ? [control, surface, covered] : [surface, covered]),
      })
      dispatchTouch('touchstart', [gestureZonePoint], surface)
      dispatchTouchEnd([gestureZonePoint], surface)
      vi.runAllTimers()

      expect(clicked).toEqual([control])
    })

    it('does not click when the tap only stops the list from scrolling', () => {
      const { list, control } = addSurface('data-sidebar')
      list.dispatchEvent(new Event('scroll'))
      dispatchTouch('touchstart', [gestureZonePoint], control)
      const touchend = dispatchTouchEnd([gestureZonePoint], control)
      vi.runAllTimers()

      expect(touchend.defaultPrevented).toBe(true)
      expect(clicked).toEqual([])
    })

    it('clicks when something other than what was tapped is scrolling', () => {
      const { surface, list } = addSurface('data-sidebar')
      list.dispatchEvent(new Event('scroll'))
      dispatchTouch('touchstart', [gestureZonePoint], surface)
      dispatchTouchEnd([gestureZonePoint], surface)
      vi.runAllTimers()

      expect(clicked).toEqual([surface])
    })

    it('leaves a tap elsewhere alone where no gesture can be drawn, such as in a modal', () => {
      const element = document.createElement('div')
      element.style.setProperty('-webkit-user-select', 'none')
      document.body.appendChild(element)
      dispatchTouch('touchstart', [gestureZonePoint], element)

      expect(dispatchTouchEnd([gestureZonePoint], element).defaultPrevented).toBe(false)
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
