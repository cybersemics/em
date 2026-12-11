import { useCallback, useEffect, useRef } from 'react'
import { isTouch } from '../browser'

/**
 * Defers a state change until a mouse press in progress has ended. A press that moves the focus nowhere, such as one on a
 * thought that is about to be dragged, may still become either a click or a drag. Changing state in the middle of it can
 * have another thought take the caret during the press, which keeps a drag from starting (#6504).
 *
 * While enabled, records whether a mouse button is down, with capture listeners on the document that run before the
 * browser moves the focus for the same press. Returns a function that takes two callbacks: onClick runs once the press
 * ends as a click, on mouseup, or at once if no press is in progress, and onDrag runs instead if the press ends as a
 * drag, on dragend. Desktop only: on touch onClick always runs at once.
 */
const useAfterMousePress = (enabled: boolean): ((onClick: () => void, onDrag?: () => void) => void) => {
  // Read when a blur fires, so it is a ref rather than state, and nothing renders when it changes.
  const pressedRef = useRef(false)

  useEffect(() => {
    if (!enabled || isTouch) return
    /** Records that a press has started. */
    const onMouseDown = () => (pressedRef.current = true)
    /** Records that the press has ended. */
    const onMouseUp = () => (pressedRef.current = false)
    document.addEventListener('mousedown', onMouseDown, { capture: true })
    document.addEventListener('mouseup', onMouseUp, { capture: true })
    return () => {
      document.removeEventListener('mousedown', onMouseDown, { capture: true })
      document.removeEventListener('mouseup', onMouseUp, { capture: true })
      pressedRef.current = false
    }
  }, [enabled])

  return useCallback((onClick: () => void, onDrag?: () => void) => {
    if (!pressedRef.current) {
      onClick()
      return
    }
    /** Runs the callback for how the press ended, once. */
    const onPressEnd = (e: Event) => {
      window.removeEventListener('mouseup', onPressEnd, { capture: true })
      window.removeEventListener('dragend', onPressEnd, { capture: true })
      pressedRef.current = false
      if (e.type === 'dragend') onDrag?.()
      else onClick()
    }
    window.addEventListener('mouseup', onPressEnd, { capture: true })
    window.addEventListener('dragend', onPressEnd, { capture: true })
  }, [])
}

export default useAfterMousePress
