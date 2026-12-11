import State from '../@types/State'
import ThoughtId from '../@types/ThoughtId'
import thoughtToContext from '../selectors/thoughtToContext'
import isAttribute from '../util/isAttribute'

/** Returns true if the thought is not a meta attribute descendant, unless showHiddenThoughts is on. A context whose ancestors are not loaded may or may not be a meta attribute descendant, so it is counted as visible; excluding it would miss valid, visible contexts. ThoughtAnnotation pulls the ancestors of such contexts when it shows a superscript, so that they can be resolved here. */
const isVisibleContext = (state: State, id: ThoughtId) => {
  const context = thoughtToContext(state, id)
  return state.showHiddenThoughts || !context.some(id => isAttribute(id) && id !== '=archive')
}

export default isVisibleContext
