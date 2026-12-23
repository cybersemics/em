import State from '../@types/State'
import hashPath from '../util/hashPath'
import getSelectionSiblingPaths from './getSelectionSiblingPaths'

/** Returns true if every thought that Select All would select is already selected, and nothing else is. */
const isAllSelected = (state: State): boolean => {
  const siblingPathHashes = getSelectionSiblingPaths(state).map(hashPath)
  const multicursorHashSet = new Set(Object.values(state.multicursors).map(hashPath))
  return (
    siblingPathHashes.length === multicursorHashSet.size &&
    siblingPathHashes.every(siblingPathHash => multicursorHashSet.has(siblingPathHash))
  )
}

export default isAllSelected
