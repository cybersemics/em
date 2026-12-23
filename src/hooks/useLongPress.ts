import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useDragDropManager } from 'react-dnd'
import { useDispatch } from 'react-redux'
import { useSelector } from 'react-redux'
import { keyboardOpenActionCreator as keyboardOpen } from '../actions/keyboardOpen'
import { isMac, isTouch } from '../browser'
import { LongPressState, TIMEOUT_LONG_PRESS_THOUGHT, noop } from '../constants'
import allowTouchToScroll from '../device/allowTouchToScroll'
import * as selection from '../device/selection'
import getThoughtById from '../selectors/getThoughtById'
import store from '../stores/app'
import multitouchStore from '../stores/multitouchStore'
import osVersionStore from '../stores/osVersionStore'
import touchStore from '../stores/touchStore'
import haptics from '../util/haptics'
import head from '../util/head'

export interface LongPressProps {
  onContextMenu: (e: React.MouseEvent | React.PointerEvent) => void
  onDragEnd?: () => void
  onMouseDown?: (e: React.MouseEvent | React.TouchEvent) => void
  onMouseUp?: (e?: React.MouseEvent) => void
  onTouchStart: (e: React.MouseEvent | React.TouchEvent) => void
  onTouchEnd: () => void
  onTouchCancel: () => void
}

/** Custom hook to manage long press.
 * The onLongPressStart handler is called after the delay if the user is still pressing.
 * The onLongPressEnd handler is called when the long press ends, either by the user lifting their finger (touchend, mouseup) or by the user moving their finger (touchmove, touchcancel, mousemove). It receives the event that ended the long press, if any, so that modifier keys and the event type (e.g. touchend vs touchcancel) can be read.
 **/
