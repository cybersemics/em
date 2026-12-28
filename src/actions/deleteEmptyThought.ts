import State from '../@types/State'
import Thunk from '../@types/Thunk'
import deleteThought from '../actions/deleteThought'
import deleteThoughtWithCursor from '../actions/deleteThoughtWithCursor'
import editThought from '../actions/editThought'
import moveThought from '../actions/moveThought'
import setCursor from '../actions/setCursor'
import getTextContentFromHTML from '../device/getTextContentFromHTML'
import editRestriction from '../selectors/editRestriction'
import { findAnyChild, getChildrenRanked, hasChildren, isVisible } from '../selectors/getChildren'
import getNextRank from '../selectors/getNextRank'
import getThoughtBefore from '../selectors/getThoughtBefore'
import getThoughtById from '../selectors/getThoughtById'
import isContextViewActive from '../selectors/isContextViewActive'
import prevSibling from '../selectors/prevSibling'
import rootedParentOf from '../selectors/rootedParentOf'
import simplifyPath from '../selectors/simplifyPath'
import { registerActionMetadata } from '../util/actionMetadata.registry'
import appendToPath from '../util/appendToPath'
import ellipsize from '../util/ellipsize'
import head from '../util/head'
import headValue from '../util/headValue'
import isDivider from '../util/isDivider'
import isThoughtArchived from '../util/isThoughtArchived'
import parentOf from '../util/parentOf'
import reducerFlow from '../util/reducerFlow'
import alert, { alertActionCreator } from './alert'
import archiveThought from './archiveThought'
import updateCursorAfterDelete from './updateCursorAfterDelete'

/** Deletes an empty thought or merges two siblings if deleting from the beginning of a thought. */
const deleteEmptyThought = (state: State): State => {
  const { cursor, isKeyboardOpen } = state

  if (!cursor) return state

  const cursorThought = getThoughtById(state, head(cursor))
  if (!cursorThought) return state

  const { value } = cursorThought

  const showContexts = isContextViewActive(state, rootedParentOf(state, cursor))
  const simplePath = simplifyPath(state, cursor)
  const allChildren = getChildrenRanked(state, head(cursor))
  // Hidden children are still hidden when Show Hidden Thoughts displays them, so that deleting an empty thought does not depend on that setting (#6519).
  const hasOnlyHiddenChildren = allChildren.every(child => !isVisible(state, child))
  const isEmpty = headValue(state, cursor) === '' || state.cursorCleared

  // delete an empty thought with no children
  // or delete an empty context with an only-child and no grandchildren
  // e.g. delete a/m~/_ if ABS/_ has no other children (besides m) and ABS/_/m has no children
  if (
    (isEmpty || isDivider(value)) &&
    (showContexts ? allChildren.length === 1 && !hasChildren(state, allChildren[0].id) : allChildren.length === 0)
  ) {
    return deleteThoughtWithCursor(state)
  }
  // archive an empty thought with only hidden children
  else if (isEmpty && hasOnlyHiddenChildren) {
    const statePrev = state

    return reducerFlow([
      // archive all children
      // if a child is already archived, move it to the parent
      // https://github.com/cybersemics/em/issues/864
      // https://github.com/cybersemics/em/issues/1282
      // Note: Move the achieved child up a level all at once in the next step.
      // Do not alert, since the deleted thought is empty and its hidden children are not something the user deleted (#3491, #5883).
      ...allChildren.map(child => {
        return !isThoughtArchived(state, [...cursor, child.id])
          ? archiveThought({ path: [...cursor, child.id], showAlert: false })
          : null
      }),
      // move the child archive up a level so it does not get permanently deleted
      state => {
        const childArchive = findAnyChild(state, head(cursor), child => child.value === '=archive')
        return childArchive
          ? moveThought(state, {
              oldPath: [...cursor, childArchive.id],
              newPath: [...parentOf(cursor), childArchive.id],
              newRank: childArchive.rank,
            })
          : state
      },
      // permanently delete the empty thought
      deleteThought({
        pathParent: parentOf(cursor),
        thoughtId: head(cursor),
      }),
      state => updateCursorAfterDelete(state, statePrev),
    ])(state)
  }
  // delete from beginning and merge with previous sibling
  else if (!showContexts) {
    const { value, splitSource } = cursorThought
    const prev = prevSibling(state, cursor)

    // only if there is a previous sibling
    if (prev) {
      // merging changes the value of the previous sibling, so it is not allowed if the previous sibling cannot be edited
      const prevRestriction = editRestriction(state, prev.id)
      if (prevRestriction) {
        return alert(state, {
          value: `"${ellipsize(prev.value)}" is ${prevRestriction} so "${ellipsize(value)}" cannot be merged into it.`,
        })
      }

      // if splitSource equals prev sibling thought id, then add an intervening space to preserve the original space while splitting from the source thought
      const valueNew = splitSource === prev.id ? prev.value + ' ' + value : prev.value + value
      const pathPrevNew = appendToPath(parentOf(simplePath), prev.id)

      return reducerFlow([
        // change first thought value to concatenated value
        editThought({
          oldValue: prev.value,
          newValue: valueNew,
          path: pathPrevNew,
        }),

        // merge children
        ...allChildren.map(
          (child, i) => (state: State) =>
            moveThought(state, {
              oldPath: appendToPath(simplePath, child.id),
              newPath: appendToPath(pathPrevNew, child.id),
              newRank: getNextRank(state, head(pathPrevNew)) + i,
            }),
        ),

        // delete second thought
        deleteThought({
          pathParent: rootedParentOf(state, cursor),
          thoughtId: head(simplePath),
        }),

        // move the cursor to the new thought at the correct offset
        setCursor({
          path: pathPrevNew,
          offset: getTextContentFromHTML(prev.value).length,
          isKeyboardOpen,
        }),
      ])(state)
    }
  }

  return state
}

/** Action-creator for deleteEmptyThought. */
export const deleteEmptyThoughtActionCreator: Thunk = (dispatch, getState) => {
  const state = getState()
  const { cursor } = state
  if (!cursor) return

  const simplePath = simplifyPath(state, cursor)
  const prevThought = getThoughtBefore(state, simplePath)
  const restriction = editRestriction(state, head(cursor))

  if (prevThought && restriction) {
    dispatch(
      alertActionCreator(
        `"${ellipsize(headValue(state, cursor) ?? 'MISSING_THOUGHT')}" is ${restriction} and cannot be merged.`,
      ),
    )
    return
  }

  dispatch({ type: 'deleteEmptyThought' })
}

export default deleteEmptyThought

// Register this action's metadata
registerActionMetadata('deleteEmptyThought', {
  undoable: true,
})
