import State from '../@types/State'
import getLatestActionLabel from '../util/getLatestActionLabel'
import getUndoStepCount from '../util/getUndoStepCount'
import isLastUndoFormatting from './isLastUndoFormatting'

/** Returns the display label of the step that Undo reverts next, or undefined if there is nothing to undo. A step is named by its oldest change, as it is by Redo and the undo slider, e.g. "New Thought" when a new thought is undone together with its text.
 *
 * @param count  The exact number of patches that are reverted instead of one step (see undoActionCreator). The newest step among them is named.
 */
const undoLabel = (state: State, { count }: { count?: number } = {}): string | undefined => {
  const { undoPatches } = state
  const last = undoPatches[undoPatches.length - 1]
  const penultimate = undoPatches[undoPatches.length - 2]
  const stepCount =
    count == null
      ? getUndoStepCount(last, penultimate, { isFormatting: isLastUndoFormatting(state) })
      : Math.min(count, getUndoStepCount(last, penultimate))

  // Reversed, the patches are in the order that Redo reads them, so the oldest change is the one that is named.
  const stepLabel = getLatestActionLabel(undoPatches.slice(-stepCount).reverse())

  // A step of navigation alone has no label of its own, so the change before it is named.
  return stepLabel ?? getLatestActionLabel(undoPatches)
}

export default undoLabel
