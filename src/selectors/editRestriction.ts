import State from '../@types/State'
import ThoughtId from '../@types/ThoughtId'
import findDescendant from './findDescendant'

/** Returns how to describe a thought whose value cannot be changed because of its =readonly or =uneditable attribute, or null if the value can be changed. */
const editRestriction = (state: State, id: ThoughtId): 'read-only' | 'uneditable' | null =>
  findDescendant(state, id, '=readonly') ? 'read-only' : findDescendant(state, id, '=uneditable') ? 'uneditable' : null

export default editRestriction
