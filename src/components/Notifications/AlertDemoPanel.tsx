import { PointerEvent, useCallback, useEffect, useRef, useState } from 'react'
import { useDispatch } from 'react-redux'
import { css } from '../../../styled-system/css'
import { alertActionCreator } from '../../actions/alert'
import { AlertType } from '../../constants'
import fastClick from '../../util/fastClick'
import parseJsonSafe from '../../util/parseJsonSafe'
import storage from '../../util/storage'

/** One alert the demo panel can show: its button label and the alert action's arguments, modelled on alerts the app shows. */
interface AlertDemo {
  label: string
  value: string
  subtitle?: string
  alertType?: keyof typeof AlertType
  importFileId?: string
}

/** The alerts the panel offers, one of each layout the alert has: a title alone, a subtitle, an icon, and a Cancel link. */
const ALERT_DEMOS: AlertDemo[] = [
  { label: 'Error', value: '"People" cannot be categorized.', subtitle: 'Parent "Design" is read-only.' },
  { label: 'Undo', value: 'Undo: Move Thought', alertType: AlertType.Undo },
  { label: 'Redo', value: 'Redo: Move Thought', alertType: AlertType.Redo },
  { label: 'Deleted', value: 'Deleted "Journal"', subtitle: 'and 32 subthoughts' },
  { label: 'Copied', value: 'Copied 12 thoughts to the clipboard' },
  {
    label: 'Importing',
    value: 'Importing 1 file... 32%',
    alertType: AlertType.ImportFile,
    // Its Cancel deletes the resumable import with this id, and there is none, so it only clears the alert.
    importFileId: 'alert-demo',
  },
  {
    label: 'Drag hint',
    value: 'Drag and drop to move thought',
    subtitle: 'Drag thought to the edge to delete.',
    alertType: AlertType.DragAndDropHint,
  },
  {
    label: 'Long',
    value: 'Removed "A thought long enough to show how the alert wraps beside the toolbar" from favorites',
    subtitle: 'The subtitle wraps too, when it runs past the width the alert allows itself.',
  },
]

/** How long a demo alert stays up when auto-dismiss is off (ms). Long enough to inspect, and still a delay, so the alert shows its Clear link, which only appears on an alert that auto-dismisses. */
const KEEP_OPEN_DELAY = 60 * 60 * 1000

/** How long a demo alert stays up when auto-dismiss is on (ms): the app's default. */
const AUTO_DISMISS_DELAY = 5000

/** The localStorage key under which this browser remembers where the panel was dragged to. */
const POSITION_KEY = 'alertDemoPanelPosition'

/** How much of the panel is kept on screen when it is dragged to an edge (px), so its header can always be grabbed again. */
const MIN_VISIBLE = 48

/** The panel's top-left corner, in viewport pixels. */
interface Position {
  x: number
  y: number
}

/** Keeps enough of the panel on screen to grab it again, wherever it is dragged or the window is resized to. */
const clampPosition = ({ x, y }: Position): Position => ({
  x: Math.min(Math.max(x, 0), window.innerWidth - MIN_VISIBLE),
  y: Math.min(Math.max(y, 0), window.innerHeight - MIN_VISIBLE),
})

/** Reads the saved position. Storage can be unavailable, or hold something else, so either falls back to the default corner. */
const loadPosition = (): Position | null => {
  try {
    const saved = parseJsonSafe<Partial<Position> | null>(storage.getItem(POSITION_KEY), null)
    return typeof saved?.x === 'number' && typeof saved?.y === 'number'
      ? clampPosition({ x: saved.x, y: saved.y })
      : null
  } catch {
    return null
  }
}

/** Remembers the position for the next visit. Losing it is harmless, so a storage failure is ignored. */
const savePosition = (position: Position) => {
  try {
    storage.setItem(POSITION_KEY, JSON.stringify(position))
  } catch {
    // The panel opens in its default corner next time.
  }
}

/**
 * Owns the panel's position and drags it by a handle. Pointer capture keeps the drag going when the pointer outruns the
 * panel, and works the same for a mouse and a finger. Until the panel is first dragged, position is null and it sits in
 * its default corner.
 */
