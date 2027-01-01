import Path from '../@types/Path'
import State from '../@types/State'
import Thought from '../@types/Thought'
import head from '../util/head'
import { firstVisibleChild } from './getChildren'
import resolveNoteKey from './resolveNoteKey'
import resolveNotePath from './resolveNotePath'

/**
 * Gets the thought that holds a thought's note text: the first visible child of the thought's =note, or of the parent's
 * =children/=note when the note is inherited. Returns null if the thought has no note or its note has no text, or if
 * its note is a =note/=path reference, whose text is assembled from the children of another thought and so has no
 * single thought to point at.
 */
const noteThought = (state: State, path: Path): Thought | null => {
  const { noteId } = resolveNoteKey(state, head(path))
  if (!noteId) return null

  const notePath = resolveNotePath(state, path)
  return notePath ? (firstVisibleChild(state, head(notePath)) ?? null) : null
}

export default noteThought
