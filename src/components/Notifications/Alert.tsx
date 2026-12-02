import { FC, PropsWithChildren, ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { css } from '../../../styled-system/css'
import { token } from '../../../styled-system/tokens'
import State from '../../@types/State'
import { alertActionCreator } from '../../actions/alert'
import { clearMulticursorsActionCreator as clearMulticursors } from '../../actions/clearMulticursors'
import { deleteResumableFile } from '../../actions/importFiles'
import { isTouch } from '../../browser'
import { AlertType, LongPressState, TOOLBAR_BUTTON_PADDING_TOP } from '../../constants'
import alertStore from '../../stores/alertStore'
import syncStatusStore from '../../stores/syncStatusStore'
import viewportStore, { isTablet } from '../../stores/viewportStore'
import fastClick from '../../util/fastClick'
import textBackdropPath, { TextLine } from '../../util/textBackdropPath'
import RedoIcon from '../RedoIcon'
import UndoIcon from '../UndoIcon'
import CloseIcon from '../icons/CloseIcon'
import NotificationSurface from './NotificationSurface'

/** A link under the alert's text that dismisses it, or cancels the import or multiselect it reports. */
interface AlertAction {
  label: string
  onClick: () => void
}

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

/** How far the backdrop is blurred (px). Its edge fades over about three times this distance. */
const BACKDROP_BLUR = 12

/** How far the backdrop extends past the end of each line, and above and below it (px), so the blur fades out clear of the text. */
const BACKDROP_PAD_X = 48
const BACKDROP_PAD_Y = 22

/**
 * How far the backdrop's SVG reaches past the screen's top and left edges (px). The blur fades every edge of the shape,
 * so the edges along the screen's own edges are drawn offscreen, where their fade cannot be seen.
 */
const BACKDROP_OFFSCREEN = BACKDROP_BLUR * 3

/**
 * While enabled, measures the lines of text inside the element given textRef, and draws a dark shape fitted to them into the path
 * given pathRef: a staircase that runs from the screen's left edge to the end of each line. The shape covers only the
 * text, so a short alert does not darken the thoughts and toolbar beside it, and the end of a long title is not left
 * over a toolbar icon.
 *
 * Block elements report the width of their container rather than of their text, so each text node's lines are measured
 * with a Range, along with each icon.
 *
 * The shape is measured after each render and whenever the text's box changes size, such as when a web font finishes
 * loading or the font size changes. ResizeObserver has caused trouble here before (#3356): a callback that set React
 * state changed the layout of the very element it observed, so the browser reported "ResizeObserver loop completed with
 * undelivered notifications". This callback cannot do that. It sets no state, so nothing re-renders, and it writes only
 * attributes of an SVG that is absolutely positioned in another layer, so the text's layout never changes.
 */
const useTextBackdrop = (enabled: boolean) => {
  const textRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const pathRef = useRef<SVGPathElement>(null)

  const measure = useCallback(() => {
    const text = textRef.current
    const svg = svgRef.current
    const path = pathRef.current
    // The SVG's layer spans the surface from the screen's top-left corner, so it is the origin of the shape.
    const layer = svg?.parentElement
    if (!text || !svg || !path || !layer) return

    // The SVG starts offscreen, so its own coordinates are offset from the layer's by that margin. The shape's top and
    // left edges, at the SVG's 0, are then offscreen too.
    const layerRect = layer.getBoundingClientRect()
    const origin = { top: layerRect.top - BACKDROP_OFFSCREEN, left: layerRect.left - BACKDROP_OFFSCREEN }
    const range = document.createRange()
    const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT)
    const rects: DOMRect[] = []
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim()) continue
      range.selectNodeContents(node)
      rects.push(...range.getClientRects())
    }
    text.querySelectorAll('svg').forEach(icon => rects.push(icon.getBoundingClientRect()))

    const lines: TextLine[] = rects
      .filter(rect => rect.width > 0 && rect.height > 0)
      .map(rect => ({ top: rect.top - origin.top, bottom: rect.bottom - origin.top, right: rect.right - origin.left }))
    const right = Math.max(0, ...lines.map(line => line.right)) + BACKDROP_PAD_X
    const bottom = Math.max(0, ...lines.map(line => line.bottom)) + BACKDROP_PAD_Y

    path.setAttribute('d', textBackdropPath(lines, { padX: BACKDROP_PAD_X, padY: BACKDROP_PAD_Y }))
    // Room for the blur beyond the shape's right and bottom edges.
    svg.setAttribute('width', String(Math.ceil(right + BACKDROP_OFFSCREEN)))
    svg.setAttribute('height', String(Math.ceil(bottom + BACKDROP_OFFSCREEN)))
  }, [])

  // Every render may change the text, so the shape is redrawn before the browser paints.
  useLayoutEffect(measure)

  // The text is rendered only while the alert is shown, so the observer is attached each time the backdrop is enabled.
  useEffect(() => {
    if (!enabled || !textRef.current) return
    const observer = new ResizeObserver(measure)
    observer.observe(textRef.current)
    return () => observer.disconnect()
  }, [enabled, measure])

  return { textRef, svgRef, pathRef }
}

