import State from '../@types/State'
import Thunk from '../@types/Thunk'
import { ABSOLUTE_TOKEN, HOME_TOKEN } from '../constants'
import getThoughtById from '../selectors/getThoughtById'
import { registerActionMetadata } from '../util/actionMetadata.registry'
import head from '../util/head'
import isHome from '../util/isHome'
import reducerFlow from '../util/reducerFlow'
import setCursor from './setCursor'

/** Toggles the root between the home context and the absolute context. Entering the absolute context saves the cursor and clears it, along with the cursor history and the keyboard. Leaving restores the saved cursor, unless its thought has been deleted since or restoreCursor is false. */
const toggleAbsoluteContext = (state: State, { restoreCursor = true }: { restoreCursor?: boolean } = {}): State => {
  if (isHome(state.rootContext)) {
    return reducerFlow([
      state => ({ ...state, rootContext: [ABSOLUTE_TOKEN], cursorBeforeQuickAdd: state.cursor }),
      // setCursor recalculates expanded from the new root
      setCursor({ path: null, cursorHistoryClear: true, isKeyboardOpen: false }),
    ])(state)
  }

  const cursor = restoreCursor ? state.cursorBeforeQuickAdd : null
  return reducerFlow([
    state => ({ ...state, rootContext: [HOME_TOKEN], cursorBeforeQuickAdd: null }),
    setCursor({ path: cursor && getThoughtById(state, head(cursor)) ? cursor : null, cursorHistoryClear: true }),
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
