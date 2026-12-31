import Path from '../@types/Path'
import State from '../@types/State'
import { appendToPathMemo } from '../util/appendToPath'
import head from '../util/head'
import { firstVisibleChild } from './getChildren'
import resolveNoteKey from './resolveNoteKey'

/**
 * Returns the cursor for the caret in a thought's note, or null if the thought has no note.
 *
 * A note, the first child of the thought's own =note, is a thought the cursor is on: [thought, =note, text] (#5491).
 *
 * A =note that is still pending counts as no note until it is pulled, as in resolveNoteKey, since until then its text is
 * not known.
 */
const noteCursorPath = (state: State, path: Path): Path | null => {
  const thoughtId = head(path)
  const { noteId } = resolveNoteKey(state, thoughtId)

  // No note, or a =note that is still pending.
  if (!noteId) return null

  // A note's cursor is its text. A note with no text yet has nothing to show.
  const noteText = firstVisibleChild(state, noteId)
  return noteText ? appendToPathMemo(appendToPathMemo(path, noteId), noteText.id) : null
}

export default noteCursorPath
