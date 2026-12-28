import Patch from '../@types/Patch'

/** Returns true if a patch only navigates, so that it is undone together with the change before it and is not named in the
 * Undo and Redo alerts. Opening or closing Quick Add navigates too, but the user sees it as a change in its own right, so
 * it is an undo step of its own (#6648). */
const isCursorMovePatch = (patch: Patch): boolean =>
  patch.metadata.isNavigation && !patch.metadata.actionTypes.includes('toggleAbsoluteContext')

export default isCursorMovePatch
