import { animate, motion, useMotionValue, useTransform } from 'motion/react'
import { RefObject, useCallback, useEffect, useMemo, useRef } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { css } from '../../../styled-system/css'
import { token } from '../../../styled-system/tokens'
import Command from '../../@types/Command'
import { toggleHelpGenieActionCreator as toggleHelpGenie } from '../../actions/toggleHelpGenie'
import { isTouch } from '../../browser'
import { formatKeyboardShortcut, gestureString } from '../../commands'
import commandEmitter from '../../stores/commandEmitter'
import gestureStore from '../../stores/gestureStore'
import durations from '../../util/durations'
import GestureDiagram from '../GestureDiagram'
import NotificationSurface from '../Notifications/NotificationSurface'
import CircleButton from '../dialog/CircleButton'
import ChevronRightIcon from '../icons/ChevronRightIcon'
import InfoGenieIcon from '../icons/InfoGenieIcon'
import LightGroup from '../liminal/LightGroup'
import RadialLight from '../liminal/RadialLight'

interface PinnedCommandTooltipProps {
  /** The command selected by the learning widget. */
  command: Command
  /** Connects the ring button with this interactive tooltip. */
  id: string
  /** Whether the tooltip is expanded. */
  isOpen: boolean
  /** Closes the tooltip after its fade. */
  onClose: () => void
  /** Reports the surface opacity so the ring can scale with it. */
  onOpacityChange: (opacity: number) => void
  /** Reveals this command's detail page without executing it. */
  onReveal: () => void
  /** The ring button. A press on it is not a press outside the tooltip: the ring toggles the tooltip itself. */
  ringRef: RefObject<HTMLElement | null>
  /** The row of genie and text, which the ring measures to line its center up with the row's. */
  rowRef: RefObject<HTMLDivElement | null>
  /** How far the enlarged ring reaches in from the right edge of the screen, in px. The row keeps its text clear of it. */
  ringFootprint: number
}

/**
 * Dismisses the tooltip when the user taps outside it, while it is open.
 *
 * The tooltip lets pointer events through so its gesture can be traced on the page beneath, so a press that starts a
 * trace looks like a tap when it goes down. Rather than classify the press itself, this waits for it to end and asks
 * what MultiGesture made of it: a press during which the gesture store recorded a gesture was a trace, and leaves the
 * tooltip open. A press the browser cancels was taken over as a scroll, and also leaves it open. Any other press that
 * ends outside the tooltip and the ring was a tap, and dismisses it. The ring toggles the tooltip itself.
 */
const useDismissOnOutsideTap = (isOpen: boolean, insideRefs: RefObject<HTMLElement | null>[], dismiss: () => void) => {
  // The press in progress outside the tooltip, and whether it has drawn a gesture yet. Null between presses.
  const press = useRef<{ traced: boolean } | null>(null)

  gestureStore.useEffect(
    useCallback(({ gesture }: { gesture: string }) => {
      if (press.current && gesture) press.current.traced = true
    }, []),
  )

  useEffect(() => {
    if (!isOpen) return

    /** Starts watching a press that went down outside the tooltip and the ring. */
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null
      press.current = target && !insideRefs.some(ref => ref.current?.contains(target)) ? { traced: false } : null
    }

    /** Dismisses if the press ended without drawing a gesture. */
    const handlePointerUp = () => {
      if (press.current && !press.current.traced) dismiss()
      press.current = null
    }

    /** A cancelled press was taken over by the browser or the OS, such as for a scroll. It is not a tap. */
    const handlePointerCancel = () => {
      press.current = null
    }

    document.addEventListener('pointerdown', handlePointerDown, true)
    document.addEventListener('pointerup', handlePointerUp, true)
    document.addEventListener('pointercancel', handlePointerCancel, true)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true)
      document.removeEventListener('pointerup', handlePointerUp, true)
      document.removeEventListener('pointercancel', handlePointerCancel, true)
    }
  }, [isOpen, insideRefs, dismiss])
}

