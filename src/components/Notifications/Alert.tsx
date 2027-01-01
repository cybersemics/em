import { FC, PropsWithChildren, ReactNode, useCallback, useEffect, useRef } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { SwitchTransition } from 'react-transition-group'
import { css } from '../../../styled-system/css'
import { token } from '../../../styled-system/tokens'
import { alertActionCreator } from '../../actions/alert'
import { clearMulticursorsActionCreator as clearMulticursors } from '../../actions/clearMulticursors'
import { deleteResumableFile } from '../../actions/importFiles'
import { isTouch } from '../../browser'
import { AlertType, LongPressState } from '../../constants'
import useBreakpoint from '../../hooks/useBreakpoint'
import useTimeout from '../../hooks/useTimeout'
import alertOpacity from '../../stores/alertOpacity'
import alertStore from '../../stores/alertStore'
import syncStatusStore from '../../stores/syncStatusStore'
import fastClick from '../../util/fastClick'
import FadeTransition from '../FadeTransition'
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

/**
 * The alert's message, led by an icon for undo and redo. Emphasized words, such as a thought's name, are brighter. From
 * the lg breakpoint, where the alert sits beside the toolbar, it is set in the toolbar's typeface.
 */
const AlertTitle = ({ icon, children }: PropsWithChildren<{ icon: ReactNode }>) => (
  <div
    data-testid='alert-content'
    className={css({
      display: 'flex',
      alignItems: 'center',
      gap: '0.5em',
      fontFamily: { lg: 'radioCanada' },
      fontSize: { base: '0.95rem', lg: '1rem' },
      fontWeight: { base: 600, lg: 700 },
      lineHeight: { base: 1.5, lg: 1.3 },
      color: 'color-mix(in srgb, {colors.fg} 70%, transparent)',
      textShadow: {
        base: '0 0 8px color-mix(in srgb, {colors.fg} 25%, transparent)',
        lg: '0 0 7px color-mix(in srgb, {colors.fg} 25%, transparent)',
      },
      mixBlendMode: 'plus-lighter',
      '& strong, & em': { color: 'color-mix(in srgb, {colors.fg} 80%, transparent)' },
    })}
  >
    {icon}
    {children}
  </div>
)

