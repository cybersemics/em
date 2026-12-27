/* eslint-disable import/prefer-default-export */
import Command from '../@types/Command'
import State from '../@types/State'
import Thunk from '../@types/Thunk'
import { alertActionCreator as alert } from '../actions/alert'
import { AlertType } from '../constants'
import documentSort from '../selectors/documentSort'
import filterCursors from '../selectors/filterCursors'
import hasMulticursor from '../selectors/hasMulticursor'
import ellipsize from '../util/ellipsize'
import hashPath from '../util/hashPath'
import headValue from '../util/headValue'

/** The most thoughts that alertCommandBlockers names before it counts the rest. */
const MAX_NAMED_BLOCKERS = 3

/** Names a thought in an alert: its value quoted and ellipsized, or `an empty thought` when it has no value to quote. */
const thoughtLabel = (value: string | undefined) => (value ? `"${ellipsize(value)}"` : 'an empty thought')

/**
 * Alerts the thoughts that a command which acts on thoughts cannot be executed on. On a multiselect it names the selected thoughts that block it, e.g. `New Grandchild cannot be executed on 1 of the selected thoughts: "c"`. A command must be executable on every selected thought to execute on a multiselect, and its canExecute judges the selection as a whole, so each selected thought is judged again as if it were the only one selected. A requirement that only the selection as a whole fails, such as needing two or more selected thoughts, is not blocked by any thought in particular and raises no alert. Without a multiselect it names the cursor thought, e.g. `New Grandchild cannot be executed on "a"`. The command is judged against the current state unless another is given, such as the state that the first command of a chain would leave behind. An empty thought has no value to quote, so it is called `an empty thought`, and several empty thoughts are counted after the named ones, e.g. `…3 of the selected thoughts: "a", 2 empty thoughts`. At most three thoughts are named and the rest are counted, e.g. `…5 of the selected thoughts: "a", "b", "c", and 2 other thoughts`, so that a long selection does not overflow the alert. Returns true if it alerted.
 */
export const alertCommandBlockersActionCreator =
  (command: Command, { state: stateToJudge }: { state?: State } = {}): Thunk<boolean> =>
  (dispatch, getState) => {
    const state = stateToJudge ?? getState()
    if (!command.canExecute || !command.multicursor) return false

    if (!hasMulticursor(state)) {
      if (!state.cursor || command.canExecute(state)) return false
      dispatch(
        alert(`${command.label} cannot be executed on ${thoughtLabel(headValue(state, state.cursor))}`, {
          alertType: AlertType.MulticursorError,
        }),
      )
      return true
    }

    const filter = typeof command.multicursor === 'boolean' ? undefined : command.multicursor.filter
    const paths = filterCursors(state, documentSort(state, Object.values(state.multicursors)), filter)
    const blockers = paths.filter(
      path => !command.canExecute!({ ...state, cursor: path, multicursors: { [hashPath(path)]: path } }),
    )
    if (blockers.length === 0) return false

    const named = blockers.map(path => headValue(state, path)).filter(value => value)
    const emptyCount = blockers.length - named.length
    const labels = [
      ...named.map(thoughtLabel),
      ...(emptyCount === 1 ? [thoughtLabel('')] : emptyCount > 1 ? [`${emptyCount} empty thoughts`] : []),
    ]
    // Name at most MAX_NAMED_BLOCKERS thoughts and count the rest, so that a long selection does not overflow the alert
    const otherCount = blockers.length - MAX_NAMED_BLOCKERS
    const values =
      labels.length > MAX_NAMED_BLOCKERS
        ? `${labels.slice(0, MAX_NAMED_BLOCKERS).join(', ')}, and ${otherCount} other ${otherCount === 1 ? 'thought' : 'thoughts'}`
        : labels.join(', ')
    dispatch(
      alert(`${command.label} cannot be executed on ${blockers.length} of the selected thoughts: ${values}`, {
        alertType: AlertType.MulticursorError,
      }),
    )
    return true
  }
