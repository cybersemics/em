import { Dispatch } from 'redux'
import Command from '../@types/Command'
import MoveCursorForwardIcon from '../components/icons/MoveCursorForwardIcon'
import attributeEquals from '../selectors/attributeEquals'
import { getAllChildren } from '../selectors/getChildren'
import prevSibling from '../selectors/prevSibling'
import rootedParentOf from '../selectors/rootedParentOf'
import simplifyPath from '../selectors/simplifyPath'
import head from '../util/head'
import isDocumentEditable from '../util/isDocumentEditable'

interface CursorDown {
  type: 'cursorDown'
}

interface NewThought {
  type: 'newThought'
  insertNewSubthought: boolean
  undoLabel: string
}

interface Indent {
  type: 'indent'
  undoLabel: string
}

const moveCursorForward = {
  id: 'moveCursorForward',
  label: 'Move Cursor Forward' as const,
  description: 'Move the current thought to the end of the previous thought or to next column in table view.',
  keyboard: { key: 'Tab' },
  multicursor: {
    filter: 'prefer-ancestor',
  },
  preventDefault: true,
  svg: MoveCursorForwardIcon,
  canExecute: state =>
    isDocumentEditable() &&
    !!state.cursor &&
    Object.values(state.multicursors).every(cursor => {
      const path = simplifyPath(state, cursor)
      const parentId = head(rootedParentOf(state, path))
      const isTable = attributeEquals(state, parentId, '=view', 'Table')
      return isDocumentEditable() && (isTable || !!prevSibling(state, cursor))
    }),
  exec: (dispatch: Dispatch<CursorDown | NewThought | Indent>, getState) => {
    const state = getState()
    const { cursor } = state
    if (!cursor) return

    const path = simplifyPath(state, cursor)
    const parentId = head(rootedParentOf(state, path))
    const isTable = attributeEquals(state, parentId, '=view', 'Table')
    const hasChildren = getAllChildren(state, head(path)).length > 0

    dispatch(
      isTable
        ? // special case for table
          hasChildren
          ? // if column 2 exists, move cursor to column 2
            { type: 'cursorDown' }
          : // otherwise, create a new subthought
            { type: 'newThought', insertNewSubthought: true, undoLabel: 'New Subthought' }
        : // normal indent
          { type: 'indent', undoLabel: 'Indent' },
    )
  },
} satisfies Command

export default moveCursorForward