/**
 * The command's gesture, drawn large with its own glow behind it. Portrait only: there is no landscape design for the
 * diagram yet. It sits in the surface's content layer so the blur, gradient, fade, and inert state cover it, but the
 * surface passes pointer events through, so a trace that starts over it reaches the thoughtspace instead of the
 * swipe-to-dismiss handler. The glow is positioned relative to the diagram box so the two stay aligned on every device.
 * Sizes were tuned against the design at 393pt.
 *
 * When any other gesture is rejected while the tooltip is open, the diagram blinks twice to point at the
 * gesture it is waiting for. The diagram dips to 30% opacity and its glow, more gently, to 75%. Opacity is not motion,
 * so the blink plays under reduced motion too.
 */
const PinnedCommandGestureDiagram = ({ gesture }: { gesture: string }) => {
  // One value drives both, from 0 (at rest) to 1 (dimmest), and each element maps it to its own opacity.
  const blink = useMotionValue(0)
  const diagramOpacity = useTransform(blink, value => 1 - 0.7 * value)
  const glowOpacity = useTransform(blink, value => 1 - 0.25 * value)

  // Play the blink each time a gesture is rejected. handleGestureEnd runs outside React, so it announces each rejection
  // on commandEmitter, and this effect subscribes to it once, on mount. It does not re-run as the blink plays: blink is
  // a motion value that stays the same object, listed only because the hooks lint rule requires it.
  useEffect(() => {
    // The blink in progress, if any, so that another rejection can restart it and unmounting can stop it.
    let animation: { stop: () => void } | undefined
    /** Blinks the diagram for a rejected gesture, restarting if one is already playing. */
    const playBlink = () => {
      animation?.stop()
      animation = animate(blink, [0, 1, 0, 1, 0], {
        duration: (durations.get('mediumPulse') * 2) / 1000,
        ease: 'easeInOut',
      })
    }
    commandEmitter.on('pinnedGestureRejected', playBlink)
    return () => {
      commandEmitter.off('pinnedGestureRejected', playBlink)
      animation?.stop()
    }
  }, [blink])

  return (
    <div
      data-testid='pinned-command-gesture'
      aria-hidden
      className={css({
        position: 'relative',
        hideFrom: 'lg',
        width: '50.9vw',
        aspectRatio: '1 / 1',
        marginBottom: '40px',
        // Tuned against the design at 393pt: the diagram overhangs the content padding slightly.
        marginLeft: '21.33px',
        translate: '0 14.22px',
      })}
    >
      <LightGroup
        opacity={glowOpacity}
        className={css({
          zIndex: -1,
          left: '-128%',
          top: '-86.86%',
          width: '290%',
          aspectRatio: '1765 / 1459',
        })}
      >
        <RadialLight
          x='37.69%'
          y='61.04%'
          rx='45.3%'
          ry='47.65%'
          rotate={-10.7}
          color='rgb(56, 81, 78)'
          peak={0.2077}
        />
        <RadialLight
          x='67.71%'
          y='61.33%'
          rx='35.96%'
          ry='46.62%'
          rotate={-90}
          color='rgb(115, 165, 160)'
          peak={0.1468}
        />
        <RadialLight
          x='60.75%'
          y='39.05%'
          rx='40.46%'
          ry='41.56%'
          rotate={-27.2}
          color='rgb(123, 176, 171)'
          peak={0.1346}
        />
      </LightGroup>
      {/* The diagram blinks on its own layer so that its glow can blink more gently. */}
      <motion.div className={css({ width: '100%', height: '100%' })} style={{ opacity: diagramOpacity }}>
        <GestureDiagram
          path={gesture}
          // Inline rather than a className: GestureDiagram sets height: auto in its own class, and cx cannot make a
          // second class that sets height win over it.
          style={{ width: '100%', height: '100%' }}
          // Each gesture has its own bounds, so anchor the drawing to the box's bottom-left rather than centering
          // it; the left edge and the gap to the text then hold for every command.
          preserveAspectRatio='xMinYMax meet'
          size={150}
          arrowSize={1}
          // Thinner than the Command Universe detail page's 12, which was tuned for a 130px box; at this size the
          // design's stroke is about 7% of the diagram's width.
          strokeWidth={7}
          arrowhead='outlined-wide'
          chevronApexAngle={80}
          chevronSize={2.2}
          cornerRadius={12}
          color='#ffffff'
          gradient={{ from: 'rgba(88, 181, 212, 0.45)', to: 'rgba(255, 255, 255, 1)' }}
          glow={false}
        />
      </motion.div>
    </div>
  )
}

