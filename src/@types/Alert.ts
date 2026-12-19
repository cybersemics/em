import type { FC } from 'react'
import { AlertType } from '../constants'

export type AlertValue = string | FC | null

type Alert = {
  alertType?: keyof typeof AlertType
  value: AlertValue
  /** A second, quieter line shown below the value. */
  subtitle?: string
  /** Used to cancel imports. */
  importFileId?: string
  /** Timeout in milliseconds after which alert will be cleared. Default: 5000. Set to null to prevent auto-dismiss. */
  clearDelay?: number | null
  /**
   * Whether the user can dismiss the alert, with its Close link on non-touch devices or by swiping it away on touch
   * devices. Default: true. Set to false for an alert that reports something still in progress, such as a drag hint,
   * which the app clears itself.
   */
  userCanDismiss?: boolean
  /**
   * Offers an Undo link while the undo history still has this many patches, i.e. until another undoable action is
   * taken, so that the link only ever undoes what the alert reports, e.g. the rename of every thought that shares a
   * Lexeme.
   */
  undoPatchCount?: number
}

export default Alert
