import _ from 'lodash'
import Path from '../@types/Path'
import State from '../@types/State'
import hashPath from '../util/hashPath'
import getSiblingPaths from './getSiblingPaths'
import rootedParentOf from './rootedParentOf'

/** Gets the paths of the selected thoughts and all their siblings, or the cursor's siblings when no thoughts are selected. The cursor is ignored when thoughts are selected, since it can be on a different level. */
const getSelectionSiblingPaths = (state: State): Path[] => {
  const selectedPaths = Object.values(state.multicursors)
  if (selectedPaths.length === 0) return getSiblingPaths(state)

  // A selection normally has a single depth. If it does not, the last thought added determines it, as in addMulticursor.
  const depth = selectedPaths.at(-1)!.length

  // Selected thoughts at the same depth can have different parents, so get the siblings once per parent.
  return _.uniqBy(
    selectedPaths.filter(path => path.length === depth),
    path => hashPath(rootedParentOf(state, path)),
  ).flatMap(path => getSiblingPaths(state, path))
}

export default getSelectionSiblingPaths
