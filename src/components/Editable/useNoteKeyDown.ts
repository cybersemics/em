import React, { useCallback } from 'react'
import { useDispatch } from 'react-redux'
import Path from '../../@types/Path'
import Thunk from '../../@types/Thunk'
import { cursorDownActionCreator as cursorDown } from '../../actions/cursorDown'
import { deleteThoughtActionCreator as deleteThought } from '../../actions/deleteThought'
import { setCursorActionCreator as setCursor } from '../../actions/setCursor'
import { toggleNoteActionCreator as toggleNote } from '../../actions/toggleNote'
import adjacentNotePath from '../../selectors/adjacentNotePath'
import commandEmitter from '../../stores/commandEmitter'
import head from '../../util/head'
import headValue from '../../util/headValue'
import parentOf from '../../util/parentOf'

/** Moves the caret to the end of the note before the note at the cursor, or returns false if it is the thought's first note. */
const toPreviousNote = (): Thunk<boolean> => (dispatch, getState) => {
  const state = getState()
  const previous = state.cursor && adjacentNotePath(state, state.cursor, -1)
  if (!previous) return false
  dispatch(setCursor({ path: previous, offset: headValue(state, previous)?.length ?? 0 }))
  return true
}

/** Moves the caret to the start of the note after the note at the cursor, or returns false if it is the thought's last note. */
const toNextNote = (): Thunk<boolean> => (dispatch, getState) => {
  const state = getState()
  const next = state.cursor && adjacentNotePath(state, state.cursor, 1)
  if (!next) return false
  dispatch(setCursor({ path: next, offset: 0 }))
  return true
}

/**
 * Returns the keydown handler of a note, which moves the caret out of the note rather than editing or navigating as a thought does. Used by Editable for a note.
 *
 * - ArrowUp moves the caret to the end of the previous note, or from the first note to the end of the thought.
 * - Escape returns the caret to the end of the thought the note belongs to.
 * - ArrowDown moves the caret to the start of the next note, or from the last note moves the cursor on from the thought,
 * to its first child or the next thought.
 * - Backspace in an empty note deletes the note and moves the caret to the end of the previous note, or of the thought.
 *
 * Leaving an empty note for the thought deletes the note (see toggleNote).
 *
 * Backspace in a non-empty note only edits the note's text, which the browser does natively, so it is kept from the
 * global Backspace command, which would otherwise merge, delete, or outdent (#6345).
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
        if (e.key === 'ArrowUp' && dispatch(toPreviousNote())) return
        dispatch(toggleNote())
      } else if (e.key === 'Backspace') {
        e.stopPropagation()
        // Read the editable's text rather than state, which may not have the latest keystrokes yet.
        if ((e.target as HTMLElement).textContent) return
        e.preventDefault()
        commandEmitter.trigger('command')
        dispatch((dispatch, getState) => {
          const state = getState()
          const cursor = state.cursor
          const previous = cursor && adjacentNotePath(state, cursor, -1)
          if (!cursor || !previous) {
            dispatch(toggleNote({ deleteUndoLabel: 'Delete Note' }))
            return
          }
          // Move the caret to the previous note before deleting the note it is in.
          dispatch([
            setCursor({ path: previous, offset: headValue(state, previous)?.length ?? 0 }),
            deleteThought({ pathParent: parentOf(cursor), thoughtId: head(cursor), undoLabel: 'Delete Note' }),
          ])
        })
      } else if (e.key === 'ArrowDown') {
        e.stopPropagation()
        e.preventDefault()
        commandEmitter.trigger('command')
        if (dispatch(toNextNote())) return
        dispatch(cursorDown())
      }
    },
    [dispatch, owner],
  )
}

export default useNoteKeyDown
