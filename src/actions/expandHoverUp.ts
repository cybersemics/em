import DropThoughtZone from '../@types/DropThoughtZone'
import Path from '../@types/Path'
import State from '../@types/State'
import Thunk from '../@types/Thunk'
import Timer from '../@types/Timer'
import { AlertType, EXPAND_HOVER_DELAY, LongPressState } from '../constants'
import rootedParentOf from '../selectors/rootedParentOf'
import visibleDistanceAboveCursor from '../selectors/visibleDistanceAboveCursor'
import ministore from '../stores/ministore'
import { registerActionMetadata } from '../util/actionMetadata.registry'
import equalPath from '../util/equalPath'
import isDescendantPath from '../util/isDescendantPath'
import parentOf from '../util/parentOf'
import thoughtCursor from '../selectors/thoughtCursor'

/** Set status of hover expand top. */
const expandHoverUp = (state: State, { path }: { path?: Path | null }): State => ({
  ...state,
  expandHoverUpPath: path,
})

/** The pending delayed dispatch of expandHoverUp. A ministore whose dispose clears the timer, so that resetStores cancels it between tests. The timer is null whenever none is armed. */
const expandTopTimerStore = ministore<{ timer: Timer | null }>(
  { timer: null },
  { dispose: ({ timer }) => clearTimeout(timer ?? undefined) },
)

/** Clears an active delayed dispatch. */
const clearTimer = () => {
  clearTimeout(expandTopTimerStore.getState().timer ?? undefined)
  expandTopTimerStore.update({ timer: null })
}

/** Delays dispatch of expandHoverUp. */
const expandHoverUpDebounced =
  (path: Path): Thunk =>
  (dispatch, getState) => {
    clearTimer()
    const timer = setTimeout(() => {
      expandTopTimerStore.update({ timer: null })
      const state = getState()
      // abort if dragging over DropGutter component
      if (state.alert?.alertType === AlertType.DeleteDropHint) return
      dispatch({ type: 'expandHoverUp', path })
    }, EXPAND_HOVER_DELAY)
    expandTopTimerStore.update({ timer })
  }

/** Checks if the current hovering thought's parent should expand its context. */
const shouldAllowActiveHoverTop = (state: State): boolean => {
  const { expandHoverUpPath, hoveringPath } = state
  const cursor = thoughtCursor(state)

  if (!hoveringPath || state.hoverZone !== DropThoughtZone.ThoughtDrop) return false

  const parentOfHoveringThought = hoveringPath && parentOf(hoveringPath)

  // prevent setting expand hover path deeper than the current
  if (expandHoverUpPath && parentOfHoveringThought.length >= expandHoverUpPath.length) return false

  const depth = parentOfHoveringThought.length

  const distanceFromCusor = cursor ? cursor.length - depth : 0

  // Note: Hover expand top is activated when hovered over one the context's children thought drop target.

  // Check if the current thought is the parent of first visible thought nearest to the root.
  const isParentOfFirstVisibleThought =
    !!cursor &&
    distanceFromCusor - 1 === visibleDistanceAboveCursor(state) &&
    isDescendantPath(cursor, parentOfHoveringThought)

  /** Check if current hovering thought is actually the current expanded hover top path and the given path is its parent. */
  const isParentOfCurrentExpandedTop = () => !!expandHoverUpPath && equalPath(hoveringPath, expandHoverUpPath)

  const newExpandHoverPath = rootedParentOf(state, hoveringPath)

  /** Check if current expand hover top is same as the hovering path. */
  const isSameexpandHoverUpPath = (newExpandTopPath: Path) =>
    expandHoverUpPath && equalPath(expandHoverUpPath, newExpandTopPath)

  return (
    !!newExpandHoverPath &&
    !isSameexpandHoverUpPath(newExpandHoverPath) &&
    (isParentOfFirstVisibleThought || isParentOfCurrentExpandedTop())
  )
}

/**
 * Handles expansion due to hover on one of its children thought drop.
 * On expand the context and its hidden children should be visible.
 */
export const expandOnHoverTopActionCreator = (): Thunk => (dispatch, getState) => {
  const state = getState()

  const { hoveringPath, expandHoverUpPath, longPress } = state
  const shouldExpand = shouldAllowActiveHoverTop(state)

  // Cancel only when drag is not in progress and there is no active expandHoverUpPath
  if (longPress !== LongPressState.DragInProgress && expandHoverUpPath) {
    clearTimer()
    dispatch({ type: 'expandHoverUp', path: null })
    return
  } else if (!shouldExpand) {
    clearTimer()
    return
  }

  // Note: expandHoverPath is the parent of the hovering path (thought drop)
  // hoveringPath already checked in shouldAllowActiveHoverTop
  dispatch(expandHoverUpDebounced(rootedParentOf(state, hoveringPath!)))
}

export default expandHoverUp

// Register this action's metadata
registerActionMetadata('expandHoverUp', {
  undoable: false,
})
