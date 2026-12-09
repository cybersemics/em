import Command from '../@types/Command'
import addAllMulticursorReducer, {
  addAllMulticursorActionCreator as addAllMulticursor,
} from '../actions/addAllMulticursor'
import { clearMulticursorsActionCreator as clearMulticursors } from '../actions/clearMulticursors'
import * as selection from '../device/selection'
import hasMulticursor from '../selectors/hasMulticursor'
import isAllSelected from '../selectors/isAllSelected'
import isMultiEditing from '../selectors/isMultiEditing'
import isCommandKey from '../util/isCommandKey'
import isDocumentEditable from '../util/isDocumentEditable'

const selectAllCommand = {
  id: 'selectAll',
  label: 'Select All' as const,
  labelInverse: 'Deselect All',
  description: 'Selects all thoughts at the current level. May reduce wrist strain.',
  descriptionInverse: 'Deselects all thoughts at the current level.',
  gesture: 'ldr',
  // meta + alt + a is the default keyboard shortcut and always works.
  // meta + a is conditionally active when multicursor is active
  keyboard: [
    { key: 'a', meta: true, alt: true },
    { key: 'a', meta: true },
  ],
  multicursor: false,
  isActive: isAllSelected,
  // Allow chaining Select All into multicursor commands without lifting the finger.
  // Unfortunately categorize is a special case since it has multicursor: false but can still handle multicursor in the action.
  // New Thought (above) is excluded so that its chained gesture, which collapses into the same swipes as Swap Parent's (←↓→↑←), runs Select All + Swap Parent (#5874).
  isChainable: command =>
    !!command.gesture &&
    command.id !== 'clearThought' &&
    command.id !== 'newThoughtAbove' &&
    (!!command.multicursor || command.id === 'categorize'),
  // The chained command runs on every sibling.
  chainedState: addAllMulticursorReducer,
  // Deselect once the chained command has run on every sibling (#4136).
  afterChain: dispatch => dispatch(clearMulticursors()),
  canExecute: state => {
    if (!isDocumentEditable()) {
      return false
    }

    // The shortcut matcher accepts Meta on every platform and uses Ctrl as the command key off Mac.
    // Plain Meta/Ctrl + A requires an active multicursor. The Alt variant always works.
    const e = window.event as KeyboardEvent
    if (e && e.key === 'a' && (e.metaKey || isCommandKey(e)) && !e.altKey) {
      // While a multiselection is being edited (see Clear Thought), Cmd/Ctrl + A must select the text of the thought
      // being edited, as it does when editing a single thought, rather than re-selecting the thoughts. The explicit
      // Cmd/Ctrl + Option + A shortcut still selects the thoughts. (#4519)
      return hasMulticursor(state) && !isMultiEditing(state)
    }

    return true
  },
  exec: (dispatch, getState) => {
    const state = getState()

    // A multiselection that is already being edited (Clear Thought) holds the caret on purpose. Clearing it would blur
    // the thought being edited, closing the keyboard and exiting the cleared state (see onBlur in Editable).
    const isEdited = isMultiEditing(state)

    // Toggle between Select All and Deselect All
    // i.e. If all thoughts at the current level are selected, clear the multicursor instead.
    // This applies while the multiselection is being edited too, on every platform. The caret is left in the cursor
    // thought (see below), so the thought being edited stays in edit mode after the others are deselected.
    const isDeselectAll = isAllSelected(state)

    dispatch(isDeselectAll ? clearMulticursors() : addAllMulticursor())

    // An ordinary multiselection leaves the caret outside any editable, which is how isMultiEditing tells it apart from
    // a multiselection that is being edited (Clear Thought). Otherwise the caret left behind in the cursor thought makes
    // the selection look edited, and the selection that Copy Cursor saves and restores around the clipboard write
    // re-focuses the editable, rendering a faux caret on every selected thought (#5108). Shift + ArrowUp/ArrowDown takes
    // the caret out of the multiselection the same way (see cursorUp).
    if (!isDeselectAll && !isEdited) selection.clear()
  },
} satisfies Command

export default selectAllCommand
