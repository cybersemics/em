import { useEffect, useMemo, useRef } from 'react'
import * as selection from '../../device/selection'

/**
 * Captures the caret before an edit, for Undo to restore (#6395). It is read on beforeinput, before the browser applies the
 * input, because a caret moved with the keyboard is not recorded in state.cursorOffset. Only the first input of an edit
 * that waits on the throttle is captured, since the edit starts where its first keystroke did. Neither listener
 * dispatches: the caret travels with the edit to the undo history.
 *
 * A range left selected by a mouse drag is not captured. A drag records where the press began, which Undo returns to, so a
 * capture on beforeinput would replace it with where the drag ended. Any later change to the selection, such as extending
 * it with the keyboard, no longer matches the drag's range and is captured as usual.
 *
 * Returns stable functions, safe to call from the throttled edit, which keeps the closure of its first render.
 */
const useCaretBeforeEdit = (editableRef: React.RefObject<HTMLElement | null>) => {
  // The caret captured before the pending edit. Undefined falls back to state.cursorOffset.
  const cursorOffsetBeforeRef = useRef<number | undefined>(undefined)
  // True while an edit is waiting on the throttle.
  const editPendingRef = useRef(false)
  // The range a mouse drag left selected.
  const dragRangeRef = useRef<ReturnType<typeof selection.offsetRange>>(null)

  useEffect(() => {
    const editable = editableRef.current
    if (!editable) return

    /** Reads where the caret is before the browser applies the input, unless an edit is already waiting on the throttle. */
    const onBeforeInput = () => {
      if (editPendingRef.current) return
      const range = selection.offsetRange(editable)
      const isDragRange =
        !!range && range.start === dragRangeRef.current?.start && range.end === dragRangeRef.current?.end
      // A selection is collapsed to its focus, the end the user finished selecting at, as Editable's edits do.
      cursorOffsetBeforeRef.current = isDragRange ? undefined : (selection.offsetThought() ?? undefined)
    }

    /** Remembers a range left selected by a mouse drag. */
    const onMouseUp = () => {
      const range = selection.offsetRange(editable)
      dragRangeRef.current = range && range.start !== range.end ? range : null
    }

    editable.addEventListener('beforeinput', onBeforeInput)
    editable.addEventListener('mouseup', onMouseUp)
    return () => {
      editable.removeEventListener('beforeinput', onBeforeInput)
      editable.removeEventListener('mouseup', onMouseUp)
    }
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
        dragRangeRef.current = null
        return cursorOffsetBefore
      },
    }),
    [],
  )
}

export default useCaretBeforeEdit
