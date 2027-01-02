import Path from '../@types/Path'
import State from '../@types/State'
import head from '../util/head'
import isAttribute from '../util/isAttribute'
import parentOf from '../util/parentOf'
import getThoughtById from './getThoughtById'
import resolveNoteKey from './resolveNoteKey'

/**
 * Returns the path of the thought whose note the given path is, or null if the path is not a note. A thought's notes are
 * the visible children of its own =note, so a note's path is [thought, =note, text]. This is how a cursor in a note is
 * told apart from a cursor on a thought, and how the thought it belongs to is found.
 */
const noteOwner = (state: State, path: Path | null): Path | null => {
  if (!path || path.length < 3) return null

  const noteId = path[path.length - 2]
  const thought = getThoughtById(state, head(path))
  if (!thought || thought.parentId !== noteId || isAttribute(thought.value)) return null

  // The =note must be the thought's own, and a =note that is still pending counts as no note, as in resolveNoteKey.
  const owner = parentOf(parentOf(path))
  return resolveNoteKey(state, head(owner)).noteId === noteId ? owner : null
}

export default noteOwner
