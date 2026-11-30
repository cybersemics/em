import State from '../@types/State'
import isUndoEnabled from '../selectors/isUndoEnabled'
import unsavedWhitespaceCaret from './unsavedWhitespaceCaret'

/** Returns true if Undo has something to do: a step in the undo history, or whitespace typed at either end of the cursor's editable that was never saved, which Undo discards first. The second can be all there is, such as after a reload (#6347). Not a selector, since it reads the editable and editableSyncStore. */
const canUndo = (state: State): boolean => isUndoEnabled(state) || !!unsavedWhitespaceCaret(state)

export default canUndo
