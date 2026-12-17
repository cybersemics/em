/* eslint-disable import/prefer-default-export */
import Thunk from '../@types/Thunk'
import { isTouch } from '../browser'
import { AlertType } from '../constants'
import redoOptions from '../selectors/redoOptions'
import getLatestActionLabel from '../util/getLatestActionLabel'
import { alertActionCreator as alert } from './alert'
import { dismissKeyboardActionCreator as dismissKeyboard } from './dismissKeyboard'
import { toggleRedoChooserActionCreator as toggleRedoChooser } from './toggleRedoChooser'

/** Action-creator for redo. At a fork of the redo history, i.e. when more than one branch can be redone (see selectors/redoOptions), opens the Redo chooser instead of redoing, unless a branch is given.
 *
 * @param cursorAtEnd  Place the caret at the end of the restored thought instead of restoring the cursor offset captured before the redone action. Used by native redo (iOS three-finger swipe / shake-to-undo), which is expected to leave the caret at the end of the restored word.
 * @param count  The exact number of patches to restore instead of one step. Used by the undo slider to move through the history by whole steps (see selectors/undoSteps). The slider follows the current redo history and never opens the chooser.
 * @param branch  The branch to redo, as chosen in the Redo chooser: an index into state.redoBranches, or null for the redo history in state.redoPatches.
 */
export const redoActionCreator =
  ({ cursorAtEnd, count, branch }: { cursorAtEnd?: boolean; count?: number; branch?: number | null } = {}): Thunk =>
  (dispatch, getState) => {
    const state = getState()
    const options = count == null ? redoOptions(state) : []

    if (branch === undefined && options.length > 1) {
      // Close the virtual keyboard, as Open Command Center does, so that it does not stay up beside the sheet. keyboardOpen is not undoable, so this leaves the fork in place.
      dispatch([isTouch ? dismissKeyboard() : null, toggleRedoChooser({ value: true })])
      return
    }

    // Without a fork, redo the only branch there is. It is a branch that was set aside when the redo history itself is empty, e.g. after an edit that netted to no change was dropped from the undo history.
    const chosenBranch = branch !== undefined ? branch : (options[0]?.branch ?? null)
    const lastActionLabel = getLatestActionLabel(
      chosenBranch === null ? state.redoPatches : (state.redoBranches[chosenBranch]?.patches ?? []),
    )

    dispatch({ type: 'redo', cursorAtEnd, count, branch: chosenBranch })

    if (!lastActionLabel) return

    dispatch(
      alert(`Redo: ${lastActionLabel}`, {
        alertType: AlertType.Redo,
      }),
    )
  }
