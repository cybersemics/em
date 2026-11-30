import Path from '../@types/Path'
import State from '../@types/State'
import { appendToPathMemo } from '../util/appendToPath'
import head from '../util/head'
import findDescendant from './findDescendant'
import { firstVisibleChild } from './getChildren'
import getThoughtById from './getThoughtById'
import resolveNoteKey from './resolveNoteKey'

/**
 * Returns the cursor for the caret in a thought's note, or null if the thought has no note.
 *
 * A literal note, the first child of the thought's own =note, is a thought the cursor is on: [thought, =note, text]. A
 * path-based note (=note/=path) shows the children of another thought, and a note inherited from =children/=note is one
 * thought shared by every child, so neither has a thought of its own for the cursor to be on. Their cursor is the =note
 * they are read from, appended to the thought: [thought, =note], which for an inherited note is the parent's
 * =children/=note. Those notes are rendered and edited by the Note component (#5491).
 */
const noteCursorPath = (state: State, path: Path): Path | null => {
  const thoughtId = head(path)
  const ownNoteId = findDescendant(state, thoughtId, '=note')
  const ownNoteText =
    ownNoteId && !findDescendant(state, ownNoteId, '=path') ? firstVisibleChild(state, ownNoteId) : undefined
  if (ownNoteId && ownNoteText) return appendToPathMemo(appendToPathMemo(path, ownNoteId), ownNoteText.id)

  const { noteId, notePathId } = resolveNoteKey(state, thoughtId)
  const noteAttributeId = noteId ?? (notePathId ? getThoughtById(state, notePathId)?.parentId : undefined)
  // A literal note of the thought's own with no text yet has nothing to show.
  if (!noteAttributeId || (noteAttributeId === ownNoteId && !notePathId)) return null
  return appendToPathMemo(path, noteAttributeId)
}

export default noteCursorPath
