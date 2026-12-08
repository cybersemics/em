import Command from '../@types/Command'
import Dispatch from '../@types/Dispatch'
import State from '../@types/State'
import { addMulticursorActionCreator as addMulticursor } from '../actions/addMulticursor'
import { cursorUpActionCreator as cursorUp } from '../actions/cursorUp'
import { removeMulticursorActionCreator as removeMulticursor } from '../actions/removeMulticursor'
import { setCursorActionCreator as setCursor } from '../actions/setCursor'
import CursorUpIcon from '../components/icons/CursorUp'
import * as selection from '../device/selection'
import attributeEquals from '../selectors/attributeEquals'
import documentSort from '../selectors/documentSort'
import { getChildrenSorted } from '../selectors/getChildren'
import getRootPath from '../selectors/getRootPath'
import hasMulticursor from '../selectors/hasMulticursor'
import isMulticursorPath from '../selectors/isMulticursorPath'
import isTableCol2 from '../selectors/isTableCol2'
import prevSibling from '../selectors/prevSibling'
import prevTableCousin from '../selectors/prevTableCousin'
import rootedParentOf from '../selectors/rootedParentOf'
import thoughtCursor from '../selectors/thoughtCursor'
import appendToPath from '../util/appendToPath'
import head from '../util/head'
import isRoot from '../util/isRoot'
import parentOf from '../util/parentOf'
import throttleByAnimationFrame from '../util/throttleByAnimationFrame'

const cursorUpCommand = {
  id: 'cursorUp',
  label: 'Cursor Up' as const,
  longDescription: (
    <>
      <p>Move the cursor to the previous thought at the same level.</p>
      <p>Use Cursor Up to walk through siblings — items in a list, days in a week — without changing depth.</p>
      <p>Hold shift while pressing Up to extend the selection through neighbouring thoughts.</p>
    </>
  ),
  keyboard: [{ key: 'ArrowUp' }, { key: 'ArrowUp', shift: true }],
  hideFromHelp: true,
  multicursor: false,
  svg: CursorUpIcon,
  canExecute: state => {
    const cursor = thoughtCursor(state)

    if (!cursor) return true

    // use default browser behavior in prose mode
    const parentId = head(rootedParentOf(state, cursor))
    const isProseView = attributeEquals(state, parentId, '=view', 'Prose')
    const isProseMode = isProseView && selection.offset()! > 0
    if (isProseMode) return false

    // use default browser if selection is on the second or greater line of a multi-line editable
    return selection.isOnFirstLine()
  },
  exec: throttleByAnimationFrame((dispatch: Dispatch, getState: () => State, e: KeyboardEvent) => {
    if (e.shiftKey) {
      const state = getState()
      // With the caret in a note, the selection is extended from the thought the note belongs to.
      const cursor = thoughtCursor(state)
      const isMulticursorEmpty = !hasMulticursor(state)
      const isCurrentCursorMulticursor = cursor && isMulticursorPath(state, cursor)

      const path = cursor || getRootPath(state)
      const pathParent = rootedParentOf(state, path)

      const prevThought = cursor
        ? // if cursor exists, get the previous sibling
          prevSibling(state, cursor)
        : // otherwise, get the last thought in the root context
          getChildrenSorted(state, head(getRootPath(state))).slice(-1)[0]

      const prevPath =
        // in the second column of a table view, extend to the previous thought at the same depth (the previous cousin), crossing col1 row boundaries instead of falling through to the col1 parent
        cursor && isTableCol2(state, cursor)
          ? prevTableCousin(state, cursor)
          : prevThought
            ? // non-first child path
              appendToPath(parentOf(path), prevThought.id)
            : // when the cursor is on the first child in a context, move up a level
              !isRoot(pathParent)
              ? pathParent
              : null

      // if there is no previous path, do nothing
      if (!prevPath) return

      const isPrevPathMulticursor = prevPath && isMulticursorPath(state, prevPath)

      dispatch([
        // Update the multicursor before moving the cursor, since setCursor computes state.expanded and a
        // selected thought must not expand its own children.
        // https://github.com/cybersemics/em/issues/4738
        dispatch => {
          // New multicursor set
          if (isMulticursorEmpty) {
            // Add the current cursor to the multicursor, if it exists
            if (cursor) {
              dispatch(addMulticursor({ path: cursor }))
            }

            // Add the previous cursor to the multicursor, if it exists
            if (prevPath) {
              dispatch(addMulticursor({ path: prevPath, clearOtherDepths: true }))
            }

            return
          }

          // Extend the multicursor set to the previous cursor
          if (isCurrentCursorMulticursor && !isPrevPathMulticursor && prevPath) {
            dispatch(addMulticursor({ path: prevPath, clearOtherDepths: true }))
            return
          }

          // Remove the previous cursor from the multicursor set
          if (isCurrentCursorMulticursor && isPrevPathMulticursor && cursor) {
            dispatch(removeMulticursor({ path: cursor }))
            return
          }
        },
        setCursor({ path: prevPath, preserveMulticursor: true }),
      ])

      requestAnimationFrame(() => {
        selection.clear()
      })
    } else {
      const state = getState()
      const firstPath = hasMulticursor(state) ? documentSort(state, Object.values(state.multicursors))[0] : null

      // when a multiselect is active, collapse it and move the cursor to the first selected thought in document order
      dispatch(firstPath ? setCursor({ path: firstPath }) : cursorUp())
    }
  }),
} satisfies Command

export default cursorUpCommand
