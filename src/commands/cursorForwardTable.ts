import Command from '../@types/Command'
import { cursorForwardActionCreator as cursorForward } from '../actions/cursorForward'
import CursorForwardIcon from '../components/icons/CursorForwardIcon'
import * as selection from '../device/selection'
import attributeEquals from '../selectors/attributeEquals'
import { firstVisibleChild } from '../selectors/getChildren'
import rootedParentOf from '../selectors/rootedParentOf'
import simplifyPath from '../selectors/simplifyPath'
import editingValueStore from '../stores/editingValueStore'
import heldKeysStore from '../stores/heldKeysStore'
import head from '../util/head'
import headValue from '../util/headValue'

/** Moves the cursor from a table column-one thought to its first child (column two) when ArrowRight is pressed with the caret at the end of the thought. Otherwise permits the default browser caret movement within the thought. */
const cursorForwardTableCommand = {
  id: 'cursorForwardTable',
  label: 'Cursor Forward (Table Column)' as const,
  description: 'In table view, move the cursor from a column-one thought to its column-two child.',
  keyboard: { key: 'ArrowRight' },
  hideFromHelp: true,
  multicursor: false,
  svg: CursorForwardIcon,
  canExecute: state => {
    const { cursor } = state
    if (!cursor) return false

    // only applies to column-one thoughts, i.e. thoughts whose parent has =view/Table
    const isTableCol1 = attributeEquals(state, head(rootedParentOf(state, cursor)), '=view', 'Table')
    if (!isTableCol1) return false

    // only when the caret is collapsed at the end of the thought
    if (!selection.isThought() || !selection.isCollapsed()) return false
    // use the live value, since an edit that is still pending is not in Redux yet
    const value = editingValueStore.getState() ?? headValue(state, cursor)
    if (selection.offsetThought() !== (value?.length ?? 0)) return false

    // only when there is a column-two child to move into
    return !!firstVisibleChild(state, head(simplifyPath(state, cursor)))
  },
  exec: (dispatch, getState, e, { type }) => {
    const event = e as KeyboardEvent
    // require a discrete keypress to cross the column boundary; ignore auto-repeat while the key is held down
    if (type === 'keyboard' && event.repeat) return

    dispatch(cursorForward())

    // suppress auto-repeat of this key until it is released so that holding it does not race the caret through the child thought
    if (type === 'keyboard') heldKeysStore.update({ arrowKeyBoundaryCross: event.key })
  },
} satisfies Command

export default cursorForwardTableCommand
