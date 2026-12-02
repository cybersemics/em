import { animate, motion, useMotionValue, useTransform } from 'motion/react'
import { ReactNode, Ref, useCallback, useEffect, useImperativeHandle } from 'react'
import { cx } from '../../../styled-system/css'
import { notificationRecipe } from '../../../styled-system/recipes'
import { NOTIFICATION_EASING } from '../../constants'
import useSwipeToClear from '../../hooks/useSwipeToClear'
import durations from '../../util/durations'
import ProgressiveBlur from '../ProgressiveBlur'

type Anchor = 'bottom-full' | 'bottom-right'
type Glow = 'rainbow' | 'pinnedCommand'

interface NotificationSurfaceProps {
  /** Runs the surface's guarded fade before notifying its owner. */
  ref?: Ref<{ dismiss: () => void }>
  /** Where the notification sits at each breakpoint. The top anchors are the same at every breakpoint. */
  anchor: 'top' | 'top-left' | Anchor | { base: Anchor; lg?: Anchor }
  /** The decorative image treatment. */
  glow: Glow
  /** Sets the glow's image: a className from css({ backgroundImage: 'url(...)' }) at the call site, so the image is in the CSS, where it is preloaded with the app's other background images. */
  glowClassName: string
  /** Whether the consumer wants the surface visible. Hidden surfaces still mount for the fade. */
  isVisible: boolean
  /** Called once after a Clear action or successful swipe has finished fading the surface. */
  onDismiss?: () => void
  /** Called each time the surface has finished fading out after isVisible became false, so its owner can unmount it. */
  onHidden?: () => void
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
   * its own. It fades and dims with the scrim. It must not take pointer events.
   */
  backdrop?: ReactNode
  /** Notification-specific content. */
  children: ReactNode
}

/** A notification's positioned blur, glow, and interactive content layers. */
const NotificationSurface = ({
  anchor,
  ref,
  glow,
  glowClassName,
  isVisible,
  onDismiss,
  onHidden,
  onOpacityChange,
  swipeToDismiss = false,
  pointerEventsPassThrough = false,
  dimmed = false,
  backdrop,
  children,
}: NotificationSurfaceProps) => {
  const visibilityOpacity = useMotionValue(0)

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
    const duration = (isVisible ? durations.get('medium') : durations.get('fast')) / 1000
    const controls = animate(visibilityOpacity, target, {
      duration,
      ease: isVisible ? NOTIFICATION_EASING.open : NOTIFICATION_EASING.close,
      // Stopping the animation does not complete it, so a surface shown again mid-fade is not reported hidden.
      onComplete: isVisible ? undefined : onHidden,
    })
    return () => controls.stop()
  }, [isVisible, onHidden, reset, visibilityOpacity])

  // The blur is strongest at the edge the surface is anchored to.
  const blurDirection = anchor === 'top' || anchor === 'top-left' ? 'to bottom' : 'to top'

  return (
    <div className={slots.container}>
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
          {backdrop}
        </motion.div>
      </div>
      <motion.div data-notification-opacity-wrapper='' style={{ opacity }}>
        <motion.div className={cx(slots.glow, glowClassName)} style={{ opacity: dimOpacity }} />
        <div
          className={slots.content}
          style={{ pointerEvents: isVisible && !pointerEventsPassThrough ? 'auto' : 'none' }}
          {...(swipeToDismiss ? touchHandlers : {})}
        >
          {children}
        </div>
      </motion.div>
    </div>
  )
}

export default NotificationSurface
