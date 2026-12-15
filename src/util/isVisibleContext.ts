import State from '../@types/State'
import ThoughtId from '../@types/ThoughtId'
import getContextVisibility from '../selectors/getContextVisibility'

/** Keep unresolved contexts in Context View so they can render pending placeholders. */
const isVisibleContext = (state: State, id: ThoughtId) =>
  state.showHiddenThoughts || getContextVisibility(state, id) !== false

export default isVisibleContext
