import State from '../@types/State'
import ThoughtId from '../@types/ThoughtId'
import thoughtToContext from '../selectors/thoughtToContext'
import isAttribute from '../util/isAttribute'

/** Returns true if the thought is not a meta attribute descendant, unless showHiddenThoughts is on. Only loaded ancestors are considered. ThoughtAnnotation checks for complete ancestry before including a context in the visible count. */
const isVisibleContext = (state: State, id: ThoughtId) => {
  const context = thoughtToContext(state, id)
  return state.showHiddenThoughts || !context.some(id => isAttribute(id) && id !== '=archive')
}

export default isVisibleContext
