import _ from 'lodash'
import State from '../@types/State'
import Thunk from '../@types/Thunk'
import getSelectionSiblingPaths from '../selectors/getSelectionSiblingPaths'
import { registerActionMetadata } from '../util/actionMetadata.registry'
import reducerFlow from '../util/reducerFlow'
import addMulticursor from './addMulticursor'

/** Adds all siblings of the selected thoughts to the multicursor set, or all siblings of the cursor (or all root thoughts) if no thoughts are selected. */
const addAllMulticursor = (state: State): State => {
  // All paths share a depth, so clear other depths once for the entire selection.
  const addMulticursorSteps = getSelectionSiblingPaths(state).map((path, index) =>
    addMulticursor({ path, clearOtherDepths: index === 0 }),
  )

  return reducerFlow(addMulticursorSteps)(state)
}

/** Action-creator for addAllMulticursor. */
export const addAllMulticursorActionCreator = (): Thunk => dispatch => dispatch({ type: 'addAllMulticursor' })

export default _.curryRight(addAllMulticursor)

// Register this action's metadata
registerActionMetadata('addAllMulticursor', {
  // needs to be undoable for chained commands
  undoable: true,
})
