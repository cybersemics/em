/* eslint-disable import/prefer-default-export */
import Thunk from '../@types/Thunk'
import { AlertType } from '../constants'
import editableSyncStore from '../stores/editableSyncStore'
import getLatestActionLabel from '../util/getLatestActionLabel'
import unsavedWhitespaceCaret from '../util/unsavedWhitespaceCaret'
import { alertActionCreator as alert } from './alert'

/** Action-creator for undo.
 *
 * Whitespace typed at either end of the cursor thought, or of its note while the caret is on the note, is discarded first, without reverting the history, since it was never saved and so has no undo step of its own. Otherwise Undo would revert the step before it, and the forced render would remove the whitespace along with it (#6347).
 *
 * @param cursorAtEnd  Place the caret at the end of the restored thought instead of restoring the cursor offset captured before the undone action. Used by native undo (iOS three-finger swipe / shake-to-undo), which is expected to leave the caret at the end of the restored word.
 * @param count  The exact number of patches to revert instead of one step. Used by the undo slider to move through the history by whole steps (see selectors/undoSteps).
 */
export const undoActionCreator =
  ({ cursorAtEnd, count }: { cursorAtEnd?: boolean; count?: number } = {}): Thunk =>
  (dispatch, getState) => {
    // The undo slider passes count to reach a position in the saved history, so it must revert exactly that many patches.
    // Discarding unsaved whitespace instead would revert nothing and leave the history behind the slider's handle.
    if (count == null) {
      const caret = unsavedWhitespaceCaret(getState())
      if (caret) {
        editableSyncStore.update({ unsavedInput: null })
        dispatch({ type: 'editableRender', ...caret })
        // Named as the edit would be had it changed the saved value, so that Undo reads the same for any typing.
        dispatch(alert(`Undo: ${'noteOffset' in caret ? 'Edit Note' : 'Edit Thought'}`, { alertType: AlertType.Undo }))
        return
      }
    }

    const lastActionLabel = getLatestActionLabel(getState().undoPatches)

    dispatch({ type: 'undo', cursorAtEnd, count })

    if (!lastActionLabel) return

    dispatch(
      alert(`Undo: ${lastActionLabel}`, {
        alertType: AlertType.Undo,
      }),
    )
  }
