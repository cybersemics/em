import { AnimationPlaybackControls, animate } from 'motion/react'
import { RefObject, useEffect, useLayoutEffect, useRef } from 'react'
import { hasElasticOverscroll, isAndroid } from '../browser'
import { TOUCH_SLOP } from '../constants'

// The observed UIScrollView rubber-band curve, with distance normalized by viewport height.
// https://holko.pl/2014/07/06/inertia-bouncing-rubber-banding-uikit-dynamics/
const RUBBER_BAND_COEFFICIENT = 0.55
// A critically damped 2 Hz spring approximates UIKit's return without oscillating across the boundary.
// UIKit's exact bounce parameters are private; these are not claimed to be its implementation.
// Android's much shorter edge stretch settles in about a quarter second.
const SPRING_FREQUENCY = 2 * Math.PI * (isAndroid ? 3.5 : 2)
const SPRING_STIFFNESS = SPRING_FREQUENCY ** 2
const SPRING_DAMPING = 2 * SPRING_FREQUENCY
// UIScrollView.DecelerationRate.normal decays velocity by 0.998 per millisecond.
const DECELERATION_TIME_CONSTANT = -1 / Math.log(0.998)
const LAYOUT_TREE_ELASTIC_OFFSET = '--layout-tree-elastic-offset'
const LAYOUT_TREE_SCROLL_REMAINDER = '--layout-tree-scroll-remainder'
const TOUCH_VELOCITY_WINDOW = 80

interface TouchSample {
  /** The finger's viewport coordinate. */
  y: number
  /** The input-event timestamp in milliseconds. */
  time: number
}

/** Estimates release scroll velocity from recent input, including acceleration, independently of handler timing. */
const getTouchVelocity = (samples: TouchSample[]) => {
  const last = samples[samples.length - 1]
  if (samples.length < 2) return 0

  // Fit position = a + b*t + c*t² with the last input at t=0, so b is its release velocity.
  // Normalizing time to the sampling window avoids poorly conditioned millisecond powers.
  const sums = samples.reduce(
    (sum, sample) => {
      const t = (sample.time - last.time) / TOUCH_VELOCITY_WINDOW
      const y = samples[0].y - sample.y
      return {
        t: sum.t + t,
        t2: sum.t2 + t ** 2,
        t3: sum.t3 + t ** 3,
        t4: sum.t4 + t ** 4,
        y: sum.y + y,
        ty: sum.ty + t * y,
        t2y: sum.t2y + t ** 2 * y,
      }
    },
    { t: 0, t2: 0, t3: 0, t4: 0, y: 0, ty: 0, t2y: 0 },
  )
  const count = samples.length
  const timeVariance = sums.t2 - (sums.t * sums.t) / count
  if (timeVariance <= 0) return 0
  const curveVariance = sums.t4 - (sums.t2 * sums.t2) / count
  const timeCurveCovariance = sums.t3 - (sums.t * sums.t2) / count
  const timePositionCovariance = sums.ty - (sums.t * sums.y) / count
  const curvePositionCovariance = sums.t2y - (sums.t2 * sums.y) / count
  const determinant = timeVariance * curveVariance - timeCurveCovariance ** 2
  // With only two points or nearly coincident timestamps, use a stable linear fit.
  const slope =
    count >= 3 && determinant > 1e-8
      ? (timePositionCovariance * curveVariance - curvePositionCovariance * timeCurveCovariance) / determinant
      : timePositionCovariance / timeVariance
  // Deceleration can reach zero, but must not extrapolate into an unobserved reversal.
  return Math.sign(slope) === Math.sign(samples[0].y - last.y) ? (slope * 1000) / TOUCH_VELOCITY_WINDOW : 0
}

