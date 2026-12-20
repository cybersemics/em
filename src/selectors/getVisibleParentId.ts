import State from '../@types/State'
import ThoughtId from '../@types/ThoughtId'
import isUnarchivedAttribute from '../util/isUnarchivedAttribute'
import getThoughtById from './getThoughtById'

/** Return the next parent on a context path, null for a hidden or deleted path, or undefined for a missing link. */
const getVisibleParentId = (state: State, id: ThoughtId, used?: Set<ThoughtId>): ThoughtId | null | undefined => {
  const thought = getThoughtById(state, id)
  if (thought) return !state.showHiddenThoughts && isUnarchivedAttribute(thought) ? null : thought.parentId

  const link = state.contextParents[id]
  if (link === undefined) return undefined
  used?.add(id)
  return link === null || (link.hidden && !state.showHiddenThoughts) ? null : link.parentId
}

export default getVisibleParentId
