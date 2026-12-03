import { FC, useCallback, useEffect, useRef } from 'react'
import { useSelector } from 'react-redux'
import { useDispatch } from 'react-redux'
import { css, cx } from '../../styled-system/css'
import { anchorButtonRecipe } from '../../styled-system/recipes'
import { token } from '../../styled-system/tokens'
import { alertActionCreator } from '../actions/alert'
import { clearMulticursorsActionCreator as clearMulticursors } from '../actions/clearMulticursors'
import { deleteResumableFile } from '../actions/importFiles'
import { isTouch } from '../browser'
import { AlertType } from '../constants'
import alertStore from '../stores/alertStore'
import syncStatusStore from '../stores/syncStatusStore'
import alertMessageText from '../util/alertMessageText'
import fastClick from '../util/fastClick'
import AlertMessage from './AlertMessage'
import Notification from './Notification'
import RedoIcon from './RedoIcon'
import UndoIcon from './UndoIcon'

/** A custom hook that manages a delayed effect with start and clear timer functions. The callback will not be called if delay is null, 0, or undefined. */
const useDelayedEffect = (callback: () => void, delay: number | null | undefined) => {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const startTimer = useCallback(() => {
    if (!delay) return
    if (timerRef.current) {
      clearTimeout(timerRef.current)
    }
    timerRef.current = setTimeout(callback, delay)
  }, [delay, callback])

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  useEffect(() => {
    if (delay) {
      startTimer()
    }
    return clearTimer
  }, [delay, startTimer, clearTimer])

  return { startTimer, clearTimer }
}

/** An alert component that fades in and out. */
const Alert: FC = () => {
  const alert = useSelector(state => state.alert)
  const alertStoreValue = alertStore.useState()
  const alertValue = alertStoreValue ?? alert?.value ?? null
  const valueText =
    typeof alertValue === 'string' ? alertValue : Array.isArray(alertValue) ? alertMessageText(alertValue) : null
  const AlertValue = typeof alertValue === 'function' ? alertValue : null
  // A message with no thought has nothing to shrink, so it renders as plain text, which wraps on a narrow screen.
  const value =
    Array.isArray(alertValue) && alertValue.some(part => typeof part !== 'string') ? (
      <AlertMessage parts={alertValue} />
    ) : (
      (valueText ?? (AlertValue ? <AlertValue /> : null))
    )
  const transitionKey =
    valueText !== null ? valueText : AlertValue ? AlertValue.name || alert?.alertType || 'alert' : ''
  const iconSize = useSelector(state => 0.78 * state.fontSize)
  const multicursor = useSelector(state => state.alert?.alertType === AlertType.MulticursorActive)
  const dispatch = useDispatch()

  /** Dismiss the alert on close. */
  const onClose = useCallback(() => {
    dispatch(alertActionCreator(null))
  }, [dispatch])

  const { startTimer, clearTimer } = useDelayedEffect(onClose, alert?.clearDelay)

  const Icon = alert?.alertType === AlertType.Undo ? UndoIcon : alert?.alertType === AlertType.Redo ? RedoIcon : null

  // if dismissed, set timeout to 0 to remove alert component immediately. Otherwise it will block toolbar interactions until the timeout completes.
  return (
    <Notification
      transitionKey={transitionKey}
      onClose={alert?.clearDelay != null ? onClose : undefined}
      value={alert ? value : null}
      // center the cancel controls below the message, which otherwise inherit the popup's start alignment
      textAlign='center'
      icon={Icon ? <Icon className={css({ cursor: 'default' })} size={iconSize} fill={token('colors.fg')} /> : null}
      // Pause the auto-dismiss timer while the user is engaging with the alert. Touch has to be tracked
      // separately: a touch browser synthesizes mouseover from a tap but no mouseout until the user taps
      // elsewhere, so the mouse handlers alone would strand the alert on screen indefinitely.
      onMouseLeave={!isTouch ? startTimer : undefined}
      onMouseOver={!isTouch ? clearTimer : undefined}
      onTouchStart={clearTimer}
      onTouchEnd={startTimer}
      onTouchCancel={startTimer}
    >
      {alert?.importFileId && (
        <a
          className={cx(anchorButtonRecipe(), css({ margin: '0 1rem 1rem' }))}
          onClick={() => {
            deleteResumableFile(alert.importFileId!)
            syncStatusStore.update({ importProgress: 1 })
            onClose?.()
          }}
        >
          Cancel
        </a>
      )}

      {multicursor && (
        <a
          className={cx(anchorButtonRecipe(), css({ margin: '0 1rem 1rem' }))}
          {...fastClick(() => {
            dispatch(clearMulticursors())
            onClose?.()
          })}
        >
          Cancel
        </a>
      )}
    </Notification>
  )
}

export default Alert
