import React, { useCallback } from 'react'
import { useDispatch } from 'react-redux'
import Path from '../../@types/Path'
import { cursorDownActionCreator as cursorDown } from '../../actions/cursorDown'
import { lendCursorActionCreator as lendCursor } from '../../actions/lendCursor'
import { toggleNoteActionCreator as toggleNote } from '../../actions/toggleNote'
import commandEmitter from '../../stores/commandEmitter'
import equalPath from '../../util/equalPath'

/**
 * Returns the keydown handler of a note, which moves the caret out of the note rather than editing or navigating as a thought does. Used by Editable for a literal note and by the Note component for a path-based or inherited note.
 *
 * - Escape and ArrowUp return the caret to the end of the thought the note belongs to.
 * - ArrowDown moves the cursor on from the thought the note belongs to, to its first child or the next thought.
 * - Backspace in an empty note deletes the note and returns the caret to the thought. In a non-empty note it only edits
 *   the note's text, which the browser does natively, so it is kept from the global Backspace command, which would
 *   otherwise merge, delete, or outdent (#6345).
 *
 * Only unmodified keys are handled. A chord that includes a command modifier belongs to a command (e.g. Cmd + Shift +
 * ArrowDown is Move Thought Down), which executeCommand runs on the thought the note belongs to (#4954).
 */
const useNoteKeyDown = (owner: Path | null) => {
  const dispatch = useDispatch()

  return useCallback(
    (e: React.KeyboardEvent) => {
      if (!owner || e.metaKey || e.ctrlKey || e.altKey) return

      if (e.key === 'Escape' || e.key === 'ArrowUp') {
        e.stopPropagation()
        e.preventDefault()
        // Save the typing that is still waiting on the edit throttle first, as a command does, so that leaving the note
        // sees its latest text, e.g. to delete it when it was emptied.
        commandEmitter.trigger('command')
        dispatch(toggleNote())
      } else if (e.key === 'Backspace') {
        e.stopPropagation()
        // Read the editable's text rather than state, which may not have the latest keystrokes yet.
        if ((e.target as HTMLElement).textContent) return
        e.preventDefault()
        commandEmitter.trigger('command')
        dispatch(toggleNote({ deleteUndoLabel: 'Delete Note' }))
      } else if (e.key === 'ArrowDown') {
        e.stopPropagation()
        e.preventDefault()
        commandEmitter.trigger('command')
        dispatch((dispatch, getState) => {
          const noteCursor = getState().cursor
          dispatch([lendCursor({ path: owner }), cursorDown()])
          // Keep the caret in the note when there is nowhere to move to.
          if (noteCursor && equalPath(getState().cursor, owner)) dispatch(lendCursor({ path: noteCursor }))
        })
      }
    },
    [dispatch, owner],
  )
}

export default useNoteKeyDown
