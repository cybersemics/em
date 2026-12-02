import Path from '../@types/Path'
import State from '../@types/State'
import equalPath from '../util/equalPath'
import parentOf from '../util/parentOf'
import noteOwner from './noteOwner'

/**
 * Returns the thought whose row shows the note that the given path is the cursor for, when that note is rendered by
 * the Note component within the row: a path-based or inherited note, whose cursor is [thought, =note]. Returns null for
 * any other path, including a literal note's cursor, [thought, =note, text], since a literal note has a row of its own
 * (#5491).
 */
const noteComponentOwner = (state: State, path: Path | null): Path | null => {
  if (!path) return null
  const owner = noteOwner(state, path)
  return owner && equalPath(parentOf(path), owner) ? owner : null
}

export default noteComponentOwner