/** The learning genie: the same button as the Command Universe header's Help. It lets the help genie out, or puts it back. */
const LearningGenieButton = () => {
  const dispatch = useDispatch()
  const genieVisible = useSelector(state => state.helpGenie.visible)
  const genieUnavailable = useSelector(state => state.helpGenie.unavailable)

  return (
    <div className={css({ flex: 'none', translate: '0px 0px' })}>
      <CircleButton
        ariaLabel='Help'
        size='28.44px'
        pressed={genieVisible}
        disabled={genieUnavailable}
        onClick={() => dispatch(toggleHelpGenie({}))}
      >
        <InfoGenieIcon
          size={24}
          fill={token('colors.pinnedCommandGenieIcon')}
          className={css({ width: '21.33px', height: '21.33px' })}
        />
      </CircleButton>
    </div>
  )
}

/**
 * The command's name, as a button that opens its Command Universe detail page, followed by a chevron.
 *
 * The name's last word and the chevron share a no-break span, so the chevron can never wrap onto a line of its own. A
 * break opportunity always exists before an inline box, whatever character precedes it, so a word joiner or a
 * non-breaking space cannot do this.
 */
const PinnedCommandTooltipTitle = ({ label, onClick }: { label: string; onClick: () => void }) => {
  const lastSpace = label.lastIndexOf(' ')
  // Every word but the last, which may wrap freely.
  const labelHead = lastSpace === -1 ? '' : label.slice(0, lastSpace + 1)
  // The last word, which stays on the chevron's line.
  const labelTail = lastSpace === -1 ? label : label.slice(lastSpace + 1)

  return (
    <button
      type='button'
      onPointerDown={event => event.preventDefault()}
      onClick={onClick}
      className={css({
        // Plain block text rather than a flex row, so a wrapping title keeps the chevron in the text flow after
        // its last word instead of centering it beside the whole block.
        display: 'block',
        padding: 0,
        border: 0,
        background: 'transparent',
        color: 'pinnedCommandTitle',
        fontFamily: 'inherit',
        fontSize: '16px',
        fontWeight: '700',
        lineHeight: 1.3,
        textAlign: 'left',
        // Avoid a short last line, so a wrap breaks the title earlier rather than leaving one word behind.
        textWrap: 'pretty',
        cursor: 'pointer',
      })}
    >
      {labelHead}
      <span className={css({ whiteSpace: 'nowrap' })}>
        {labelTail}
        {/* The chevron is sized in em so it follows the title's font size, and vertical-align lifts its inline
        box so the chevron's center sits on the caps' center: the chevron is 0.532em above the box bottom, the
        cap center 0.345em above the baseline, in Radio Canada Big. currentColor and a matching drop shadow
        give it the label's color and glow. */}
        <ChevronRightIcon
          size={20}
          strokeWidth={2}
          fill='currentColor'
          className={css({
            display: 'inline-block',
            width: '1.111em',
            height: '1.111em',
            verticalAlign: '-0.187em',
            marginLeft: '5.6px',
            filter: 'drop-shadow(0 0 4px {colors.fgOverlay40})',
            opacity: '1',
          })}
        />
      </span>
    </button>
  )
}

/**
 * How to activate the command. Touch devices practice the gesture and other devices the shortcut; a command with
 * neither is only reachable from the Command Universe, so it points there. Over the Mobile Command Universe nothing can
 * be activated: a trace there is a dry run, and shortcuts do not run. The gradient is painted as the background
 * and clipped to the glyphs, as on the Command Universe detail page's gesture caption.
 */
