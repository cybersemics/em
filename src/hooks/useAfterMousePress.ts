import { useCallback, useEffect, useRef } from 'react'
import { isTouch } from '../browser'

/**
 * Defers a state change until a mouse press in progress has ended. A press that moves the focus nowhere, such as one on a
 * thought that is about to be dragged, may still become either a click or a drag. Changing state in the middle of it can
 * have another thought take the caret during the press, which keeps a drag from starting (#6504).
 *
 * While enabled, records whether a mouse button is down, with capture listeners on the document that run before the
 * browser moves the focus for the same press. Returns a function that runs the given callback once the press ends as a
 * click, on mouseup, or at once if no press is in progress. A press that ends as a drag, on dragend, drops the callback,
 * since a drag is not a click. Desktop only: on touch the callback always runs at once.
 */
const useAfterMousePress = (enabled: boolean): ((callback: () => void) => void) => {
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

  return useCallback((callback: () => void) => {
    if (!pressedRef.current) {
      callback()
      return
    }
    /** Runs the callback if the press ended as a click, once. */
    const onPressEnd = (e: Event) => {
      window.removeEventListener('mouseup', onPressEnd, { capture: true })
      window.removeEventListener('dragend', onPressEnd, { capture: true })
      pressedRef.current = false
      if (e.type === 'mouseup') callback()
    }
    window.addEventListener('mouseup', onPressEnd, { capture: true })
    window.addEventListener('dragend', onPressEnd, { capture: true })
  }, [])
}

export default useAfterMousePress
