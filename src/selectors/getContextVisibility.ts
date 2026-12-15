import State from '../@types/State'
import ThoughtId from '../@types/ThoughtId'
import { EM_TOKEN, MAX_DEPTH, ROOT_CONTEXTS } from '../constants'
import isAttribute from '../util/isAttribute'
import getThoughtById from './getThoughtById'

/** Returns visibility with hidden thoughts off, or the first missing id needed to decide it. */
const getContextVisibility = (state: State, id: ThoughtId, used?: Set<ThoughtId>): boolean | ThoughtId => {
  // Keep ordinary paths allocation-free. Start tracking cycles only on unusually long walks.
  let depth = 0
  let seen: Set<ThoughtId> | undefined
  while (!ROOT_CONTEXTS.includes(id) && id !== EM_TOKEN) {
    if (++depth > MAX_DEPTH) {
      seen ??= new Set()
      if (seen.has(id)) return false
      seen.add(id)
    }
    const thought = getThoughtById(state, id)
    if (!thought) {
      const parent = state.contextParents[id]
      if (parent === undefined) return id
      used?.add(id)
      if (parent === null) return false
      id = parent
      continue
    }
    if (thought.value.startsWith('=') && isAttribute(thought.value) && thought.value !== '=archive') return false
    id = thought.parentId
  }
  return true
}

export default getContextVisibility
