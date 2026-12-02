import { FC, PropsWithChildren, ReactNode, useCallback, useRef } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { css } from '../../../styled-system/css'
import { token } from '../../../styled-system/tokens'
import { alertActionCreator } from '../../actions/alert'
import { clearMulticursorsActionCreator as clearMulticursors } from '../../actions/clearMulticursors'
import { deleteResumableFile } from '../../actions/importFiles'
import { isTouch } from '../../browser'
import { AlertType, LongPressState, TOOLBAR_BUTTON_PADDING_TOP } from '../../constants'
import useBreakpoint from '../../hooks/useBreakpoint'
import useTimeout from '../../hooks/useTimeout'
import alertStore from '../../stores/alertStore'
import syncStatusStore from '../../stores/syncStatusStore'
import fastClick from '../../util/fastClick'
import RedoIcon from '../RedoIcon'
import TextBackdrop from '../TextBackdrop'
import UndoIcon from '../UndoIcon'
import NotificationClearButton from './NotificationClearButton'
import NotificationSurface from './NotificationSurface'

/** A link under the alert's text that dismisses it, or cancels the import or multiselect it reports. */
interface AlertAction {
  label: string
  onClick: () => void
}

/** The alert's message, led by an icon for undo and redo. Emphasized words, such as a thought's name, are brighter. */
const AlertTitle = ({
  besideToolbar,
  icon,
  children,
}: PropsWithChildren<{ besideToolbar: boolean; icon: ReactNode }>) => (
  <div
    data-testid='alert-content'
    className={css({
      display: 'flex',
      alignItems: 'center',
      gap: '0.5em',
      fontFamily: besideToolbar ? 'radioCanada' : undefined,
      fontSize: besideToolbar ? '1rem' : '0.95rem',
      fontWeight: besideToolbar ? 700 : 600,
      lineHeight: besideToolbar ? 1.3 : 1.5,
      color: 'color-mix(in srgb, {colors.fg} 70%, transparent)',
      textShadow: besideToolbar
        ? '0 0 7px color-mix(in srgb, {colors.fg} 25%, transparent)'
        : '0 0 8px color-mix(in srgb, {colors.fg} 25%, transparent)',
      mixBlendMode: 'plus-lighter',
      '& strong, & em': { color: 'color-mix(in srgb, {colors.fg} 80%, transparent)' },
    })}
  >
    {icon}
    {children}
  </div>
)

/** Secondary text under the title, such as why a command could not run. */
const AlertSubtitle = ({ besideToolbar, children }: PropsWithChildren<{ besideToolbar: boolean }>) => (
  <div
    className={css({
      marginTop: besideToolbar ? '0.3125rem' : '0.4rem',
      fontFamily: besideToolbar ? 'radioCanada' : undefined,
      fontSize: besideToolbar ? '0.8125rem' : '0.8rem',
      fontWeight: 500,
      lineHeight: besideToolbar ? 1.3 : 1.2,
      color: 'color-mix(in srgb, {colors.fg} 50%, transparent)',
      textShadow: besideToolbar
        ? '0 0 7px color-mix(in srgb, {colors.fg} 25%, transparent)'
        : '0 0 8px color-mix(in srgb, {colors.fg} 25%, transparent)',
      mixBlendMode: besideToolbar ? 'normal' : 'plus-lighter',
      '& strong, & em': { color: 'color-mix(in srgb, {colors.fg} 70%, transparent)' },
    })}
  >
    {children}
  </div>
)

/** The action on a phone: an underlined link that follows the subtitle on the same line. */
const AlertActionLink = ({ action }: { action: AlertAction }) => (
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
)

