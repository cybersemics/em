import Path from '../@types/Path'
import State from '../@types/State'
import appendToPath from '../util/appendToPath'
import head from '../util/head'
import parentOf from '../util/parentOf'
import { getChildrenSorted } from './getChildren'
import noteOwner from './noteOwner'

/** Returns the path of the note before (-1) or after (1) the given note among its thought's notes, or null if the given path is not a note or the note is its thought's first or last. */
const adjacentNotePath = (state: State, path: Path, direction: -1 | 1): Path | null => {
  if (!noteOwner(state, path)) return null
  const notes = getChildrenSorted(state, path[path.length - 2])
  const adjacent = notes[notes.findIndex(note => note.id === head(path)) + direction]
  return adjacent ? appendToPath(parentOf(path), adjacent.id) : null
}

export default adjacentNotePath
