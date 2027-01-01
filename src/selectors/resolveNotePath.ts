import Path from '../@types/Path'
import State from '../@types/State'
import appendToPath from '../util/appendToPath'
import head from '../util/head'
import findDescendant from './findDescendant'

/** Resolves the path of a thought's own =note, or null if it has none. */
const resolveNotePath = (state: State, path: Path): Path | null => {
  const noteId = findDescendant(state, head(path), '=note')
  return noteId ? appendToPath(path, noteId) : null
}

export default resolveNotePath
