import _ from 'lodash'
import type Alert from '../@types/Alert'
import type { AlertValue } from '../@types/Alert'
import State from '../@types/State'
import Thunk from '../@types/Thunk'
import { AlertType } from '../constants'
import alertStore from '../stores/alertStore'
import { registerActionMetadata } from '../util/actionMetadata.registry'
import clearMulticursors from './clearMulticursors'

interface Options {
  alertType?: keyof typeof AlertType
  value: AlertValue
  subtitle?: string
  // used to cancel imports
  importFileId?: string
  clearDelay?: number | null
  userCanDismiss?: boolean
}

/** A special alert value that is masked by alertStore. This just needs to be a non-empty stable value to avoid Redux state changes. */
const ALERT_WITH_MINITORE = '__ALERT_WITH_MINITORE__'

/** Joins composeAlert pieces that hold no thought into a plain string, so an alert with nothing to ellipsize stays a plain string. */
const normalizeAlertValue = (value: AlertValue): AlertValue =>
  Array.isArray(value) && value.every(part => typeof part === 'string') ? value.join('') : value

/** Set an alert with an optional close link. */
const alertReducer = (
  state: State,
  { alertType, value: rawValue, subtitle, importFileId, clearDelay, userCanDismiss = true }: Options,
) => {
  const value = normalizeAlertValue(rawValue)
  // Compare deeply, since an composeAlert value is a new array on every dispatch.
  if (_.isEqual(value, state.alert?.value)) return state
  // Default clearDelay to 5000ms when undefined. Use null to prevent auto-dismiss.
  const resolvedClearDelay = clearDelay === undefined ? 5000 : clearDelay
  // Guard against an invalid clearDelay, which must be a finite number of milliseconds or null.
  if (resolvedClearDelay !== null && !Number.isFinite(resolvedClearDelay)) {
    console.warn(`Invalid alert clearDelay: ${resolvedClearDelay}. Expected a finite number of milliseconds or null.`)
  }
  return {
    ...state,
    // Deselect All when closing the MulticursorActive alert
    ...(state.alert?.alertType === AlertType.MulticursorActive && value === null ? clearMulticursors(state) : null),
    alert: value
      ? {
          alertType,
          value,
          subtitle,
          importFileId,
          // Under Puppeteer/webdriver, disable auto-dismiss by mocking clearDelay to null so alerts never
          // time out. This keeps e2e tests deterministic without sleeping or per-alert flags: an alert is
          // assumed present until manually cleared.
          clearDelay: typeof navigator !== 'undefined' && navigator.webdriver ? null : resolvedClearDelay,
          userCanDismiss,
        }
      : null,
  }
}

/**
 * Dispatches an alert action.
 *
 * @param value The string, composeAlert pieces, or React Component that will be rendered in the alert.
 * @param type An arbitrary alert type that can be added to the alert. This is useful if specific alerts needs to be detected later on, for example, to determine if the alert should be closed, or if it has been superceded by a different alert type.
 * @param clearDelay Timeout after which alert will be cleared. Default: 5000ms. Set to null to prevent auto-dismiss.
 * @param userCanDismiss Whether the user can dismiss the alert, with its Close link on non-touch devices or by swiping it away on touch devices. Default: true. Set to false for an alert that the app clears itself.
 */
export const alertActionCreator =
  (
    value: AlertValue,
    {
      alertType,
      clearDelay,
      userCanDismiss,
      importFileId,
      subtitle,
    }: Omit<Alert, 'value'> & {
      clearDelay?: number | null
    } = {},
  ): Thunk =>
  (dispatch, getState) => {
    const { alert } = getState()
    value = normalizeAlertValue(value)

    // do not show the same alert twice
    // do not clear an alert with a non-matching alertType
    if (_.isEqual(value, alert?.value || null) || (!value && alert && alertType && alertType !== alert.alertType))
      return

    // clear alert store value
    if (!value) {
      alertStore.update(null)
    }

    dispatch({
      type: 'alert',
      alertType,
      value,
      subtitle,
      importFileId,
      clearDelay,
      userCanDismiss,
    })
  }

/** Dispatches an alert, but uses the alertMinistore to circumvent repeated renders. See: stores/alertMinistore. */
export const alertWithMinistore =
  (
    value: string | null,
    options?: Omit<Alert, 'value'> & {
      clearDelay?: number | null
    },
  ): Thunk =>
  dispatch => {
    alertStore.update(value)
    dispatch(alertActionCreator(value != null ? ALERT_WITH_MINITORE : null, options))
  }

export default _.curryRight(alertReducer)

// Register this action's metadata
registerActionMetadata('alert', {
  undoable: false,
})
