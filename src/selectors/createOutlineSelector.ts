import Path from '../@types/Path'
import State from '../@types/State'
import ThoughtId from '../@types/ThoughtId'
import appendToPath, { appendToPathMemo } from '../util/appendToPath'
import equalPath from '../util/equalPath'
import hashPath from '../util/hashPath'
import head from '../util/head'
import isRoot from '../util/isRoot'
import calculateAutofocus from './calculateAutofocus'
import childIdsToThoughts from './childIdsToThoughts'
import { childrenFilterPredicate, getAllChildrenAsThoughts, getChildrenRanked } from './getChildren'
import getContextVisibility from './getContextVisibility'
import getContexts from './getContexts'
import getContextsSortedAndRanked from './getContextsSortedAndRanked'
import getThoughtById from './getThoughtById'
import isContextViewActive from './isContextViewActive'
import simplifyPath from './simplifyPath'

/** Wait for confirmed visibility before pulling matches for a context's parent. */
const getConfirmedContexts = (state: State, value: string) => {
  const ids = getContexts(state, value).filter(id => getContextVisibility(state, id) === true)
  return childIdsToThoughts(state, ids)
}

/** Prepare a selector for one level of the expanded outline. Only rendering needs sorted rows and pending contexts. */
const createOutlineSelector = (state: State, mode: 'render' | 'pull') => {
  const getAutofocus = calculateAutofocus(state)
  const getChildren = mode === 'render' ? getChildrenRanked : getAllChildrenAsThoughts
  const getOccurrences = mode === 'render' ? getContextsSortedAndRanked : getConfirmedContexts
  const append = mode === 'render' ? appendToPathMemo : appendToPath

  return (path: Path, contextId?: ThoughtId) => {
    if (!isRoot(path) && !state.expanded[hashPath(path)] && !equalPath(state.expandHoverDownPath, path)) return

    const thought = getThoughtById(state, head(path))
    if (!thought) return
    const simplePath = simplifyPath(state, path)
    const contextViewActive = isContextViewActive(state, path)
    const children = contextViewActive
      ? getOccurrences(state, thought.value)
      : getChildren(state, contextId || thought.id)
    const filteredChildren = children.filter(childrenFilterPredicate(state, simplePath))
    // NoOtherContexts replaces the only row and its entire subtree.
    if (!filteredChildren.length || (contextViewActive && filteredChildren.length === 1)) return

    const rows = filteredChildren.map(occurrence => {
      // In Context View a/~m/b displays b but expands b/m. Normalized siblings can share b and have different children.
      const child = contextViewActive ? getThoughtById(state, occurrence.parentId) : occurrence
      // Keep pending occurrences in place for sibling indices and ordered bullets.
      if (!child) return { occurrence }
      const childPath = append(path, child.id)
      return {
        occurrence,
        child,
        childPath,
        autofocus: getAutofocus(childPath),
        contextId: contextViewActive ? occurrence.id : undefined,
      }
    })
    return { simplePath, contextViewActive, rows }
  }
}

export default createOutlineSelector