const useLongPress = (
  onLongPressStart: (() => void) | null = noop,
  onLongPressEnd: ((e?: React.MouseEvent | React.TouchEvent | MouseEvent | TouchEvent) => void) | null = noop,
  {
    delay = TIMEOUT_LONG_PRESS_THOUGHT,
    lockScroll = true,
  }: {
    /** Milliseconds to hold before the long press begins on desktop. On touch devices the TouchBackend's delayTouchStart is used instead. */
    delay?: number
    /** Block touch scrolling once the long press begins, so that iOS Safari cannot start a scroll before a drag begins (#3141). Disable for elements that cannot be dragged, so that a long press does not stop the user from scrolling (#3461). */
    lockScroll?: boolean
  } = {},
) => {
  const [pressing, setPressing] = useState(false)
  const longPressState = useSelector(state => state.longPress)
  const timerIdRef = useRef<number | undefined>(undefined)
  // The element the press's touch began on, while the press lasts. Read by the unmount cleanup below, and by
  // onContextMenu to tell a long press from a double tap.
  const touchTargetRef = useRef<EventTarget | null>(null)
  const dispatch = useDispatch()
  const dragDropManager = useDragDropManager()

  useEffect(() => {
    /** Begin a long press, after the timer elapses on desktop, or the dragStart event is fired by TouchBackend in react-dnd. */
    const onStart = () => {
      if (!pressing) return

      // Reject long-press / drag initiation during a multi-touch gesture (e.g. two-finger trace or pinch-to-zoom).
      // The patched TouchBackend arms its drag timer from the primary touch and fires dragStart independently of
      // react-dnd's canDrag, so this second guard is required to stop a two-finger gesture from beginning a drag.
      // The multitouch latch stays set until every finger lifts. See #4233.
      if (multitouchStore.getState()) return

      // react-dnd-touch-backend will call preventDefault on touchmove events once a drag has begun, but since there is a touchSlop threshold of 10px,
      // we can get iOS Safari to initiate a scroll before drag-and-drop begins. It is then impossible to cancel the scroll programatically. (#3141)
      // Calling preventDefault on all touchmove events blocks scrolling entirely, but calling it once long press begins can prevent buggy behavior.
      if (lockScroll) {
        allowTouchToScroll(false)
      }

      haptics.light()
      onLongPressStart?.()
    }

    if (isTouch) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const backend = dragDropManager.getBackend() as any
      /** On mobile devices, let TouchBackend manage the timer and wait for it to fire a dragStart event. */
      backend.options.rootElement.addEventListener('dragStart', onStart)

      return () => backend.options.rootElement.removeEventListener('dragStart', onStart)
    } else if (pressing) {
      clearTimeout(timerIdRef.current)
      /** Starts the timer. Unless it is cleared by stop or unmount, it will set pressed and call onLongPressStart after the delay. */
      // cast Timeout to number for compatibility with clearTimeout
      timerIdRef.current = setTimeout(onStart, delay) as unknown as number

      return () => clearTimeout(timerIdRef.current)
    }
  }, [delay, dragDropManager, lockScroll, onLongPressStart, pressing])

  // Desktop can initiate drag-and-drop without waiting for a long press, so the timer does generate an
  // 'Invalid longPress transition' error unless it cleans up the timer. This error doesn't have any effect
  // because no state transition occurs. (#3173)
  useEffect(() => {
    if (pressing && timerIdRef.current && longPressState === LongPressState.DragInProgress) {
      clearTimeout(timerIdRef.current)
    }
  }, [longPressState, pressing])

  /** On mouseDown or touchStart, mark that the press has begun so that when the 'start' event fires in react-dnd,
   * we will know which element is being long-pressed. */
  const start = useCallback(
    (e: React.MouseEvent | React.TouchEvent) => {
      // A right-click opens the context menu rather than pressing. So does a Ctrl+click on macOS, which is a left click
      // whose mouseup the menu takes, so a press it started would never end (#6406). Safari 27 dispatches its mousedown
      // after the contextmenu, so ending the press in onContextMenu below is not enough there.
      if (e.nativeEvent instanceof MouseEvent && (e.nativeEvent.button === 2 || (isMac && e.nativeEvent.ctrlKey)))
        return

      // A press that lands on the caret is the user reaching for native caret repositioning, not the start of a drag.
      // Never marking the press keeps the rest of the chain — haptics, the scroll lock, DragHold — from running (#3763).
      // The flag is latched by the capture-phase touchstart listener in initEvents, which runs first.
      if (touchStore.getState().pressOnCaret) return

      // On iOS 27 a withheld tap on an empty thought gives no sign that it lifted (#5660).
      if (touchStore.getState().pressInEmptyThought) return

      touchTargetRef.current = e.type === 'touchstart' ? e.nativeEvent.target : null
      setPressing(true)
    },
    [setPressing],
  )

  // track that long press has stopped on mouseUp, touchEnd, or touchCancel
  // Note: This method is not guaranteed to be called, so make sure you perform any cleanup from onLongPressStart elsewhere (e.g. in useDragHold.)
  // TODO: Maybe an unmount handler would be better?
  const stop = useCallback(
    (e?: React.MouseEvent | React.TouchEvent | MouseEvent | TouchEvent) => {
      touchTargetRef.current = null
      setPressing(false)

      // Once the long press ends, we can allow touchmove events to cause scrolling again. If drag-and-drop has begun, then this will not fire,
      // but endDrag in useDragAndDropThought will happen instead.
      allowTouchToScroll(true)

      // This gives other components a chance to short circuit.
      // We can't stop propagation here without messing up other components like Bullet.
      // Do not clear the timer here. setPressing(false) above already clears the timer of the press that is
      // ending, via the arming effect's cleanup. By the time this deferred callback runs, the only timer that
      // could be pending belongs to a *subsequent* press, and clearing it would silently cancel that long
      // press. This is not hypothetical: the callback is deferred by a timer, so a congested main thread can
      // delay it past the next mousedown, which the browser prioritizes over an overdue timer.
      setTimeout(() => {
        onLongPressEnd?.(e)
      }, 10)
    },
    [onLongPressEnd, setPressing],
  )

  // The page can scroll while a press is held, e.g. to bring the cursor into view, and virtualization then unmounts a
  // pressed thought that scrolls below the viewport. The touch's touchend still goes to the element it began on, but
  // once that element is detached the event no longer reaches React, so onTouchEnd never ends the press, and DragHold
  // outlives the finger with nothing to clear it. A listener on the detached target itself still receives the event,
  // so when the component unmounts mid-press, end the press from there.
  const stopRef = useRef(stop)
  stopRef.current = stop
  useEffect(
    () => () => {
      const target = touchTargetRef.current
      if (!target) return

      /** Ends the press when the touch that began it ends. */
      const onTouchEnd = (e: Event) => {
        target.removeEventListener('touchend', onTouchEnd)
        target.removeEventListener('touchcancel', onTouchEnd)
        stopRef.current(e as TouchEvent)
      }
      target.addEventListener('touchend', onTouchEnd)
      target.addEventListener('touchcancel', onTouchEnd)
    },
    [],
  )

  // iOS 27 can withhold a press's touchend until the next touch, but still fires mouseup when the finger lifts (#5660).
  useEffect(() => {
    if (!pressing || (osVersionStore.getState() ?? 0) < 27) return

    window.addEventListener('mouseup', stop, { capture: true })
    return () => window.removeEventListener('mouseup', stop, { capture: true })
  }, [pressing, stop])

  // A withheld tap can get no mouseup either, but iOS still moves the caret when it lifts (#5660). A finger still down
  // does not move the caret before the long press delay, and once DragHold begins em blurs the editable itself.
  useEffect(() => {
    if (!pressing || longPressState !== LongPressState.Inactive || (osVersionStore.getState() ?? 0) < 27) return

    /** Ends the press. */
    const onSelectionChange = () => stop()
    document.addEventListener('selectionchange', onSelectionChange)
    return () => document.removeEventListener('selectionchange', onSelectionChange)
  }, [longPressState, pressing, stop])

  // Prevent context menu from appearing on long press, otherwise it interferes with drag-and-drop.
  // A press on the caret of an *empty* thought is exempt, where the menu is the only way to reach paste: every other
  // route to it goes through selecting a word, and an empty thought has none.
  // Android passes React.PointerEvent
  // Web passes React.MouseEvent
  const onContextMenu = useCallback(
    (e: React.MouseEvent | React.PointerEvent) => {
      // On desktop the native context menu takes the mouseup that would end the press, so end it here. Otherwise
      // DragHold outlives the press, and the caret is no longer placed on new thoughts (#6406). This covers a press
      // that is already held when a menu opens, and a left click that opens one where start does not filter it out.
      if (!isTouch) {
        stop(e)
        return
      }

      if ('pointerType' in e.nativeEvent && e.nativeEvent.pointerType === 'touch') {
        const state = store.getState()
        const isEmptyThought = !!state.cursor && getThoughtById(state, head(state.cursor))?.value === ''
        const { pressOnCaret, pressInEmptyThought } = touchStore.getState()
        if ((pressOnCaret || pressInEmptyThought) && isEmptyThought) return

        // Chrome for Android also dispatches a touch contextmenu to open its text selection menu after a double tap
        // selects a word, and when the caret's teardrop handle is tapped. By then the finger has lifted, or its touch
        // never reached the page, so no press is in progress, and a press in progress is what marks a long press.
        // Leave that menu and the selection to the browser, and keep the keyboard open (#6581). A press on the caret
        // never marks a press, but its menu is still suppressed below.
        if (!touchTargetRef.current && !pressOnCaret) return

        e.preventDefault()
        e.stopPropagation()

        // The cleanup below closes the keyboard on the way into a drag. A press on the caret never becomes one, so
        // running it would blur the editable and destroy the caret the press was aimed at.
        if (pressOnCaret) return

        selection.clear()
        dispatch(keyboardOpen({ value: false }))
      }
    },
    [dispatch, stop],
  )

  const props: LongPressProps = useMemo(
    () => ({
      // disable Android context menu
      // does not work to prevent iOS long press to select behavior
      onContextMenu,
      // onMouseUp is not called at the end of a drag, but onDragEnd is called while the long press is still ongoing on mobile (#3173)
      onDragEnd: !isTouch ? stop : undefined,
      // mousedown and mouseup can trigger on mobile when long tapping on the thought outside the editable, so make sure to only register touch handlers
      onMouseDown: !isTouch ? start : undefined,
      onMouseUp: !isTouch ? stop : undefined,
      onTouchStart: start,
      onTouchEnd: stop,
      onTouchCancel: stop,
    }),
    [onContextMenu, start, stop],
  )

  return props
}

export default useLongPress
