import State from '../@types/State'
import ThoughtId from '../@types/ThoughtId'
import simplifyPath from '../selectors/simplifyPath'
import head from '../util/head'

/** Returns true if the cursor is on the given thought, wherever the thought is displayed, e.g. in the context view of another thought. */
const isCursorThought = (state: State, id: ThoughtId) =>
  !!state.cursor && head(simplifyPath(state, state.cursor)) === id

export default isCursorThought
