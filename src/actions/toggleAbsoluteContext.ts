import State from '../@types/State'
import Thunk from '../@types/Thunk'
import { ABSOLUTE_TOKEN, HOME_TOKEN } from '../constants'
import getThoughtById from '../selectors/getThoughtById'
import pathExists from '../selectors/pathExists'
import thoughtCursor from '../selectors/thoughtCursor'
import { registerActionMetadata } from '../util/actionMetadata.registry'
import isHome from '../util/isHome'
import pathToContext from '../util/pathToContext'
import reducerFlow from '../util/reducerFlow'
import setCursor from './setCursor'

/** Toggles the root between the home context and the absolute context. Entering the absolute context saves the cursor and clears it, along with the keyboard. Leaving restores the saved cursor, unless its path no longer exists, it has been moved into the absolute context, or restoreCursor is false. The cursor history belongs to the root it was made in, so it is cleared either way. */
const toggleAbsoluteContext = (state: State, { restoreCursor = true }: { restoreCursor?: boolean } = {}): State => {
  if (isHome(state.rootContext)) {
    return reducerFlow([
      // With the caret in a note, the thought the note belongs to is restored, as on main (#5491).
      state => ({
        ...state,
        rootContext: [ABSOLUTE_TOKEN],
        cursorBeforeQuickAdd: thoughtCursor(state),
        cursorHistory: [],
      }),
      // setCursor recalculates expanded from the new root
      setCursor({ path: null, isKeyboardOpen: false }),
    ])(state)
  }

  const cursor = restoreCursor ? state.cursorBeforeQuickAdd : null
  // The saved cursor is restored only if its path still exists, since its thoughts can be deleted or moved by another
  // device while the absolute context is open. Restoring a cursor that has been moved into the absolute context, e.g. a
  // favorite dropped into Quick Add, would switch the root straight back, since the root follows the cursor (see
  // setCursor).
  const isRestorable =
    !!cursor &&
    // pathToContext throws on a missing thought
    cursor.every(id => getThoughtById(state, id)) &&
    !!pathExists(state, pathToContext(state, cursor)) &&
    getThoughtById(state, cursor[0])?.parentId !== ABSOLUTE_TOKEN
  return reducerFlow([
    state => ({ ...state, rootContext: [HOME_TOKEN], cursorBeforeQuickAdd: null, cursorHistory: [] }),
    setCursor({ path: isRestorable ? cursor : null }),
  ])(state)
}

/** Action-creator for toggleAbsoluteContext. */
export const toggleAbsoluteContextActionCreator =
  (payload?: Parameters<typeof toggleAbsoluteContext>[1]): Thunk =>
  dispatch =>
    dispatch({ type: 'toggleAbsoluteContext', ...payload })

export default toggleAbsoluteContext

// Register this action's metadata
registerActionMetadata('toggleAbsoluteContext', {
  undoable: true,
  isNavigation: true,
})
