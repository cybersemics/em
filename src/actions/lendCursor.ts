import _ from 'lodash'
import Path from '../@types/Path'
import State from '../@types/State'
import Thunk from '../@types/Thunk'
import { registerActionMetadata } from '../util/actionMetadata.registry'

/**
 * Moves the cursor without the side effects of setCursor: it expands nothing, resets nothing, and is not recorded in the undo history. executeCommand uses it to lend the cursor of a note to the thought the note belongs to while a command runs, so that the command acts on the thought, as it does when the caret is on the thought, and to give it back to the note afterwards if the command did not move it (#5491).
 */
const lendCursor = (state: State, { path }: { path: Path }): State => ({ ...state, cursor: path })

/** Action-creator for lendCursor. */
export const lendCursorActionCreator =
  (payload: Parameters<typeof lendCursor>[1]): Thunk =>
  dispatch =>
    dispatch({ type: 'lendCursor', ...payload })

export default _.curryRight(lendCursor)

registerActionMetadata('lendCursor', {
  undoable: false,
  isNavigation: true,
})