const PinnedCommandTooltipSubtitle = ({ command }: { command: Command }) => {
  const gesture = gestureString(command)
  const keyboard = command.keyboardDisplay ?? command.keyboard
  const inCommandUniverse = useSelector(state => !!state.showCommandUniverse)
  const shortcut = keyboard ? formatKeyboardShortcut(keyboard) : null
  const instruction =
    isTouch && gesture
      ? inCommandUniverse
        ? 'Trace the gesture to practice.'
        : 'Trace the gesture to activate.'
      : shortcut
        ? inCommandUniverse
          ? `Close Commands, then press ${shortcut} to activate.`
          : `Press ${shortcut} to activate.`
        : 'Open it in the Command Universe to learn more.'

  return (
    <span
      className={css({
        backgroundImage:
          'linear-gradient(158deg, token(colors.pinnedCommandInstructionGradientStart) 0%, token(colors.pinnedCommandInstructionGradientEnd) 100%)',
        backgroundClip: 'text',
        color: 'transparent',
        WebkitTextFillColor: 'transparent',
        opacity: '1',
        fontSize: '12.44px',
        fontWeight: '600',
        lineHeight: 1.4,
      })}
    >
      {instruction}
    </span>
  )
}

/**
 * The pinned command's expanded overlay: its gesture drawn large in portrait, its name, a link to its detail page, and
 * how to activate it. Its sizes are px at the default font size (DEFAULT_FONT_SIZE, 16px) rather than rem, so it does
 * not scale with the user's font size setting, like the ring it is anchored to.
 */
