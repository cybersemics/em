import { animate, motion, useMotionValue, useTransform } from 'motion/react'
import { ReactNode, Ref, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { useSelector } from 'react-redux'
import { css, cx } from '../../../styled-system/css'
import { notificationRecipe } from '../../../styled-system/recipes'
import { NOTIFICATION_EASING } from '../../constants'
import usePositionFixed from '../../hooks/usePositionFixed'
import useSwipeToClear from '../../hooks/useSwipeToClear'
import isSheetOpen from '../../selectors/isSheetOpen'
import durations from '../../util/durations'
import ProgressiveBlur from '../ProgressiveBlur'

type Anchor = 'bottom-full' | 'bottom-right'
type Glow = 'rainbow' | 'pinnedCommand'

/** CSS's ease-out, which the alert faded out with before it moved onto the surface. */
const EASE_OUT = [0, 0, 0.58, 1] as const

interface NotificationSurfaceProps {
  /** Runs the surface's guarded fade before notifying its owner. */
  ref?: Ref<{ dismiss: () => void }>
  /** Where the notification sits at each breakpoint. The top anchors are the same at every breakpoint. */
  anchor: 'top' | 'top-left' | Anchor | { base: Anchor; lg?: Anchor }
  /** The decorative image treatment. */
  glow: Glow
  /** Sets the glow's image: a className from css({ backgroundImage: 'url(...)' }) at the call site, so the image is in the CSS, where it is preloaded with the app's other background images. */
  glowClassName: string
  /**
   * Whether the consumer wants the surface visible. The consumer keeps rendering the surface when it hides it: the
   * surface fades out, and then renders nothing until it is visible again, so its blur layers do not linger.
   */
  isVisible: boolean
  /**
   * Fade out over the slow duration with an ease-out when the consumer hides the surface, instead of the fast close
   * fade, so the surface lingers as it leaves. A swipe or the imperative dismiss keeps its own fade.
   */
  slowFadeOut?: boolean
  /** Called once after a Clear action or successful swipe has finished fading the surface. */
  onDismiss?: () => void
  /** Receives the combined visibility and swipe opacity as it changes. */
  onOpacityChange?: (opacity: number) => void
  /** Enable the touch swipe interaction on the content layer. */
  swipeToDismiss?: boolean
  /**
   * Let pointer events over the content layer fall through to the page beneath, so a decorative child such as a
   * gesture diagram does not intercept a trace meant for the thoughtspace. Children that should stay interactive set
   * pointer-events: auto themselves; swipe-to-dismiss still works from those children because their touches bubble
   * to the content layer.
   */
  pointerEventsPassThrough?: boolean
  /**
   * Fade the blur, scrim, and glow to half strength, for while the user interacts with the page beneath. Children
   * are not affected, so the consumer decides which of them dim along.
   */
  dimmed?: boolean
  /**
   * A dark shape the consumer draws in the scrim's layer, beneath the glow, for an anchor whose scrim has no shape of
   * its own. It fades and dims with the scrim. It must not take pointer events. While a bottom sheet is open it is drawn
   * beneath the sheet instead, so that the sheet's glow covers it rather than being blacked out by it. It is rendered
   * twice to crossfade between the two, so it must not have an id or hold state. Top anchors only.
   */
  backdrop?: ReactNode
  /**
   * Notification-specific content. A consumer with nothing left to show once it hides the surface, such as a cleared
   * alert, may pass none: the surface then fades out the content it last had.
   */
  children?: ReactNode
}

/** A notification's positioned blur, glow, and interactive content layers. */
const NotificationSurface = ({
  anchor,
  ref,
  glow,
  glowClassName,
  isVisible,
  slowFadeOut = false,
  onDismiss,
  onOpacityChange,
  swipeToDismiss = false,
  pointerEventsPassThrough = false,
  dimmed = false,
  backdrop,
  children,
}: NotificationSurfaceProps) => {
  const positionFixedStyles = usePositionFixed()
  const sheetOpen = useSelector(isSheetOpen)
  const isTopAnchor = anchor === 'top' || anchor === 'top-left'
  const visibilityOpacity = useMotionValue(0)

  // The layers are mounted from when the surface is shown until it has faded out.
  const [mounted, setMounted] = useState(isVisible)
  if (isVisible && !mounted) {
    setMounted(true)
  }
  const onHidden = useCallback(() => setMounted(false), [])

  // The content the surface fades out with, when the consumer has nothing left to show.
  const shownChildren = useRef(children)
  if (children) {
    shownChildren.current = children
  }

  /** Notifies the owner. The swipe hook calls this once per showing, however the surface was dismissed. */
  const handleDismissed = useCallback(() => {
    // The swipe hook resets its completion after this callback. Keep the surface hidden through that reset.
    visibilityOpacity.set(0)
    onDismiss?.()
  }, [onDismiss, visibilityOpacity])
  const { completion, touchHandlers, dismiss, reset } = useSwipeToClear({ onDismissed: handleDismissed })
  const swipeOpacity = useTransform(completion, value => 1 - value)
  const opacity = useTransform(
    [swipeOpacity, visibilityOpacity],
    ([swipe, visibility]) => (swipe as number) * (visibility as number),
  )
  // The dim multiplies the decorative layers only. It is kept out of `opacity` so consumers following the surface's
  // opacity, such as the ring's scale, are unaffected.
  const dimOpacity = useMotionValue(1)
  const dimmedOpacity = useTransform([opacity, dimOpacity], ([base, dim]) => (base as number) * (dim as number))

  useEffect(() => {
    const controls = animate(dimOpacity, dimmed ? 0.5 : 1, {
      duration: durations.get('fast') / 1000,
      ease: NOTIFICATION_EASING.open,
    })
    return () => controls.stop()
  }, [dimmed, dimOpacity])
  const slots = notificationRecipe({ anchor, glow })

  useEffect(() => {
    if (!onOpacityChange) return
    onOpacityChange(opacity.get())
    return opacity.on('change', onOpacityChange)
  }, [opacity, onOpacityChange])

  // Content controls such as Clear dismiss with the same fade as a swipe.
  useImperativeHandle(ref, () => ({ dismiss: () => dismiss() }), [dismiss])

  useEffect(() => {
    // Each showing can be dismissed once.
    if (isVisible) reset()
    const target = isVisible ? 1 : 0
    const duration = durations.get(isVisible ? 'medium' : slowFadeOut ? 'slow' : 'fast') / 1000
    const controls = animate(visibilityOpacity, target, {
      duration,
      ease: isVisible ? NOTIFICATION_EASING.open : slowFadeOut ? EASE_OUT : NOTIFICATION_EASING.close,
      // Stopping the animation does not complete it, so a surface shown again mid-fade is not reported hidden.
      // A surface that was never shown has nothing to unmount.
      onComplete: isVisible || !mounted ? undefined : onHidden,
    })
    return () => controls.stop()
  }, [isVisible, mounted, onHidden, reset, slowFadeOut, visibilityOpacity])

  // The blur is strongest at the edge the surface is anchored to.
  const blurDirection = isTopAnchor ? 'to bottom' : 'to top'

  if (!mounted) return null

  // Use usePositionFixed when alerts are anchored to the top of the screen, to make sure those notifications stay pinned top to the screens as the user scrolls in Mobile Safari.
  const topAnchorStyles = isTopAnchor
    ? {
        ...positionFixedStyles,
        // Top-anchored content already includes the safe-area inset in its padding.
        top: `calc(${positionFixedStyles.top} - env(safe-area-inset-top))`,
      }
    : undefined

  return (
    <>
      {/* The backdrop beneath an open sheet. It has to be outside the container, which is a stacking context above the sheet. It appears at once when a sheet opens and stays until the sheet has closed, so what is behind the text stays covered while the backdrop above fades. */}
      {backdrop && (
        <motion.div
          className={css({ left: 0, pointerEvents: 'none', zIndex: 'notificationBackdropLowered' })}
          style={{ ...topAnchorStyles, opacity: dimmedOpacity }}
        >
          <div
            className={css({
              opacity: sheetOpen ? 1 : 0,
              transition: sheetOpen ? undefined : 'opacity 0s linear {durations.commandCenter}',
            })}
          >
            {backdrop}
          </div>
        </motion.div>
      )}
      <div className={slots.container} style={topAnchorStyles}>
        {/* ProgressiveBlur keeps its own opacity so Safari can animate backdrop-filter correctly. */}
        <div data-notification-blur=''>
          <div data-notification-blur-mobile=''>
            <ProgressiveBlur direction={blurDirection} maxBlur={24} layers={3} opacity={dimmedOpacity} />
          </div>
          <div data-notification-blur-desktop=''>
            <ProgressiveBlur
              direction={blurDirection}
              maxBlur={24}
              layers={3}
              opacity={dimmedOpacity}
              mask='var(--notification-blur-feather)'
            />
          </div>
          <motion.div data-notification-gradient='' style={{ opacity: dimmedOpacity }}>
            {backdrop && (
              <div
                className={css({
                  opacity: sheetOpen ? 0 : 1,
                  transition: 'opacity {durations.commandCenter} ease',
                })}
              >
                {backdrop}
              </div>
            )}
          </motion.div>
        </div>
        <motion.div data-notification-opacity-wrapper='' style={{ opacity }}>
          <motion.div className={cx(slots.glow, glowClassName)} style={{ opacity: dimOpacity }} />
          <div
            className={slots.content}
            style={{ pointerEvents: isVisible && !pointerEventsPassThrough ? 'auto' : 'none' }}
            {...(swipeToDismiss ? touchHandlers : {})}
          >
            {shownChildren.current}
          </div>
        </motion.div>
      </div>
    </>
  )
}

export default NotificationSurface