/**
 * An alert at the top of the screen, with a title, an optional subtitle, and a link to clear or cancel it. On a tablet
 * or larger it sits in the top-left corner beside the toolbar, with the link on its own row; on a phone it is centred
 * across the top, and the link follows the subtitle.
 */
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
  // From the lg breakpoint the toolbar stays in view and usable, so the alert sits in the top-left corner beside it,
  // where the Tip and the pinned command also move to their corner.
  const besideToolbar = useBreakpoint('lg')
  const textRef = useRef<HTMLDivElement>(null)
  const dispatch = useDispatch()

  /** Clears the alert. The surface then fades out, however the alert was cleared. */
  const onClose = useCallback(() => {
    dispatch(alertActionCreator(null))
  }, [dispatch])

  const { start: startTimer, clear: clearTimer } = useTimeout(onClose, alert?.clearDelay)

  const alertType = alert?.alertType
  const importFileId = alert?.importFileId
  const multicursor = alertType === AlertType.MulticursorActive
  const Icon = alertType === AlertType.Undo ? UndoIcon : alertType === AlertType.Redo ? RedoIcon : null

  // At most one action is offered: cancelling an import or a multiselect takes priority over clearing the alert.
  const action: AlertAction | null = importFileId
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
        !isTouch && alert?.clearDelay != null
        ? { label: besideToolbar ? 'Clear' : 'Close', onClick: onClose }
        : null

  return (
    // The surface is fixed to the viewport, so this wrapper takes no part in layout. It gives tests one element to find
    // or hide the whole alert by.
    <div data-testid='alert'>
      <NotificationSurface
        anchor={besideToolbar ? 'top-left' : 'top'}
        glow='rainbow'
        glowClassName={css({
          backgroundImage: 'url(/img/tip/tip-glow-alpha.webp)',
          // The glow pulses gently while an import is loading.
          animation: alertType === AlertType.ImportFile ? 'pulseLight 2s ease-in-out infinite alternate' : undefined,
        })}
        isVisible={!!alert && !!value}
        // A multiselect is cancelled with its Cancel link, not by swiping the alert away.
        swipeToDismiss={!multicursor}
        pointerEventsPassThrough={isDragging}
        onDismiss={onClose}
        // Beside the toolbar, the text sits on a dark shape fitted to it, so it stays legible over the toolbar's icons
        // and the thoughts without darkening the rest of the corner.
        backdrop={besideToolbar && <TextBackdrop target={textRef} />}
      >
        {/* Once the alert is cleared there is nothing to show; the surface fades out the alert it last showed. */}
        {alert && value && (
          <div
            ref={textRef}
            className={css({
              display: 'flex',
              flexDirection: 'column',
              alignItems: besideToolbar ? 'flex-start' : 'center',
              maxWidth: besideToolbar ? '28rem' : '30em',
            })}
            // Beside the toolbar, the title starts as far down as the toolbar's icons do. Its line is about as tall as
            // an icon, and both scale with the font size, so their centres stay level at every font size.
            style={{ paddingTop: besideToolbar ? TOOLBAR_BUTTON_PADDING_TOP : undefined }}
            // Pause the auto-dismiss timer while the user is engaging with the alert. Touch has to be tracked
            // separately: a touch browser synthesizes mouseover from a tap but no mouseout until the user taps
            // elsewhere, so the mouse handlers alone would strand the alert on screen indefinitely.
            onMouseLeave={!isTouch ? startTimer : undefined}
            onMouseOver={!isTouch ? clearTimer : undefined}
            onTouchStart={clearTimer}
            onTouchEnd={startTimer}
            onTouchCancel={startTimer}
          >
            <AlertTitle
              besideToolbar={besideToolbar}
              icon={
                Icon && (
                  <Icon
                    className={css({ cursor: 'default', opacity: 0.7 })}
                    size={iconSize}
                    fill={token('colors.fg')}
                  />
                )
              }
            >
              {value}
            </AlertTitle>

            {besideToolbar ? (
              <>
                {alert.subtitle && <AlertSubtitle besideToolbar>{alert.subtitle}</AlertSubtitle>}
                {action && (
                  <NotificationClearButton
                    label={action.label}
                    onClick={action.onClick}
                    className={css({ marginTop: '0.4375rem' })}
                  />
                )}
              </>
            ) : (
              (alert.subtitle || action) && (
                <AlertSubtitle besideToolbar={false}>
                  {alert.subtitle}
                  {alert.subtitle && action && ' · '}
                  {action && <AlertActionLink action={action} />}
                </AlertSubtitle>
              )
            )}
          </div>
        )}
      </NotificationSurface>
    </div>
  )
}

export default Alert
