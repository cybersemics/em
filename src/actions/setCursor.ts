import _ from 'lodash'
import Index from '../@types/IndexType'
import Path from '../@types/Path'
import SimplePath from '../@types/SimplePath'
import State from '../@types/State'
import Thunk from '../@types/Thunk'
import TutorialChoice from '../@types/TutorialChoice'
import setTutorialStep from '../actions/tutorialStep'
import {
  ABSOLUTE_TOKEN,
  HOME_PATH,
  HOME_TOKEN,
  TUTORIAL2_STEP_CONTEXT_VIEW_SELECT,
  TUTORIAL_CONTEXT,
  TUTORIAL_STEP_AUTOEXPAND_EXPAND,
} from '../constants'
import chain from '../selectors/chain'
import expandThoughts from '../selectors/expandThoughts'
import getSetting from '../selectors/getSetting'
import getThoughtById from '../selectors/getThoughtById'
import simplifyPath from '../selectors/simplifyPath'
import editingValueStore from '../stores/editingValueStore'
import heldKeysStore from '../stores/heldKeysStore'
import { registerActionMetadata } from '../util/actionMetadata.registry'
import equalPath from '../util/equalPath'
import head from '../util/head'
import isRoot from '../util/isRoot'
import pathToContext from '../util/pathToContext'

/**
 * Sets the cursor on a thought. The cursor is represented as a Path, which is an array of thought IDs from the root to the thought. The root is represented by null, not by an empty array or [HOME_TOKEN].
 */
