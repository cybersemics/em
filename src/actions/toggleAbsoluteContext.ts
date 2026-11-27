import State from '../@types/State'
import Thunk from '../@types/Thunk'
import { ABSOLUTE_TOKEN, HOME_TOKEN } from '../constants'
import getThoughtById from '../selectors/getThoughtById'
import { registerActionMetadata } from '../util/actionMetadata.registry'
import head from '../util/head'
import isHome from '../util/isHome'
import reducerFlow from '../util/reducerFlow'
import setCursor from './setCursor'

/** Toggles the root between the home context and the absolute context. Entering the absolute context saves the cursor and clears it, along with the keyboard. Leaving restores the saved cursor, unless its thought has since been deleted or moved into the absolute context, or restoreCursor is false. The cursor history belongs to the root it was made in, so it is cleared either way. */
const toggleAbsoluteContext = (state: State, { restoreCursor = true }: { restoreCursor?: boolean } = {}): State => {
  if (isHome(state.rootContext)) {
    return reducerFlow([
      state => ({ ...state, rootContext: [ABSOLUTE_TOKEN], cursorBeforeQuickAdd: state.cursor, cursorHistory: [] }),
      // setCursor recalculates expanded from the new root
      setCursor({ path: null, isKeyboardOpen: false }),
    ])(state)
  }

  const cursor = restoreCursor ? state.cursorBeforeQuickAdd : null
  // Restoring a cursor that has been moved into the absolute context, e.g. a favorite dropped into Quick Add, would
  // switch the root straight back, since the root follows the cursor (see setCursor).
  const isRestorable =
    !!cursor && !!getThoughtById(state, head(cursor)) && getThoughtById(state, cursor[0])?.parentId === HOME_TOKEN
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
