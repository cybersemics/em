import State from '../@types/State'
import { registerActionMetadata } from '../util/actionMetadata.registry'

/** Forces content editable to update inner html if html has not changed. Optionally sets the cursor offset that the caret is placed at on the forced render, by useEditMode in a thought or by Note in a path-based or inherited note. */
const editableRender = (state: State, { cursorOffset }: { cursorOffset?: number } = {}) => ({
  ...state,
  editableNonce: state.editableNonce + 1,
  ...(cursorOffset != null ? { cursorOffset } : null),
})

export default editableRender

// Register this action's metadata
registerActionMetadata('editableRender', {
  undoable: false,
})
