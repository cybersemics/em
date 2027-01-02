import Path from '../@types/Path'
import State from '../@types/State'
import head from '../util/head'
import { firstVisibleChild } from './getChildren'
import resolveNoteKey from './resolveNoteKey'

/** Gets the text of a thought's first note, i.e. the first visible child of its own =note, which Sort by Note sorts by. Returns null if the thought does not have a note. */
const noteValue = (state: State, path: Path) => {
  const { noteId } = resolveNoteKey(state, head(path))
  return noteId ? (firstVisibleChild(state, noteId)?.value ?? null) : null
}

export default noteValue