const setCursor = (
  state: State,
  {
    contextChain = [],
    cursorHistoryClear,
    cursorHistoryPop,
    isKeyboardOpen,
    noteFocus = false,
    noteOffset = null,
    offset,
    path,
    replaceContextViews,
    preserveMulticursor,
  }: {
    contextChain?: SimplePath[]
    cursorHistoryClear?: boolean
    cursorHistoryPop?: boolean
    isKeyboardOpen?: boolean | null
    noteFocus?: boolean
    noteOffset?: number | null
    offset?: number | null
    path: Path | null
    replaceContextViews?: Index<boolean>
    preserveMulticursor?: boolean
  },
): State => {
  // ✗ []
  // ✗ [HOME_TOKEN]
  if (path && (path.length === 0 || (path.length === 1 && path[0] === HOME_TOKEN))) {
    // log error instead of throwing since it can cause the pullQueue to enter an infinite loop
    console.error(
      new Error(
        `${JSON.stringify(pathToContext(state, path))} is not a valid cursor. The root node is represented by null.`,
      ),
    )
    return state
  }
  // ✗ [HOME_TOKEN, ...]
  else if (path && path[0] === HOME_TOKEN) {
    // log error instead of throwing since it can cause the pullQueue to enter an infinite loop
    console.error(
      new Error(
        `setCursor: Invalid Path ${JSON.stringify(pathToContext(state, path))}. Non-root Paths should omit "${HOME_TOKEN}".`,
      ),
    )
    return state
  }

  const simplePath = path ? simplifyPath(state, path) : HOME_PATH
  const thoughtsResolved = path && contextChain.length > 0 ? chain(state, contextChain, simplePath!) : path
  const thought = thoughtsResolved && getThoughtById(state, head(thoughtsResolved))

  // The root context follows the cursor, so that a thought in the other root context is rendered when it is navigated to, e.g. a thought in the home context opened from Recently Edited, Favorites, or Jump Back while in the absolute context (Quick Add).
  const cursorRootId = thoughtsResolved ? getThoughtById(state, thoughtsResolved[0])?.parentId : undefined
  const rootContext =
    cursorRootId && isRoot([cursorRootId]) && cursorRootId !== state.rootContext[0] ? [cursorRootId] : state.rootContext

  // sync replaceContextViews with state.contextViews
  // ignore thoughts that are not in the path of replaceContextViews
  // shallow copy
  const newContextViews = replaceContextViews ? Object.assign({}, state.contextViews) : state.contextViews

  if (replaceContextViews) {
    // add
    Object.keys(replaceContextViews).forEach(encoded => {
      newContextViews[encoded] = true
    })

    // remove
    Object.keys(state.contextViews).forEach(encoded => {
      if (!(encoded in replaceContextViews)) {
        delete newContextViews[encoded]
      }
    })
  }

  // If expansion is suppressed, use existing expansion.
  // setCursor will be re-triggered after expansion is unsuppressed.
  const expanded = heldKeysStore.getState().suppressExpansion
    ? state.expanded
    : expandThoughts({ ...state, contextViews: newContextViews, rootContext }, thoughtsResolved)

  const tutorialChoice = +(getSetting(state, 'Tutorial Choice') || 0) as TutorialChoice
  const tutorialStep = +(getSetting(state, 'Tutorial Step') || 1)

  const tutorialNext =
    (tutorialStep === TUTORIAL_STEP_AUTOEXPAND_EXPAND && Object.keys(expanded).length > 1) ||
    (tutorialStep === TUTORIAL2_STEP_CONTEXT_VIEW_SELECT &&
      thoughtsResolved &&
      thoughtsResolved.length >= 1 &&
      thought?.value!.toLowerCase().replace(/"/g, '') === TUTORIAL_CONTEXT[tutorialChoice].toLowerCase())

  // non-pure
  const updatedOffset = offset ?? (editingValueStore.getState() !== null ? 0 : null)

  // only change editing status and expanded but do not move the cursor if cursor has not changed
  const stateNew = {
    ...state,
    ...(!equalPath(thoughtsResolved, state.cursor) || state.contextViews !== newContextViews
      ? {
          ...(tutorialNext
            ? setTutorialStep(
                { ...state, cursor: thoughtsResolved },
                {
                  value: tutorialStep + 1,
                },
              )
            : null),
          cursor: thoughtsResolved,
          cursorHistory: cursorHistoryClear
            ? []
            : cursorHistoryPop
              ? state.cursorHistory.slice(0, -1)
              : state.cursorHistory,
          // set cursorOffset to null if editingValue is null
          // (prevents Editable from calling selection.set on click since we want the default cursor placement in that case)
          contextViews: newContextViews,
        }
      : null),
    // this is needed in particular for creating a new note, otherwise the cursor will disappear
    isKeyboardOpen: isKeyboardOpen != null ? isKeyboardOpen : state.isKeyboardOpen,
    // Reset cursorCleared on navigate, i.e. when the cursor moves to another thought. A cursor set on the thought it is
    // already on, such as a tap that places the caret within the cleared thought, is not navigation and keeps it.
    // It is also kept while a multicursor command is executing, which sets the cursor to each selected thought in turn
    // rather than navigating. The cleared state applies to the whole multiselection, so it must survive the traversal,
    // e.g. so that Backspace deletes every cleared thought rather than merging the ones it no longer sees as cleared. It
    // is reset when the command completes (see executeCommandWithMulticursor).
    cursorCleared:
      state.isMulticursorExecuting || equalPath(thoughtsResolved, state.cursor) ? state.cursorCleared : false,
    cursorOffset: updatedOffset,
    expanded,
    noteFocus,
    noteOffset,
    cursorInitialized: true,
    ...(rootContext !== state.rootContext
      ? {
          rootContext,
          // entering the absolute context saves the cursor to restore when it is left, as toggleAbsoluteContext does
          cursorBeforeQuickAdd: rootContext[0] === ABSOLUTE_TOKEN ? state.cursor : null,
          // the cursor history belongs to the root it was made in, as in toggleAbsoluteContext
          cursorHistory: [],
        }
      : null),
    ...(!preserveMulticursor
      ? {
          multicursorAnchor: null,
          multicursorRange: {},
          multicursors: {},
        }
      : null),
    ...(!thoughtsResolved ? { showColorPicker: false, showLetterCase: false, showSortPicker: false } : null),
    // Close command center when editing is set to true, or if there is no cursor.
    showCommandCenter: state.showCommandCenter && !isKeyboardOpen && thoughtsResolved !== null,
  }

  return stateNew
}

/** Action-creator for setCursor. */
export const setCursorActionCreator =
  (payload: Parameters<typeof setCursor>[1]): Thunk =>
  dispatch => {
    dispatch({ type: 'setCursor', ...payload })
  }

export default _.curryRight(setCursor)

// Register this action's metadata
registerActionMetadata('setCursor', {
  undoable: true,
  isNavigation: true,
})