/** Clamps native window scrolling to the vertical band of visible content. */
const useClampScroll = ({
  ref,
  viewportHeight,
  visibleTop,
  visibleBottom,
}: {
  /** The layout container that receives the temporary elastic transform. */
  ref: RefObject<HTMLElement | null>
  /** The viewport height, including any space occupied by the virtual keyboard. */
  viewportHeight: number
  /** The top of visible content relative to the layout container, or undefined when empty. */
  visibleTop: number | undefined
  /** The bottom of visible content relative to the layout container, or undefined when empty. */
  visibleBottom: number | undefined
}) => {
  const touchInProgress = useRef(false)
  const touchMoved = useRef(false)
  const touchStartScrollY = useRef(window.scrollY)
  const animationControls = useRef<AnimationPlaybackControls | null>(null)
  const animationScrollY = useRef(window.scrollY)
  const elasticOffset = useRef(0)
  const scrollRemainder = useRef(0)
  const touchSamples = useRef<TouchSample[]>([])
  const dragCarry = useRef(0)
  const momentumInProgress = useRef(false)
  const drag = useRef({
    startY: window.scrollY,
    startClientY: 0,
    clientY: 0,
    panOffset: null as number | null,
    suspended: false,
    pin: false,
    controlled: false,
    onThought: false,
  })
  const scrollSample = useRef({ y: window.scrollY, time: performance.now(), velocity: 0 })

  const geometry = useRef({ viewportHeight, visibleTop, visibleBottom })
  const updateBounds = useRef<(() => void) | null>(null)

  // Updating geometry must not discard the finger or restart its gesture recognition.
  useLayoutEffect(() => {
    geometry.current = { viewportHeight, visibleTop, visibleBottom }
    updateBounds.current?.()
  }, [viewportHeight, visibleTop, visibleBottom])

  useEffect(() => {
    const tree = ref.current
    let nativeScrollOverflowY: string | undefined
    let nativeScrollOverflowPriority = ''
    let nativeMomentumInProgress = false

    /** Lets new input or deliberate navigation take over from a stopped Android fling. */
    const restoreNativeScroll = () => {
      nativeMomentumInProgress = false
      if (nativeScrollOverflowY === undefined) return
      document.documentElement.style.setProperty('overflow-y', nativeScrollOverflowY, nativeScrollOverflowPriority)
      nativeScrollOverflowY = undefined
    }

    /** Stops Android's compositor fling rather than repeatedly correcting its next scroll frame. */
    const stopNativeMomentum = () => {
      if (!isAndroid || !nativeMomentumInProgress || nativeScrollOverflowY !== undefined) return
      const { style } = document.documentElement
      nativeScrollOverflowY = style.overflowY
      nativeScrollOverflowPriority = style.getPropertyPriority('overflow-y')
      // Early restoration lets Android resume its compositor fling. New input restores scrolling instead.
      style.overflowY = 'hidden'
    }

    /** Shares the elastic offset with the thought tree, footer, and navigation without rerendering them. */
    const setElasticOffset = (value: number) => {
      if (elasticOffset.current === value) return
      elasticOffset.current = value
      document.documentElement.style.setProperty(LAYOUT_TREE_ELASTIC_OFFSET, `${value}px`)
    }

    /** Preserves the fraction of a controlled scroll that the browser cannot represent in scrollY. */
    const setScrollRemainder = (value: number) => {
      if (scrollRemainder.current === value) return
      scrollRemainder.current = value
      document.documentElement.style.setProperty(LAYOUT_TREE_SCROLL_REMAINDER, `${value}px`)
    }

    /** Renders precise controlled positions while keeping the native scroll on whole pixels. */
    const setScrollPosition = (y: number) => {
      // A nonpositive remainder cannot extend the document's scrollable overflow below the footer.
      const rounded = Math.floor(y)
      if (window.scrollY !== rounded) {
        window.scrollTo({ left: window.scrollX, top: rounded, behavior: 'instant' })
      }
      const remainder = window.scrollY - y
      // Only compensate pixel rounding, never a competing native pan or bounce.
      setScrollRemainder(remainder > -1 && remainder <= 0 ? remainder : 0)
    }

    /** Keeps recent input positions, discarding the old direction when the finger reverses. */
    const sampleTouch = (touch: Touch, time: number) => {
      const samples = touchSamples.current
      const previous = samples[samples.length - 1]
      const beforeMoving = samples.reduce<typeof previous | undefined>(
        (lastMoving, sample) => (sample.y !== previous?.y ? sample : lastMoving),
        undefined,
      )
      const reversed = previous && beforeMoving && (touch.clientY - previous.y) * (previous.y - beforeMoving.y) < 0
      const recent = reversed ? [previous] : samples.filter(sample => time - sample.time <= TOUCH_VELOCITY_WINDOW)
      touchSamples.current = [...recent.filter(sample => sample.time < time), { y: touch.clientY, time }]
    }

    /** Stops the animation at its current visible position. */
    const stopAnimation = () => {
      const controls = animationControls.current
      animationControls.current = null
      controls?.stop()
    }

    /** Converts unresisted finger travel into progressively resisted displacement. */
    const rubberBand = (distance: number) => {
      const { viewportHeight } = geometry.current
      return (
        (distance * viewportHeight * RUBBER_BAND_COEFFICIENT) / (viewportHeight + distance * RUBBER_BAND_COEFFICIENT)
      )
    }

    /** Returns the logical scroll position and visible bounds, limited to reachable document coordinates. */
    const getBounds = () => {
      const { viewportHeight, visibleTop, visibleBottom } = geometry.current
      if (visibleTop === undefined || visibleBottom === undefined) return null
      const y = touchInProgress.current
        ? (drag.current.panOffset === null
            ? window.scrollY - scrollRemainder.current
            : drag.current.startY + drag.current.startClientY - drag.current.clientY + drag.current.panOffset) +
          dragCarry.current
        : window.scrollY - scrollRemainder.current
      const nativeMax = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
      // offsetTop is relative to the offset parent and omits outer safe-area padding.
      // Remove our transforms so elastic displacement and pixel rounding cannot move the bounds.
      const layoutTreeTop = ref.current
        ? ref.current.getBoundingClientRect().top + window.scrollY - elasticOffset.current - scrollRemainder.current
        : 0
      const toolbarBottom = document.getElementById('toolbar')?.getBoundingClientRect().bottom || 0
      const navRect = document.querySelector('[aria-label="nav"]')?.getBoundingClientRect()
      const footerRect = document.querySelector('[aria-label="footer"]')?.getBoundingClientRect()
      const navOffset = isAndroid ? elasticOffset.current : Math.min(0, elasticOffset.current)
      // Respect the nav's bottom inset, while retaining space for it when editing puts it below the viewport.
      const viewportBottomBoundary = Math.min(
        viewportHeight - (navRect?.height || 0),
        navRect ? navRect.top - navOffset : viewportHeight,
      )
      const viewportUsableHeight = Math.max(1, viewportBottomBoundary - toolbarBottom)
      const viewportAllowance = viewportUsableHeight * 0.8
      const minScrollY = Math.min(
        nativeMax,
        Math.max(0, layoutTreeTop + visibleTop - (toolbarBottom + viewportAllowance)),
      )
      const visibleContentBottom = Math.max(
        layoutTreeTop + visibleBottom,
        // The footer follows negative elastic displacement; bounds must use its untransformed position.
        footerRect
          ? footerRect.bottom + window.scrollY - Math.min(0, elasticOffset.current) - scrollRemainder.current
          : 0,
      )
      const maxScrollY = Math.min(
        nativeMax,
        Math.max(minScrollY, visibleContentBottom - (viewportBottomBoundary - viewportAllowance)),
      )
      const clampedScrollY = Math.min(maxScrollY, Math.max(minScrollY, y))
      // The real page edges already use UIScrollView's bounce. Avoid applying resistance twice there.
      const nativeOverscroll =
        !drag.current.controlled &&
        dragCarry.current === 0 &&
        ((minScrollY === 0 && y < 0) || (maxScrollY === nativeMax && y > nativeMax))
      const bounded = minScrollY > 0 || maxScrollY < nativeMax
      return { y, clampedScrollY, minScrollY, maxScrollY, bounded, nativeOverscroll }
    }

    /** Returns elastic displacement to a visible boundary with a fixed native scroll position. */
    const springBack = ({ offset, velocity, boundary }: { offset: number; velocity: number; boundary: number }) => {
      stopAnimation()
      momentumInProgress.current = false
      const anchor = Math.round(boundary)
      setScrollPosition(anchor)
      const initialOffset = offset + window.scrollY - boundary
      setScrollRemainder(0)
      setElasticOffset(initialOffset)
      animationScrollY.current = window.scrollY
      animationControls.current = animate(initialOffset, 0, {
        type: 'spring',
        stiffness: SPRING_STIFFNESS,
        damping: SPRING_DAMPING,
        velocity,
        restDelta: 0.1,
        restSpeed: 1,
        onUpdate: setElasticOffset,
        onComplete: () => {
          animationControls.current = null
          setElasticOffset(0)
        },
      })
    }

    /** Clamps desktop/Android immediately, and hands iOS native momentum to the boundary spring. */
    const clampScroll = () => {
      if (touchInProgress.current && ((!touchMoved.current && drag.current.pin) || drag.current.suspended)) {
        // A newly placed, stationary finger stops any queued native momentum as well as our spring.
        if (Math.abs(window.scrollY - touchStartScrollY.current) >= 0.5) {
          window.scrollTo({ left: window.scrollX, top: touchStartScrollY.current, behavior: 'instant' })
        }
        return
      }
      if (animationControls.current && !touchInProgress.current) {
        // A queued native momentum frame can arrive after scrollTo. Keep it from moving the spring's anchor.
        if (Math.abs(window.scrollY - animationScrollY.current) >= 0.5) {
          window.scrollTo({ left: window.scrollX, top: animationScrollY.current, behavior: 'instant' })
        }
        return
      }
      if (touchInProgress.current && drag.current.panOffset === null && window.scrollY !== touchStartScrollY.current) {
        // Preserve native pan-recognition slop, then use unresisted finger travel even past the physical page edge.
        drag.current.panOffset =
          window.scrollY -
          scrollRemainder.current -
          drag.current.startY -
          drag.current.startClientY +
          drag.current.clientY
      }
      const bounds = getBounds()
      if (!bounds) return
      const { y, clampedScrollY, nativeOverscroll } = bounds
      const rawOffset = clampedScrollY - y
      const now = performance.now()
      const elapsed = now - scrollSample.current.time
      const velocity = elapsed > 0 && elapsed < 80 ? ((y - scrollSample.current.y) / elapsed) * 1000 : 0
      momentumInProgress.current = momentumInProgress.current && elapsed < 80
      // A touchmove and its native scroll event can report the same position. Keep the last moving sample.
      if (y !== scrollSample.current.y) scrollSample.current = { y, time: now, velocity }

      if (hasElasticOverscroll && nativeOverscroll) {
        setElasticOffset(0)
        return
      }

      if (touchInProgress.current && drag.current.controlled) {
        setScrollPosition(clampedScrollY)
        if (hasElasticOverscroll) {
          setElasticOffset(Math.sign(rawOffset) * rubberBand(Math.abs(rawOffset)))
        } else {
          // Keep only the visible stretch beyond the top edge so a reversal follows the finger immediately.
          const resisted = elasticOffset.current + (rawOffset - elasticOffset.current) * 0.1
          const stretch = Math.max(0, Math.min(rawOffset, resisted, geometry.current.viewportHeight * 0.025))
          drag.current.startY += rawOffset - stretch
          setElasticOffset(stretch)
        }
        return
      }

      if (hasElasticOverscroll && touchInProgress.current) {
        const resisted = Math.sign(rawOffset) * rubberBand(Math.abs(rawOffset))
        setElasticOffset(rawOffset === 0 && dragCarry.current === 0 ? 0 : window.scrollY - clampedScrollY + resisted)
        return
      }

      if (Math.abs(rawOffset) >= 0.5) {
        if (hasElasticOverscroll && momentumInProgress.current) {
          // Momentum hits the edge at its current speed; applying the drag curve here would abruptly slow it down.
          springBack({ offset: rawOffset, velocity: -velocity, boundary: clampedScrollY })
        } else {
          stopNativeMomentum()
          window.scrollTo({ left: window.scrollX, top: clampedScrollY, behavior: 'instant' })
          setElasticOffset(0)
        }
      } else {
        setElasticOffset(0)
      }
    }

    /** Lets a new touch take over the current stretch without resetting it or inheriting spring velocity. */
    const onTouchStart = (event: TouchEvent) => {
      if (isAndroid) restoreNativeScroll()
      if (touchInProgress.current) {
        if (!drag.current.suspended && event.touches.length > 1) {
          drag.current.suspended = true
          touchStartScrollY.current = window.scrollY
        }
        return
      }
      const interrupted = animationControls.current !== null || momentumInProgress.current
      const bounds = getBounds()
      const target = event.target instanceof Element ? event.target : null
      // Take control from the first move. Correcting scrollY at the edge leaves UIKit's bounce or
      // Chromium's compositor pan running underneath, which makes the thoughts jump.
      // Even an unfocused thought is contenteditable. Letting UIKit pan it leaves native momentum
      // running under the return spring. Preserve native caret and selection drags in the active editor.
      const editable = target?.closest('[contenteditable]')
      const inactiveThought =
        hasElasticOverscroll && editable?.hasAttribute('data-editable') && editable !== document.activeElement
      const controlled = !!(
        event.touches.length === 1 &&
        bounds?.bounded &&
        target?.closest('#content-wrapper, [aria-label="footer"]') &&
        (!editable || inactiveThought) &&
        !target.closest('input, textarea, select, button, a, [data-scroll-at-edge]')
      )
      stopAnimation()
      momentumInProgress.current = false
      if (!hasElasticOverscroll && !controlled) {
        setElasticOffset(0)
        setScrollRemainder(0)
        return
      }
      touchInProgress.current = true
      touchMoved.current = false
      touchStartScrollY.current = window.scrollY
      drag.current = {
        startY: window.scrollY - scrollRemainder.current,
        startClientY: event.touches[0].clientY,
        clientY: event.touches[0].clientY,
        panOffset: controlled ? 0 : null,
        suspended: event.touches.length !== 1,
        pin: interrupted,
        onThought: !!inactiveThought,
        controlled,
      }
      const { viewportHeight } = geometry.current
      const distance = Math.abs(elasticOffset.current)
      // Invert the drag curve so subsequent native scroll deltas continue from this exact visible position.
      dragCarry.current = isAndroid
        ? -elasticOffset.current
        : (-Math.sign(elasticOffset.current) * distance * viewportHeight) /
          (RUBBER_BAND_COEFFICIENT * Math.max(1, viewportHeight - distance))
      scrollSample.current = {
        y: window.scrollY - scrollRemainder.current + dragCarry.current,
        time: performance.now(),
        velocity: 0,
      }
      touchSamples.current = [{ y: event.touches[0].clientY, time: event.timeStamp }]
    }

    /** Handles finger movement, claiming bounded content swipes before native panning starts. */
    const onTouchMove = (event: TouchEvent) => {
      if (!touchInProgress.current) return
      if (!drag.current.suspended && (event.defaultPrevented || event.touches.length !== 1)) {
        drag.current.suspended = true
        touchStartScrollY.current = window.scrollY
      }
      if (drag.current.suspended) return
      const touch = event.touches[0]
      if (drag.current.controlled) {
        const delta = touch.clientY - drag.current.startClientY
        const starting = !touchMoved.current
        // Preventing a tiny move on thought text also prevents UIKit from focusing on tap.
        // Claim the pan as soon as it reaches the tap threshold, before native momentum can start.
        if (starting && drag.current.onThought && Math.abs(delta) < TOUCH_SLOP) return
        event.preventDefault()

        // On a slow start WebKit may deliver the entire pan-recognition distance in one move.
        // Prompt input and interrupted stretches should follow the finger from the first pixel.
        const freshPan = starting && !drag.current.pin && !dragCarry.current
        if (
          hasElasticOverscroll &&
          freshPan &&
          event.timeStamp - touchSamples.current[0].time >= TOUCH_VELOCITY_WINDOW
        ) {
          if (Math.abs(delta) < TOUCH_SLOP) return
          // Limit the offset so a fast flick after a hold still tracks the finger.
          drag.current.panOffset = Math.sign(delta) * Math.min(Math.abs(delta), 2 * TOUCH_SLOP)
        }
      }
      touchMoved.current = true
      drag.current.clientY = touch.clientY
      sampleTouch(touch, event.timeStamp)
      // Wait for native pan recognition so touches consumed by editor gestures never become scrolling.
      if (drag.current.panOffset !== null) clampScroll()
    }

    /** Gives deliberate navigation priority over controlled scrolling. */
    const onIntentionalScroll = () => {
      if (isAndroid) restoreNativeScroll()
      stopAnimation()
      touchInProgress.current = false
      drag.current.controlled = false
      momentumInProgress.current = false
      dragCarry.current = 0
      setElasticOffset(0)
      setScrollRemainder(0)
    }

    /** Releases a drag into native momentum or a velocity-preserving return spring. */
    const onTouchEnd = (event: TouchEvent) => {
      if (event.touches.length > 0) return
      if (!touchInProgress.current) {
        if (isAndroid) nativeMomentumInProgress = event.type !== 'touchcancel'
        return
      }
      const bounds = getBounds()
      if (!bounds) {
        touchInProgress.current = false
        drag.current.controlled = false
        return
      }
      const { y, clampedScrollY, nativeOverscroll } = bounds
      const rawOffset = clampedScrollY - y
      const carried = dragCarry.current !== 0
      const controlled = drag.current.controlled && touchMoved.current
      // A final changed touch can contain movement not delivered by touchmove. A stationary release
      // must not dilute the last moving velocity merely because the finger lifted between input frames.
      const finalTouch = event.changedTouches[0]
      if (finalTouch && finalTouch.clientY !== drag.current.clientY) sampleTouch(finalTouch, event.timeStamp)
      // Age the latest input separately so a short release gap cannot discard the history needed for its velocity.
      const lastTouch = touchSamples.current[touchSamples.current.length - 1]
      const recentTouches =
        lastTouch && event.timeStamp - lastTouch.time < TOUCH_VELOCITY_WINDOW
          ? touchSamples.current.filter(sample => lastTouch.time - sample.time <= TOUCH_VELOCITY_WINDOW)
          : []
      const touchVelocity = getTouchVelocity(recentTouches)
      const nativeVelocity =
        performance.now() - scrollSample.current.time < TOUCH_VELOCITY_WINDOW ? scrollSample.current.velocity : 0
      const velocity =
        event.type === 'touchcancel' || drag.current.suspended || (drag.current.controlled && !touchMoved.current)
          ? 0
          : drag.current.panOffset !== null
            ? touchVelocity
            : nativeVelocity
      touchInProgress.current = false
      drag.current.controlled = false
      dragCarry.current = 0
      momentumInProgress.current = event.type !== 'touchcancel' && Math.abs(velocity) > 1

      if (nativeOverscroll) return
      if (isAndroid && elasticOffset.current) {
        springBack({ offset: elasticOffset.current, velocity: 0, boundary: clampedScrollY })
      } else if (hasElasticOverscroll && Math.abs(rawOffset) >= 0.5) {
        const offset = Math.sign(rawOffset) * rubberBand(Math.abs(rawOffset))
        // The derivative of the resistance curve converts native scroll speed into visible content speed.
        const resistance =
          RUBBER_BAND_COEFFICIENT /
          (1 + (Math.abs(rawOffset) * RUBBER_BAND_COEFFICIENT) / geometry.current.viewportHeight) ** 2
        springBack({ offset, velocity: -velocity * resistance, boundary: clampedScrollY })
      } else if (carried || controlled) {
        // Continue a controlled or interrupted drag with the normal UIScrollView decay.
        setElasticOffset(0)
        setScrollPosition(clampedScrollY)
        // Lifting a settled finger can produce a tiny, fast movement in touchmove or touchend.
        // Its fitted velocity must not turn that release jitter into a new coast.
        if (recentTouches.length < 2 || Math.abs(recentTouches[0].y - lastTouch.y) < TOUCH_SLOP) {
          momentumInProgress.current = false
          return
        }
        animationScrollY.current = window.scrollY
        const target = clampedScrollY + (velocity * DECELERATION_TIME_CONSTANT) / 1000
        const controls = animate(clampedScrollY, target, {
          type: 'inertia',
          velocity,
          power: DECELERATION_TIME_CONSTANT / 1000,
          timeConstant: DECELERATION_TIME_CONSTANT,
          restDelta: 0.1,
          restSpeed: 1,
          onUpdate: value => {
            // Motion may sample a final frame during stop(); cancellation must not launch a replacement spring.
            if (!animationControls.current) return
            const bounds = getBounds()
            if (!bounds) return
            const bounded = Math.min(bounds.maxScrollY, Math.max(bounds.minScrollY, value))
            if (hasElasticOverscroll && bounded !== value) {
              // The decay's exact derivative preserves speed when crossing a newly measured boundary.
              springBack({
                offset: bounded - value,
                velocity: -((target - value) * 1000) / DECELERATION_TIME_CONSTANT,
                boundary: bounded,
              })
              return
            }
            setScrollPosition(bounded)
            animationScrollY.current = window.scrollY
            if (bounded !== value) {
              stopAnimation()
              momentumInProgress.current = false
            }
          },
          onComplete: () => {
            // A final inertia frame can start a spring; only the current animation may clear it.
            if (animationControls.current !== controls) return
            animationControls.current = null
            momentumInProgress.current = false
            setElasticOffset(0)
          },
        })
        animationControls.current = controls
      } else {
        setElasticOffset(0)
      }
    }

    updateBounds.current = () => {
      const bounds = getBounds()
      // WebKit decides whether to pan at touchstart. Waiting for a move large enough to rule out
      // a tap lets the compositor start scrolling underneath a swipe on an unfocused editable.
      if (hasElasticOverscroll) tree?.toggleAttribute('data-clamp-scroll', !!bounds?.bounded)
      // Inertia checks fresh bounds each frame. Compare a spring's native anchor on the same pixel
      // grid as its bounds, so an unchanged fractional boundary cannot cancel a valid return.
      if (
        animationControls.current &&
        bounds &&
        (momentumInProgress.current ||
          (animationScrollY.current >= Math.round(bounds.minScrollY) &&
            animationScrollY.current <= Math.round(bounds.maxScrollY)))
      )
        return
      // Measurements must not discard native coasting before it reaches a visible boundary.
      if (animationControls.current) momentumInProgress.current = false
      stopAnimation()
      if (!touchInProgress.current) setElasticOffset(0)
      clampScroll()
    }
    updateBounds.current()
    // Android can receive touch events even when Chrome reports a fine primary pointer.
    if (hasElasticOverscroll || isAndroid) {
      window.addEventListener('touchstart', onTouchStart, { passive: true })
      window.addEventListener('touchmove', onTouchMove, { passive: false })
      window.addEventListener('em-scroll', onIntentionalScroll)
      window.addEventListener('wheel', onIntentionalScroll, { passive: true })
      window.addEventListener('keydown', onIntentionalScroll)
      window.addEventListener('touchend', onTouchEnd, { passive: true })
      window.addEventListener('touchcancel', onTouchEnd, { passive: true })
    }
    window.addEventListener('scroll', clampScroll, { passive: true })
    return () => {
      window.removeEventListener('touchstart', onTouchStart)
      window.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('em-scroll', onIntentionalScroll)
      window.removeEventListener('wheel', onIntentionalScroll)
      window.removeEventListener('keydown', onIntentionalScroll)
      window.removeEventListener('touchend', onTouchEnd)
      window.removeEventListener('touchcancel', onTouchEnd)
      window.removeEventListener('scroll', clampScroll)
      restoreNativeScroll()
      tree?.removeAttribute('data-clamp-scroll')
      updateBounds.current = null
      stopAnimation()
      touchInProgress.current = false
      drag.current.controlled = false
      dragCarry.current = 0
      momentumInProgress.current = false
      setElasticOffset(0)
      setScrollRemainder(0)
    }
  }, [ref])

  return {
    transform: `translateY(calc(var(${LAYOUT_TREE_ELASTIC_OFFSET}, 0px) + var(${LAYOUT_TREE_SCROLL_REMAINDER}, 0px)))`,
  }
}

export default useClampScroll
