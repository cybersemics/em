import State from '../@types/State'
import Thunk from '../@types/Thunk'
import setNoteFocus from '../actions/setNoteFocus'
import * as selection from '../device/selection'
import { anyChild, getAllChildren } from '../selectors/getChildren'
import getThoughtById from '../selectors/getThoughtById'
import resolveNoteKey from '../selectors/resolveNoteKey'
import resolveNotePath from '../selectors/resolveNotePath'
import { registerActionMetadata } from '../util/actionMetadata.registry'
import head from '../util/head'
import { deleteThoughtActionCreator as deleteThought } from './deleteThought'
import { setDescendantActionCreator as setDescendant } from './setDescendant'

/** Toggles the caret between the cursor and its note. */
const toggleNote = (state: State): State => {
  const path = state.cursor!
  const targetPath = resolveNotePath(state, path)
  const targetThought = targetPath ? getThoughtById(state, head(targetPath)) : undefined
  const offset = anyChild(state, targetThought?.id)?.value.length ?? 0

  return setNoteFocus(state, state.noteFocus ? { value: false } : { value: true, offset })
}

/** Action-creator for toggleNote. */
export const toggleNoteActionCreator = (): Thunk => (dispatch, getState) => {
  const state = getState()
  const path = state.cursor
  if (!path) return

  const targetPath = resolveNotePath(state, path)
  const targetThought = targetPath ? getThoughtById(state, head(targetPath)) : undefined
  const { noteKey, notePathId } = resolveNoteKey(state, head(path))
  const children = targetThought ? getAllChildren(state, targetThought.id) : []
  // Only a childless target or a single empty leaf can be removed when leaving the note.
  const isEmpty =
    children.length <= 1 &&
    children.every(id => getThoughtById(state, id)?.value === '' && getAllChildren(state, id).length === 0)

  // Leaving an empty note removes it, and a missing or empty note is added.
  const isAddingNote = isEmpty && !(state.noteFocus && targetThought)

  dispatch(
    isAddingNote
      ? [
          // The new note is focused with setNoteFocus rather than toggleNote. toggleNote is not undoable, so that moving
          // the caret in and out of a note does not split contiguous note edits into separate undo steps. But the focus
          // that comes with a new note belongs to the Add Note step: otherwise undo removes the note and leaves
          // noteFocus on, and redo restores the note without a caret in it (#6574). The Note command groups the two
          // into one step, as it does all of its actions.
          setDescendant({
            ...(notePathId && targetPath ? { path: targetPath, values: [''] } : { path, values: [noteKey, ''] }),
            undoLabel: 'Add Note',
            // Arrow keys can move the caret without updating state.cursorOffset.
            undoCursorOffset: selection.offsetRangeThought(head(path))?.start,
          }),
          { type: 'setNoteFocus', value: true, offset: 0 },
        ]
      : [
          isEmpty && targetThought
            ? deleteThought({ pathParent: path, thoughtId: targetThought.id, undoLabel: 'Delete Note' })
            : null,
          { type: 'toggleNote' },
        ],
  )
}

export default toggleNote

// Register this action's metadata
registerActionMetadata('toggleNote', {
  undoable: false,
  isNavigation: true,
})