/**
 * Whether the alert sits in the top-left corner beside the toolbar, which a tablet or larger keeps in view, rather than
 * across the top of a phone's screen. Decided from the device and the viewport rather than with a media query, because
 * a phone held in landscape is as wide as a tablet; isTablet tells them apart by the shorter dimension. It reads the
 * viewport store itself, so the selector only subscribes to the store and re-runs on rotation or resize.
 */
const useBesideToolbar = () => viewportStore.useSelector(() => !isTouch || isTablet())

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

/** The action beside the toolbar: a faint "× Clear" or "× Cancel" on its own row, like the Tip's Clear. */
const AlertActionButton = ({ action }: { action: AlertAction }) => (
  <div
    className={css({
      display: 'flex',
      alignItems: 'center',
      gap: '6px',
      marginTop: '0.4375rem',
      cursor: 'pointer',
      fontFamily: 'radioCanada',
      fontSize: '0.6875rem',
      lineHeight: 1.2,
      color: 'color-mix(in srgb, {colors.fg} 50%, transparent)',
      textShadow: '0 0 6px color-mix(in srgb, {colors.fg} 25%, transparent)',
      opacity: 0.7,
      WebkitTapHighlightColor: 'transparent',
      transition: 'opacity {durations.fast} ease',
      _hover: { opacity: 1 },
      _active: { opacity: 0.5 },
    })}
    {...fastClick(action.onClick)}
  >
    <CloseIcon size={7} className={css({ opacity: 0.9, mixBlendMode: 'plus-lighter' })} />
    <span>{action.label}</span>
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
  const besideToolbar = useBesideToolbar()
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
  const { textRef, svgRef, pathRef } = useTextBackdrop(mounted && besideToolbar)

  /** Clears the alert. The surface then fades out, however the alert was cleared. */
  const onClose = useCallback(() => {
    dispatch(alertActionCreator(null))
  }, [dispatch])

  const { startTimer, clearTimer } = useDelayedEffect(onClose, alert?.clearDelay)

  if (!mounted || !shown.current) return null

  const { alertType, clearDelay, importFileId, subtitle } = shown.current.alert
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
        !isTouch && clearDelay != null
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
        isVisible={isVisible}
        // A multiselect is cancelled with its Cancel link, not by swiping the alert away.
        swipeToDismiss={!multicursor}
        pointerEventsPassThrough={isDragging}
        onDismiss={onClose}
        onHidden={onHidden}
        // Beside the toolbar, the text sits on a dark shape fitted to it, so it stays legible over the toolbar's icons
        // and the thoughts without darkening the rest of the corner.
        backdrop={
          besideToolbar && (
            <svg
              ref={svgRef}
              aria-hidden
              className={css({
                position: 'absolute',
                top: -BACKDROP_OFFSCREEN,
                left: -BACKDROP_OFFSCREEN,
                overflow: 'visible',
                pointerEvents: 'none',
                filter: `blur(${BACKDROP_BLUR}px)`,
              })}
            >
              <path ref={pathRef} className={css({ fill: 'bg' })} />
            </svg>
          )
        }
      >
        <div
          ref={textRef}
          className={css({
            display: 'flex',
            flexDirection: 'column',
            alignItems: besideToolbar ? 'flex-start' : 'center',
            maxWidth: besideToolbar ? '28rem' : '30em',
          })}
          // Beside the toolbar, the title starts as far down as the toolbar's icons do. Its line is about as tall as an
          // icon, and both scale with the font size, so their centres stay level at every font size.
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
                <Icon className={css({ cursor: 'default', opacity: 0.7 })} size={iconSize} fill={token('colors.fg')} />
              )
            }
          >
            {shown.current.value}
          </AlertTitle>

          {besideToolbar ? (
            <>
              {subtitle && <AlertSubtitle besideToolbar>{subtitle}</AlertSubtitle>}
              {action && <AlertActionButton action={action} />}
            </>
          ) : (
            (subtitle || action) && (
              <AlertSubtitle besideToolbar={false}>
                {subtitle}
                {subtitle && action && ' · '}
                {action && <AlertActionLink action={action} />}
              </AlertSubtitle>
            )
          )}
        </div>
      </NotificationSurface>
    </div>
  )
}

export default Alert
