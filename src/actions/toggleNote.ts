import State from '../@types/State'
import Thunk from '../@types/Thunk'
import * as selection from '../device/selection'
import { getAllChildren } from '../selectors/getChildren'
import getThoughtById from '../selectors/getThoughtById'
import noteCursorPath from '../selectors/noteCursorPath'
import noteOwner from '../selectors/noteOwner'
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

  return setCursor(state, { path: notePath, offset: headValue(state, notePath)?.length ?? 0, isKeyboardOpen: true })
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
    const noteAttributePath = resolveNotePath(state, path)
    const noteAttribute = noteAttributePath ? getThoughtById(state, head(noteAttributePath)) : undefined
    const children = noteAttribute ? getAllChildren(state, noteAttribute.id) : []
    // Whether the thought has no note yet, or only a single empty one, which entering the note sets up as a new note.
    const isEmpty =
      children.length <= 1 &&
      children.every(id => getThoughtById(state, id)?.value === '' && getAllChildren(state, id).length === 0)

    if (owner) {
      // Leaving an empty note deletes it. When it is all that =note holds, =note is deleted with it.
      const note = getThoughtById(state, head(cursor))
      const isNoteEmpty = note?.value === '' && getAllChildren(state, note.id).length === 0
      // Leave the note before deleting it, since the cursor is inside it.
      dispatch([
        { type: 'toggleNote' },
        isNoteEmpty && noteAttribute && noteAttributePath
          ? children.length <= 1
            ? deleteThought({ pathParent: path, thoughtId: noteAttribute.id, undoLabel: deleteUndoLabel })
            : deleteThought({ pathParent: noteAttributePath, thoughtId: note.id, undoLabel: deleteUndoLabel })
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
              path,
              values: ['=note', ''],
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
