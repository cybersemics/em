import { useEffect, useMemo, useRef } from 'react'
import * as selection from '../../device/selection'

/**
 * Captures the caret before an edit, for Undo to restore (#6395). It is read on beforeinput, before the browser applies the
 * input, because a caret moved with the keyboard is not recorded in state.cursorOffset. Only the first input of an edit
 * that waits on the throttle is captured, since the edit starts where its first keystroke did. The listener does not
 * dispatch: the caret travels with the edit to the undo history.
 *
 * A selection is read at its anchor, the end it was started from, whether it was made with the keyboard, by dragging, or
 * by double-clicking. For a double-clicked word, that is the start of the word. The selection itself is not restored.
 *
 * Returns stable functions, safe to call from the throttled edit, which keeps the closure of its first render.
 */
const useCaretBeforeEdit = (editableRef: React.RefObject<HTMLElement | null>) => {
  // The caret captured before the pending edit. Undefined falls back to state.cursorOffset.
  const cursorOffsetBeforeRef = useRef<number | undefined>(undefined)
  // True while an edit is waiting on the throttle.
  const editPendingRef = useRef(false)

  useEffect(() => {
    const editable = editableRef.current
    if (!editable) return

    /** Reads where the caret is before the browser applies the input, unless an edit is already waiting on the throttle. */
    const onBeforeInput = () => {
      if (editPendingRef.current) return
      cursorOffsetBeforeRef.current = selection.anchorOffsetFromNode(editable) ?? undefined
    }

    editable.addEventListener('beforeinput', onBeforeInput)
    return () => editable.removeEventListener('beforeinput', onBeforeInput)
  }, [editableRef])

  return useMemo(
    () => ({
      /** Marks an edit as waiting on the throttle, so that later inputs in it keep the caret its first input captured. */
      markPending: () => {
        editPendingRef.current = true
      },
      /** Returns the caret captured before the edit being saved, and resets for the next edit. */
      take: () => {
        const cursorOffsetBefore = cursorOffsetBeforeRef.current
        cursorOffsetBeforeRef.current = undefined
        editPendingRef.current = false
        return cursorOffsetBefore
      },
    }),
    [],
  )
}

export default useCaretBeforeEdit