/** Secondary text under the title, such as why a command could not run. */
const AlertSubtitle = ({ children }: PropsWithChildren) => (
  <div
    className={css({
      marginTop: { base: '0.4rem', lg: '0.3125rem' },
      fontFamily: { lg: 'radioCanada' },
      fontSize: { base: '0.8rem', lg: '0.8125rem' },
      fontWeight: 500,
      lineHeight: { base: 1.2, lg: 1.3 },
      color: 'color-mix(in srgb, {colors.fg} 50%, transparent)',
      textShadow: {
        base: '0 0 8px color-mix(in srgb, {colors.fg} 25%, transparent)',
        lg: '0 0 7px color-mix(in srgb, {colors.fg} 25%, transparent)',
      },
      mixBlendMode: { base: 'plus-lighter', lg: 'normal' },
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

/** Shares the alert's opacity with the glows that make way for it. */
const setAlertOpacity = (opacity: number) => alertOpacity.set(opacity)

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
  const isLargeDevice = useBreakpoint('lg')
  const showSidebar = useSelector(state => state.showSidebar)
  const textRef = useRef<HTMLDivElement>(null)
  const dispatch = useDispatch()

  /** Clears the alert. The surface then fades out, however the alert was cleared. */
  const onClose = useCallback(() => {
    dispatch(alertActionCreator(null))
  }, [dispatch])

  const { start: startTimer, clear: clearTimer } = useTimeout(onClose, alert?.clearDelay)

  // useTimeout restarts only when the delay changes, so an alert that replaces one with the same delay would inherit
  // what is left of its timer. Give each alert the whole delay.
  useEffect(() => {
    if (alert) startTimer()
  }, [alert, startTimer])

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
        !isTouch && alert?.userCanDismiss
        ? { label: isLargeDevice ? 'Clear' : 'Close', onClick: onClose }
        : null

  return (
    // The surface is fixed to the viewport, so this wrapper takes no part in layout. It gives tests one element to find
    // or hide the whole alert by.
    <div
      data-testid='alert'
      className={css({
        // While the sidebar is open, the phone alert's scrim fades out above the sidebar's heading rather than over it.
        '--notification-scrim-mask': showSidebar
          ? 'linear-gradient(to bottom, black calc({spacing.safeAreaTop} + 2.5rem), transparent calc({spacing.safeAreaTop} + 3.75rem))'
          : undefined,
      })}
    >
      <NotificationSurface
        anchor={isLargeDevice ? 'top-left' : 'top'}
        glow='rainbow'
        glowClassName={css({
          backgroundImage: 'url(/img/tip/tip-glow-alpha.webp)',
          // The glow pulses gently while an import is loading.
          animation: alertType === AlertType.ImportFile ? 'pulseLight 2s ease-in-out infinite alternate' : undefined,
        })}
        isVisible={!!alert && !!value}
        onOpacityChange={setAlertOpacity}
        // Fade out as slowly as the alert did before its redesign: 750ms, ease-out.
        slowFadeOut
        // An alert that the app clears itself, such as a drag hint or the multiselect count, cannot be swiped away.
        swipeToDismiss={!!alert?.userCanDismiss}
        pointerEventsPassThrough={isDragging}
        onDismiss={onClose}
        // Beside the toolbar, the text sits on a dark shape fitted to it, so it stays legible over the toolbar's icons
        // and the thoughts without darkening the rest of the corner.
        // The shape reaches 22px above and below each line, rather than hugging it, so that it covers the toolbar icons
        // behind the title, which are taller than its line.
        backdrop={
          isLargeDevice && (
            <div
              className={css({
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100vw',
                // The top of the sidebar's heading.
                height: 'calc({spacing.safeAreaTop} + 3.75rem)',
                // While the sidebar is open, the shape fades out above its heading so that it does not darken it. The mask
                // also clips the shape to this element, which the shape otherwise overflows.
                maskImage: showSidebar ? 'linear-gradient(to top, transparent, black 1.25rem)' : undefined,
              })}
            >
              <TextBackdrop target={textRef} padding={{ x: 48, y: 22 }} />
            </div>
          )
        }
      >
        {/* Once the alert is cleared there is nothing to show; the surface fades out the alert it last showed. */}
        {alert && value && (
          <div
            ref={textRef}
            className={css({
              display: 'flex',
              flexDirection: 'column',
              alignItems: { base: 'center', lg: 'flex-start' },
              maxWidth: { base: '30em', lg: '28rem' },
            })}
            // Pause the auto-dismiss timer while the user is engaging with the alert. Touch has to be tracked
            // separately: a touch browser synthesizes mouseover from a tap but no mouseout until the user taps
            // elsewhere, so the mouse handlers alone would strand the alert on screen indefinitely.
            onMouseLeave={!isTouch ? startTimer : undefined}
            onMouseOver={!isTouch ? clearTimer : undefined}
            onTouchStart={clearTimer}
            onTouchEnd={startTimer}
            onTouchCancel={startTimer}
          >
            {/* Fade the old text out and the new text in between a message, such as "Added 2 thoughts to favorites", and a
            status that the app clears itself, such as the number of selected thoughts. Alerts of the same kind share a key,
            so a count, a drag hint or import progress updates instantly. */}
            <SwitchTransition>
              <FadeTransition key={alert.userCanDismiss ? 'message' : 'status'} in type='fast'>
                <div
                  className={css({
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: { base: 'center', lg: 'flex-start' },
                  })}
                >
                  <AlertTitle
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

                  {isLargeDevice ? (
                    <>
                      {alert.subtitle && <AlertSubtitle>{alert.subtitle}</AlertSubtitle>}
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
                      <AlertSubtitle>
                        {alert.subtitle}
                        {alert.subtitle && action && ' · '}
                        {action && <AlertActionLink action={action} />}
                      </AlertSubtitle>
                    )
                  )}
                </div>
              </FadeTransition>
            </SwitchTransition>
          </div>
        )}
      </NotificationSurface>
    </div>
  )
}

export default Alert
