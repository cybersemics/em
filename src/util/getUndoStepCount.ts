import Patch from '../@types/Patch'
import { isUndoable } from './actionMetadata.registry'
import isCursorMovePatch from './isCursorMovePatch'

/** Returns true if the second patch types or pastes the value of the thought that the first patch creates. A command, or
 * an edit of another thought, does not, even if it directly follows the new thought. For example, a paste creates each
 * thought with newThought and leaves the cursor on the first one, so what follows usually has nothing to do with the last
 * one (#6648). */
const isEditOfNewThought = (newThoughtPatch: Patch, editPatch: Patch): boolean =>
  newThoughtPatch.metadata.actionTypes[0] === 'newThought' &&
  ['editThought', 'importText'].includes(editPatch.metadata.actionTypes[0]) &&
  editPatch.metadata.source === 'action' &&
  // The new thought is the one that is added or removed whole, rather than having its properties changed.
  newThoughtPatch.ops.some(
    ({ path }) =>
      /^\/thoughts\/thoughtIndex\/[^/]+$/.test(path) && editPatch.ops.some(op => op.path === `${path}/value`),
  )

/** Determines a history step's size from action semantics. Undo and the slider traverse newest first; Redo traverses
 * forward and attaches navigation to the following patch. Redo brings a new thought back with the edit that follows
 * it, but not with a navigation-only patch: that is a later caret move, such as a click on another thought, and
 * replaying it would take the caret away from the new thought (#6593). Quick Add is never attached to the change before
 * it (see isCursorMovePatch). The slider preserves its existing structural grouping of formatting with a new thought;
 * keyboard Undo supplies the live formatting classification to keep it separate. */
const getUndoStepCount = (
  patch: Patch | undefined,
  adjacent: Patch | undefined,
  { direction = 'undo', isFormatting = false }: { direction?: 'undo' | 'redo'; isFormatting?: boolean } = {},
): number => {
  const grouped =
    direction === 'redo'
      ? !!patch &&
        (isCursorMovePatch(patch) || (!!adjacent && isEditOfNewThought(patch, adjacent)))
      : !!patch &&
        !!adjacent &&
        (isCursorMovePatch(patch)
          ? adjacent.metadata.actionTypes.some(isUndoable)
          : !isFormatting && isEditOfNewThought(adjacent, patch))
  return grouped ? 2 : 1
}

export default getUndoStepCount
