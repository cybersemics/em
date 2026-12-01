import { FC, ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { css } from '../../../styled-system/css'
import { token } from '../../../styled-system/tokens'
import State from '../../@types/State'
import { alertActionCreator } from '../../actions/alert'
import { clearMulticursorsActionCreator as clearMulticursors } from '../../actions/clearMulticursors'
import { deleteResumableFile } from '../../actions/importFiles'
import { isTouch } from '../../browser'
import { AlertType, LongPressState } from '../../constants'
import alertStore from '../../stores/alertStore'
import syncStatusStore from '../../stores/syncStatusStore'
import fastClick from '../../util/fastClick'
import RedoIcon from '../RedoIcon'
import UndoIcon from '../UndoIcon'
import NotificationSurface from './NotificationSurface'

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

/** An alert at the top of the screen, with a title, an optional subtitle, and an inline Cancel or Close link. */
const Alert: FC = () => {
  const alert = useSelector(state => state.alert)
  const alertStoreValue = alertStore.useState()
  const alertValue = alertStoreValue ?? alert?.value ?? null
  const AlertValue = typeof alertValue === 'function' ? alertValue : null
  const value: ReactNode = typeof alertValue === 'string' ? alertValue : AlertValue ? <AlertValue /> : null
  const iconSize = useSelector(state => 0.78 * state.fontSize)
  // A drag passes through the alert, both so the thoughts beneath it can be dropped on and because the touch backend
  // finds the drop target under the finger with elementFromPoint, which would otherwise find the alert.
  const isDragging = useSelector(state => state.longPress !== LongPressState.Inactive)
  const dispatch = useDispatch()

  const isVisible = !!alert && !!value

  // The surface fades out after the alert has been cleared, so the last alert is kept to render during the fade.
  const shown = useRef<{ alert: NonNullable<State['alert']>; value: ReactNode } | null>(null)
  if (alert && value) {
    shown.current = { alert, value }
  }

  // The surface stays mounted until it has faded out, then unmounts so its blur layers do not linger.
  const [mounted, setMounted] = useState(isVisible)
  if (isVisible && !mounted) {
    setMounted(true)
  }
  const onHidden = useCallback(() => setMounted(false), [])

  /** Clears the alert. The surface then fades out, however the alert was cleared. */
  const onClose = useCallback(() => {
    dispatch(alertActionCreator(null))
  }, [dispatch])

  const { startTimer, clearTimer } = useDelayedEffect(onClose, alert?.clearDelay)

  if (!mounted || !shown.current) return null

  const { alertType, clearDelay, importFileId, subtitle } = shown.current.alert
  const multicursor = alertType === AlertType.MulticursorActive
  const Icon = alertType === AlertType.Undo ? UndoIcon : alertType === AlertType.Redo ? RedoIcon : null

  // At most one link follows the subtitle: cancelling an import or a multiselect takes priority over closing the alert.
  const action = importFileId
    ? {
        label: 'Cancel',
        onClick: () => {
          deleteResumableFile(importFileId)
          syncStatusStore.update({ importProgress: 1 })
          onClose()
        },
      }
    : multicursor
      ? {
          label: 'Cancel',
          onClick: () => {
            dispatch(clearMulticursors())
            onClose()
          },
        }
      : // Touch devices swipe the alert away instead.
        !isTouch && clearDelay != null
        ? { label: 'Close', onClick: onClose }
        : null

  return (
    // The surface is fixed to the viewport, so this wrapper takes no part in layout. It gives tests one element to find
    // or hide the whole alert by.
    <div data-testid='alert'>
      <NotificationSurface
        anchor='top'
        glow='rainbow'
        glowClassName={css({
          backgroundImage: 'url(/img/tip/tip-glow-alpha.webp)',
          // The glow pulses gently while an import is loading.
          animation: alertType === AlertType.ImportFile ? 'pulseLight 2s ease-in-out infinite alternate' : undefined,
        })}
        isVisible={isVisible}
        // A multiselect is cancelled with its Cancel link, not by swiping the alert away.
        swipeToDismiss={!multicursor}
        pointerEventsPassThrough={isDragging}
        onDismiss={onClose}
        onHidden={onHidden}
      >
        <div
          className={css({ display: 'flex', flexDirection: 'column', alignItems: 'center', maxWidth: '30em' })}
          // Pause the auto-dismiss timer while the user is engaging with the alert. Touch has to be tracked
          // separately: a touch browser synthesizes mouseover from a tap but no mouseout until the user taps
          // elsewhere, so the mouse handlers alone would strand the alert on screen indefinitely.
          onMouseLeave={!isTouch ? startTimer : undefined}
          onMouseOver={!isTouch ? clearTimer : undefined}
          onTouchStart={clearTimer}
          onTouchEnd={startTimer}
          onTouchCancel={startTimer}
        >
          <div
            data-testid='alert-content'
            className={css({
              display: 'flex',
              alignItems: 'center',
              gap: '0.5em',
              color: 'color-mix(in srgb, {colors.fg} 70%, transparent)',
              textShadow: '0 0 8px color-mix(in srgb, {colors.fg} 25%, transparent)',
              fontSize: '0.95rem',
              fontWeight: 600,
              lineHeight: 1.5,
              mixBlendMode: 'plus-lighter',
              '& strong, & em': { color: 'color-mix(in srgb, {colors.fg} 80%, transparent)' },
            })}
          >
            {Icon && (
              <Icon className={css({ cursor: 'default', opacity: 0.7 })} size={iconSize} fill={token('colors.fg')} />
            )}
            {shown.current.value}
          </div>

          {(subtitle || action) && (
            <div
              className={css({
                marginTop: '0.4rem',
                color: 'color-mix(in srgb, {colors.fg} 50%, transparent)',
                textShadow: '0 0 8px color-mix(in srgb, {colors.fg} 25%, transparent)',
                fontSize: '0.8rem',
                fontWeight: 500,
                lineHeight: 1.2,
                mixBlendMode: 'plus-lighter',
                '& strong, & em': { color: 'color-mix(in srgb, {colors.fg} 70%, transparent)' },
              })}
            >
              {subtitle}
              {subtitle && action && ' · '}
              {action && (
                <a
                  className={css({
                    color: 'inherit',
                    cursor: 'pointer',
                    textDecoration: 'underline',
                    _hover: { color: 'color-mix(in srgb, {colors.fg} 70%, transparent)' },
                  })}
                  {...fastClick(action.onClick)}
                >
                  {action.label}
                </a>
              )}
            </div>
          )}
        </div>
      </NotificationSurface>
    </div>
  )
}

export default Alert
