import Path from '../@types/Path'
import State from '../@types/State'
import { appendToPathMemo } from '../util/appendToPath'
import head from '../util/head'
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
 *
 * A =note that is still pending counts as no note until it is pulled, as in resolveNoteKey, since until then it cannot be
 * told whether it holds text or a =path.
 */
const noteCursorPath = (state: State, path: Path): Path | null => {
  const thoughtId = head(path)
  const { noteId, notePathId } = resolveNoteKey(state, thoughtId)

  // A path-based note's cursor is the =note that holds its =path.
  if (notePathId) {
    const noteAttributeId = getThoughtById(state, notePathId)?.parentId
    return noteAttributeId ? appendToPathMemo(path, noteAttributeId) : null
  }

  // No note, or a =note that is still pending, which cannot yet be told apart from a path-based note.
  if (!noteId) return null

  // An inherited note's cursor is the parent's =children/=note.
  if (getThoughtById(state, noteId)?.parentId !== thoughtId) return appendToPathMemo(path, noteId)

  // A literal note's cursor is its text. A literal note with no text yet has nothing to show.
  const noteText = firstVisibleChild(state, noteId)
  return noteText ? appendToPathMemo(appendToPathMemo(path, noteId), noteText.id) : null
}

export default noteCursorPath
