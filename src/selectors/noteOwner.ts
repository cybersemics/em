import Path from '../@types/Path'
import State from '../@types/State'
import equalPath from '../util/equalPath'
import parentOf from '../util/parentOf'
import getThoughtById from './getThoughtById'
import noteCursorPath from './noteCursorPath'

/**
 * Returns the path of the thought whose note the given path is the cursor for (see noteCursorPath), or null if the path is not a note's cursor. This is how a cursor in a note is told apart from a cursor on a thought, and how the thought it belongs to is found.
 */
const noteOwner = (state: State, path: Path | null): Path | null => {
  if (!path || path.length < 2) return null

  // A literal note's cursor is [thought, =note, text], and any other note's is [thought, =note].
  const owner =
    path.length >= 3 && getThoughtById(state, path[path.length - 2])?.value === '=note'
      ? parentOf(parentOf(path))
      : getThoughtById(state, path[path.length - 1])?.value === '=note'
        ? parentOf(path)
        : null

  return owner && equalPath(noteCursorPath(state, owner), path) ? owner : null
}

export default noteOwner
