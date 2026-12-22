import Patch from '../@types/Patch'
import reactMinistore from './react-ministore'

/** State about an editable's content being out of step with Redux, either because it is being changed programmatically or because it holds input that was never saved. A ministore rather than mutable globals so that resetStores clears it between tests. Only whether there is unsaved input is subscribed to, by the toolbar, the iOS undo availability report and the desktop app's Edit menu, since it can enable Undo. */
const editableSyncStore = reactMinistore({
  /** Suppresses the Editable change handler so that it ignores the execCommands in registerNativeUndoStep and in device/nativeHistory.ts. */
  suppressChange: false,
  /** Suppresses the blur handlers that resync the editable's innerHTML to the value in Redux. Set while the editable is momentarily blurred and refocused to retarget focus after iOS autocomplete, which does not end editing. */
  suppressBlurSync: false,
  /**
   * The last input into a thought or note that changed nothing saved, such as whitespace typed at either end, which is
   * saved trimmed. Null after an input that changed the saved value, and after the editable is left. Undo discards the
   * unsaved input first only while undoPatches is still State.undoPatches, i.e. while no undoable action has happened
   * since, which includes moving the cursor to another editable (#6347). The offset is the caret's character offset in
   * the editable right after the input, where Undo places the caret, as it does for a saved edit.
   */
  unsavedInput: null as { undoPatches: Patch[]; offset: number | null } | null,
})

export default editableSyncStore
