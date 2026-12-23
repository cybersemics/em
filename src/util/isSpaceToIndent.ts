import State from '../@types/State'
import editingValueStore from '../stores/editingValueStore'

/** Returns true if Space indents the cursor thought rather than typing a space, i.e. the thought is empty. Uses the live value, which is that of the cursor thought even when the caret is in its note, where Space always types a space (#5969). */
const isSpaceToIndent = (state: State) => editingValueStore.getState() === '' && !state.noteFocus

export default isSpaceToIndent
