import State from '../@types/State'
import Thunk from '../@types/Thunk'
import * as selection from '../device/selection'
import { anyChild, getAllChildren } from '../selectors/getChildren'
import getThoughtById from '../selectors/getThoughtById'
import noteCursorPath from '../selectors/noteCursorPath'
import noteOwner from '../selectors/noteOwner'
import resolveNoteKey from '../selectors/resolveNoteKey'
import resolveNotePath from '../selectors/resolveNotePath'
import { registerActionMetadata } from '../util/actionMetadata.registry'
import head from '../util/head'
import headValue from '../util/headValue'
import { deleteThoughtActionCreator as deleteThought } from './deleteThought'
import setCursor, { setCursorActionCreator } from './setCursor'
import { setDescendantActionCreator as setDescendant } from './setDescendant'

/** Moves the caret between a thought and its note: into the note, at its end, or from the note back to the end of the thought it belongs to. */
const toggleNote = (state: State): State => {
  const path = state.cursor
  if (!path) return state

  const owner = noteOwner(state, path)
  if (owner) return setCursor(state, { path: owner, offset: headValue(state, owner)?.length })

  // The action creator moves the caret into a note it has just created itself, so this only enters a note that already
  // exists. Setting the cursor to a missing note would clear the cursor.
  const notePath = noteCursorPath(state, path)
  if (!notePath) throw new Error('toggleNote: the cursor thought has no note to enter')

  const targetPath = resolveNotePath(state, path)
  const targetThought = targetPath ? getThoughtById(state, head(targetPath)) : undefined
  const offset = anyChild(state, targetThought?.id)?.value.length ?? 0

  return setCursor(state, { path: notePath, offset, isKeyboardOpen: true })
}

/** Action-creator for toggleNote. Creates the note if it does not exist yet, and deletes it when the caret leaves it empty. */
export const toggleNoteActionCreator =
  ({
    deleteUndoLabel,
  }: {
    /** Names the undo step of deleting the note when the caret leaves it empty. */
    deleteUndoLabel?: string
  } = {}): Thunk =>
  (dispatch, getState) => {
    const state = getState()
    const cursor = state.cursor
    if (!cursor) return

    // the thought the note belongs to, whether the caret is on the thought or in its note
    const owner = noteOwner(state, cursor)
    const path = owner ?? cursor
    const targetPath = resolveNotePath(state, path)
    const targetThought = targetPath ? getThoughtById(state, head(targetPath)) : undefined
    const { noteKey, notePathId } = resolveNoteKey(state, head(path))
    const children = targetThought ? getAllChildren(state, targetThought.id) : []
    // Only a childless target or a single empty leaf can be removed when leaving the note.
    const isEmpty =
      children.length <= 1 &&
      children.every(id => getThoughtById(state, id)?.value === '' && getAllChildren(state, id).length === 0)

    if (owner) {
      // Leave the note before deleting it, since the cursor is inside it.
      dispatch([
        { type: 'toggleNote' },
        isEmpty && targetThought
          ? deleteThought({ pathParent: path, thoughtId: targetThought.id, undoLabel: deleteUndoLabel })
          : null,
      ])
    }
    // Entering a note creates it if it is empty. When the note did not exist before, the caret moves into it with an
    // undoable setCursor, which the Note command merges into the same undo step, so that undoing the note returns the caret
    // to the thought rather than leaving the cursor in a note that no longer exists. Otherwise the caret moves into the
    // note without an undo step of its own.
    else {
      const isNew = !noteCursorPath(state, path)
      dispatch([
        isEmpty
          ? setDescendant({
              ...(notePathId && targetPath ? { path: targetPath, values: [''] } : { path, values: [noteKey, ''] }),
              undoLabel: 'Add Note',
              // Arrow keys can move the caret without updating state.cursorOffset.
              undoCursorOffset: selection.offsetRangeThought(head(path))?.start,
            })
          : null,
        isNew
          ? (dispatch, getState) => {
              const notePath = noteCursorPath(getState(), path)
              if (notePath) dispatch(setCursorActionCreator({ path: notePath, offset: 0, isKeyboardOpen: true }))
            }
          : { type: 'toggleNote' },
      ])
    }
  }

export default toggleNote

// Register this action's metadata
registerActionMetadata('toggleNote', {
  undoable: false,
  isNavigation: true,
})