const PinnedCommandTooltip = ({
  command,
  id,
  isOpen,
  onClose,
  onOpacityChange,
  onReveal,
  ringRef,
  rowRef,
  ringFootprint,
}: PinnedCommandTooltipProps) => {
  const surfaceRef = useRef<{ dismiss: () => void }>(null)
  const tooltipRef = useRef<HTMLElement>(null)
  // A press on the tooltip or the ring is not a press outside.
  const insideRefs = useMemo(() => [tooltipRef, ringRef], [ringRef])
  const gesture = gestureString(command)

  /** Fades the surface out, then closes the tooltip. */
  const dismiss = useCallback(() => surfaceRef.current?.dismiss(), [])
  useDismissOnOutsideTap(isOpen, insideRefs, dismiss)

  const inCommandUniverse = useSelector(state => !!state.showCommandUniverse)
  // Like the other surfaces that show a command's label, the tooltip reads its labelInverse while the command is
  // active, e.g. Close Portal.
  const label = useSelector(state =>
    command.labelInverse && command.isActive?.(state) ? command.labelInverse : command.label,
  )
  // A gesture is in progress on the page beneath: the user is practicing. Dim everything but the diagram.
  const isTracing = gestureStore.useSelector(state => state.gesture !== '')

  return (
    <NotificationSurface
      ref={surfaceRef}
      anchor={{ base: 'bottom-full', lg: 'bottom-right' }}
      glow={
        // Much larger than the tooltip, and mostly off screen, so that only its bright band shows. On a phone in portrait it scales with the width of the screen, and otherwise with the height, up to its size on a phone in landscape.
        <LightGroup
          className={css({
            width: { base: '379.2vw', lg: 'min(279.1vh, 1150px)' },
            aspectRatio: '3641 / 1698',
            bottom: {
              base: 'calc(-53.5vw + env(safe-area-inset-bottom))',
              lg: 'calc(max(-46.9vh, -193.2px) + env(safe-area-inset-bottom))',
            },
            left: { base: '-119.2vw', lg: 'auto' },
            right: { base: 'auto', lg: 'max(-113.5vh, -467.6px)' },
          })}
        >
          <RadialLight
            x='45.24%'
            y='49.22%'
            rx='35.42%'
            ry='23.76%'
            rotate={-4.6}
            color='rgb(1, 255, 255)'
            peak={0.0558}
          />
          <RadialLight
            x='53.51%'
            y='67.02%'
            rx='28.33%'
            ry='30.88%'
            rotate={1.6}
            color='rgb(195, 162, 255)'
            peak={0.3292}
          />
          <RadialLight
            x='51.81%'
            y='34.52%'
            rx='51.35%'
            ry='33.5%'
            rotate={8.5}
            color='rgb(99, 144, 255)'
            peak={0.0882}
          />
          <RadialLight
            x='66.74%'
            y='61.33%'
            rx='22.23%'
            ry='28.05%'
            rotate={11.3}
            color='rgb(255, 213, 242)'
            peak={0.22}
          />
          <RadialLight
            x='84.01%'
            y='68.6%'
            rx='27.66%'
            ry='29.38%'
            rotate={-14.5}
            color='rgb(84, 232, 255)'
            peak={0.076}
          />
          <RadialLight
            x='27.03%'
            y='60.33%'
            rx='14.79%'
            ry='40.5%'
            rotate={6.4}
            color='rgb(82, 255, 246)'
            peak={0.0845}
          />
          <RadialLight
            x='72.19%'
            y='50.52%'
            rx='22.9%'
            ry='27.31%'
            rotate={6.9}
            color='rgb(169, 228, 255)'
            peak={0.1992}
          />
          <RadialLight
            x='34.97%'
            y='60.82%'
            rx='24.94%'
            ry='38.86%'
            rotate={19.4}
            color='rgb(220, 202, 255)'
            peak={0.1963}
          />
        </LightGroup>
      }
      aboveDialogs
      isVisible={isOpen}
      onDismiss={onClose}
      onOpacityChange={onOpacityChange}
      dimmed={isTracing}
      // Over the Command Universe a press that fell through would land on the dialog's backdrop and close it.
      pointerEventsPassThrough={!inCommandUniverse}
    >
      <section
        ref={tooltipRef}
        id={id}
        role='dialog'
        aria-label={`Gesture for ${label}`}
        aria-hidden={!isOpen}
        inert={!isOpen}
        className={css({
          display: 'flex',
          flexDirection: 'column',
          userSelect: 'none',
          WebkitTouchCallout: 'none',
          width: '100%',
          maxWidth: '384px',
          marginLeft: { base: 0, lg: 'auto' },
          alignItems: 'flex-start',
          textAlign: 'left',
          fontFamily: 'radioCanada',
        })}
      >
        {gesture ? <PinnedCommandGestureDiagram gesture={gesture} /> : null}

        {/* The only interactive region: the surface passes pointer events through elsewhere. One row, vertically centered, so the genie, the text, and the ring in the corner read as a single unit. The ring lines its center up with this row's, and the right padding keeps the text clear of the enlarged ring. */}
        <div
          ref={rowRef}
          className={css({
            display: 'flex',
            position: 'relative',
            alignItems: 'center',
            transition: 'opacity {durations.fast} ease',
            // A fixed height keeps the row's center in the same place however the text wraps; wrapped text overflows
            // the row symmetrically.
            height: '48px',
            translate: '0 -6.22px',
            gap: '16px',
          })}
          style={{
            // Reserve what the enlarged ring covers, plus a gap, less the surface's own 1.5rem side padding that already
            // keeps the text off the edge of the screen.
            paddingRight: `calc(${ringFootprint}px + 8px - 1.5rem)`,
            // Dims with the surface while the user traces, through the row's opacity transition.
            opacity: isTracing ? 0.5 : 1,
            pointerEvents: isOpen ? 'auto' : 'none',
          }}
        >
          <LearningGenieButton />
          {/* Title and subtitle, tuned against the design. */}
          <div
            className={css({
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-start',
              gap: '1.78px',
            })}
          >
            <PinnedCommandTooltipTitle label={label} onClick={onReveal} />
            <PinnedCommandTooltipSubtitle command={command} />
          </div>
        </div>
      </section>
    </NotificationSurface>
  )
}

export default PinnedCommandTooltip
