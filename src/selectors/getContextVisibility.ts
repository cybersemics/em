import State from '../@types/State'
import ThoughtId from '../@types/ThoughtId'
import { EM_TOKEN, MAX_DEPTH, ROOT_CONTEXTS } from '../constants'
import getVisibleParentId from './getVisibleParentId'

/** Returns visibility, or the first missing id needed to decide it. */
const getContextVisibility = (
  state: State,
  id: ThoughtId,
  options?: {
    /** Buffered links to keep during the next prune. */
    used?: Set<ThoughtId>
    /** Visibility decisions on which a completed count depends. */
    parents?: Map<ThoughtId, ThoughtId | null>
  },
): boolean | ThoughtId => {
  // Keep ordinary paths allocation-free. Start tracking cycles only on unusually long walks.
  let depth = 0
  let seen: Set<ThoughtId> | undefined
  while (!ROOT_CONTEXTS.includes(id) && id !== EM_TOKEN) {
    if (++depth > MAX_DEPTH) {
      seen ??= new Set()
      if (seen.has(id)) return false
      seen.add(id)
    }
    const parentId = getVisibleParentId(state, id, options?.used)
    if (parentId === undefined) return id
    options?.parents?.set(id, parentId)
    if (parentId === null) return false
    id = parentId
  }
  return true
}

export default getContextVisibility