const useDraggable = () => {
  const ref = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<Position | null>(loadPosition)
  // Where the pointer grabbed the panel, relative to its top-left corner, while a drag is in progress.
  const grab = useRef<Position | null>(null)

  /** The panel's position for the pointer's current location during a drag. */
  const positionAt = (e: PointerEvent) =>
    clampPosition({ x: e.clientX - grab.current!.x, y: e.clientY - grab.current!.y })

  const onPointerDown = useCallback((e: PointerEvent<HTMLDivElement>) => {
    const rect = ref.current!.getBoundingClientRect()
    grab.current = { x: e.clientX - rect.left, y: e.clientY - rect.top }
    e.currentTarget.setPointerCapture(e.pointerId)
  }, [])

  const onPointerMove = useCallback((e: PointerEvent<HTMLDivElement>) => {
    if (!grab.current) return
    setPosition(positionAt(e))
  }, [])

  const onPointerUp = useCallback((e: PointerEvent<HTMLDivElement>) => {
    if (!grab.current) return
    savePosition(positionAt(e))
    grab.current = null
  }, [])

  // A smaller window could otherwise leave the panel out of reach.
  useEffect(() => {
    /** Pulls the panel back on screen after a resize. */
    const onResize = () => setPosition(p => p && clampPosition(p))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  return { ref, position, handleProps: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp } }
}

/** A floating, draggable panel, shown with ?debug, that shows each kind of alert on demand so its design can be reviewed. */
const AlertDemoPanel = () => {
  const dispatch = useDispatch()
  const [autoDismiss, setAutoDismiss] = useState(false)
  const { ref, position, handleProps } = useDraggable()

  /** Shows a demo alert through the real alert action, replacing any alert already showing. */
  const show = (demo: AlertDemo) =>
    dispatch(
      alertActionCreator(demo.value, {
        alertType: demo.alertType,
        subtitle: demo.subtitle,
        importFileId: demo.importFileId,
        clearDelay: autoDismiss ? AUTO_DISMISS_DELAY : KEEP_OPEN_DELAY,
      }),
    )

  const buttonClassName = css({
    padding: '0.3rem 0.5rem',
    borderRadius: '6px',
    border: '1px solid {colors.fgOverlay20}',
    background: 'transparent',
    color: 'fg',
    fontSize: '0.75rem',
    textAlign: 'left',
    cursor: 'pointer',
    _hover: { background: 'fgOverlay10' },
  })

  return (
    <div
      ref={ref}
      aria-label='alert demo panel'
      className={css({
        position: 'fixed',
        zIndex: 'debugPanel',
        width: '11rem',
        borderRadius: '10px',
        border: '1px solid {colors.fgOverlay20}',
        background: 'color-mix(in srgb, {colors.bg} 85%, transparent)',
        backdropFilter: 'blur(8px)',
        boxShadow: '0 4px 24px rgb(0 0 0 / 0.5)',
        color: 'fg',
        fontFamily: 'radioCanada',
        userSelect: 'none',
      })}
      // Until it is dragged, the panel sits in the bottom-right corner, clear of the alert and the toolbar.
      style={position ? { left: position.x, top: position.y } : { right: 16, bottom: 96 }}
    >
      <div
        className={css({
          padding: '0.4rem 0.6rem',
          borderBottom: '1px solid {colors.fgOverlay20}',
          fontSize: '0.7rem',
          fontWeight: 600,
          letterSpacing: '0.04em',
          textTransform: 'uppercase',
          opacity: 0.7,
          cursor: 'grab',
          // Without this a touch drag on the handle would scroll the page instead of moving the panel.
          touchAction: 'none',
          _active: { cursor: 'grabbing' },
        })}
        {...handleProps}
      >
        Alert demo
      </div>
      <div className={css({ display: 'flex', flexDirection: 'column', gap: '0.3rem', padding: '0.5rem' })}>
        {ALERT_DEMOS.map(demo => (
          <button key={demo.label} className={buttonClassName} {...fastClick(() => show(demo))}>
            {demo.label}
          </button>
        ))}
        <button className={buttonClassName} {...fastClick(() => dispatch(alertActionCreator(null)))}>
          Hide
        </button>
        <label
          className={css({
            display: 'flex',
            alignItems: 'center',
            gap: '0.4rem',
            marginTop: '0.2rem',
            fontSize: '0.7rem',
            opacity: 0.8,
            cursor: 'pointer',
          })}
        >
          <input type='checkbox' checked={autoDismiss} onChange={e => setAutoDismiss(e.target.checked)} />
          Auto-dismiss
        </label>
      </div>
    </div>
  )
}

export default AlertDemoPanel
