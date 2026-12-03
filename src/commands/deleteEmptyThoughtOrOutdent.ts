import pluralize from 'pluralize'
import Command from '../@types/Command'
import State from '../@types/State'
import { alertActionCreator as alert } from '../actions/alert'
import { deleteEmptyThoughtActionCreator as deleteEmptyThought } from '../actions/deleteEmptyThought'
import { deleteThoughtWithCursorActionCreator as deleteThoughtWithCursor } from '../actions/deleteThoughtWithCursor'
import { outdentActionCreator as outdent } from '../actions/outdent'
import DeleteEmptyThoughtIcon from '../components/icons/DeleteEmptyThoughtIcon'
import * as selection from '../device/selection'
import { getChildren, getChildrenRanked } from '../selectors/getChildren'
import getThoughtBefore from '../selectors/getThoughtBefore'
import hasMulticursor from '../selectors/hasMulticursor'
import isMultiEditing from '../selectors/isMultiEditing'
import rootedParentOf from '../selectors/rootedParentOf'
import simplifyPath from '../selectors/simplifyPath'
import thoughtCursor from '../selectors/thoughtCursor'
import head from '../util/head'
import headValue from '../util/headValue'
import isDivider from '../util/isDivider'
import isDocumentEditable from '../util/isDocumentEditable'

/** Returns true if the cursor is on an empty though or divider that can be deleted. */
const canExecuteDeleteEmptyThought = (state: State): boolean => {
  const cursor = thoughtCursor(state)

  // isActive is not enough on its own, because there is a case where there is a selection object but no focusNode and we want to still execute the command
  if (!selection.isActive() && selection.isText()) return false

  // can't delete if there is no cursor, there is a selection range, the document is not editable, or the caret is not at the beginning of the thought
  if (!cursor || !isDocumentEditable() || selection.offset()! > 0 || !selection.isCollapsed()) return false

  const simplePath = simplifyPath(state, cursor)

  // can delete if the current thought is a divider
  if (isDivider(headValue(state, cursor))) return true

  const hasChildren = getChildrenRanked(state, head(simplePath)).length > 0
  const prevThought = getThoughtBefore(state, simplePath)
  const hasChildrenAndPrevDivider = prevThought && isDivider(prevThought.value) && hasChildren

  // delete if the browser selection as at the start of the thought (either deleting or merging if it has children)
  // do not merge if previous thought is a divider
  return !hasChildrenAndPrevDivider
}

/** A selector that returns true if the cursor is on an only child that can be outdented by the delete command. */
const canExecuteOutdent = (state: State): boolean => {
  const cursor = thoughtCursor(state)

  return (
    !!cursor &&
    (selection.isActive() || !selection.isText()) &&
    selection.offset() === 0 &&
    selection.isCollapsed() &&
    isDocumentEditable() &&
    headValue(state, cursor)?.length !== 0 &&
    getChildren(state, head(rootedParentOf(state, cursor))).length === 1
  )
}

/** A selector that returns true if either the cursor is on an empty thought that can be deleted, or is on an only child that can be outdented. */
const canExecute = (state: State): boolean =>
  canExecuteOutdent(state) ||
  canExecuteDeleteEmptyThought(state) ||
  // While a multiselection is being edited (clearThought keeps the multicursors alive so that typed edits mirror across
  // the selected thoughts), Backspace within the text must delete a character rather than the thoughts, so defer to
  // canExecuteDeleteEmptyThought above, which only allows the deletion at the start of the thought. The deletion is
  // then propagated to the other selected thoughts by the multicursor execution. (#4519)
  (hasMulticursor(state) && !isMultiEditing(state))

// eslint-disable-next-line jsdoc/require-jsdoc
const exec: Command['exec'] = (dispatch, getState) => {
  const state = getState()
  if (state.isMulticursorExecuting) {
    // Outdent an only child rather than deleting it, but only when it has somewhere to go. A thought at the root has
    // no parent to outdent out of, so it must be deleted for Select All + Backspace to clear the thoughtspace (#4008).
    const cursor = thoughtCursor(state)
    if (cursor && cursor.length > 1 && canExecuteOutdent(state)) {
      dispatch(outdent())
    } else {
      dispatch(deleteThoughtWithCursor())
    }
  } else if (state.cursorCleared) {
    dispatch(deleteEmptyThought)
  } else if (canExecuteOutdent(state)) {
    dispatch(outdent())
  } else {
    dispatch(deleteEmptyThought)
  }
}

const deleteEmptyThoughtOrOutdent = {
  id: 'deleteEmptyThoughtOrOutdent',
  label: 'Delete Empty Thought Or Outdent' as const,
  keyboard: [{ key: 'Backspace' }, { key: 'Backspace', shift: true }],
  hideFromHelp: true,
  multicursor: {
    preventSetCursor: true,
    reverse: true,
    clearMulticursor: true,
    onComplete(filteredCursors, dispatch) {
      dispatch(alert(`Deleted ${pluralize('thought', filteredCursors.length, true)}.`))
    },
  },
  svg: DeleteEmptyThoughtIcon,
  canExecute,
  exec,
} satisfies Command

export default deleteEmptyThoughtOrOutdent
