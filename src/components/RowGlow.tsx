import { motion, usePresence } from 'motion/react'
import { FC, useEffect, useLayoutEffect, useRef } from 'react'
import { css } from '../../styled-system/css'
import durations from '../util/durations'
import commandUniverseMotion from './CommandUniverse/commandUniverseMotion'

/** The light for one focused row of a list, shared by the Command Universe and the Redo chooser. Placed in the containing block that holds the list, outside its scroller, so that it can spill past the list. Each focused row gets its own, so two exist while the light crossfades from one row to the next. */
const RowGlow: FC<{
  /** The focused row. */
  row: HTMLElement
  /** False while the surface that holds the list closes or shows another page, which fades the light out. */
  isActive: boolean
  /** Shows the light at half strength, for a row that cannot be chosen. */
  disabled?: boolean
  /** Ends the light softly at the end of the row, which also hides the dark end of the image. A screen blend makes the dark end invisible, but on a surface that is composited on its own, such as a bottom sheet, the blend cannot reach what is behind the surface, and it would show as a smudge. */
  fitRow?: boolean
}> = ({ row, isActive, disabled, fitRow }) => {
  const [isPresent, safeToRemove] = usePresence()
  const glowRef = useRef<HTMLDivElement>(null)

  // Places the light on the row's left edge, at its middle, and keeps it there as the list scrolls or resizes. Placed from script rather than with CSS anchor positioning: Safari did not move an anchored light when the list scrolled, so it stayed where the row had been instead of scrolling away with it.
  useLayoutEffect(() => {
    const glow = glowRef.current
    if (!glow) return
    const scroller = row.closest('[data-dialog-scroll="true"], .react-modal-sheet-content-scroller')
    const list = row.closest('[role="listbox"]')
    /**
     * Moves the light to the row, measured against the light's containing block from layout offsets. Offsets ignore
     * transforms, so the light keeps to the row's resting place while the page holding the row zooms in or out, and is
     * not scaled along by the glass's open animation either.
     */
    const place = () => {
      const box = glow.offsetParent
      let x = 0
      let y = 0
      let el: Element | null = row
      while (el instanceof HTMLElement && el !== box) {
        x += el.offsetLeft
        y += el.offsetTop
        el = el.offsetParent
        // Offsets are measured from inside the next offset parent's border.
        if (el instanceof HTMLElement && el !== box) {
          x += el.clientLeft
          y += el.clientTop
        }
      }
      if (!row.isConnected || !(box instanceof HTMLElement) || el !== box) {
        // The search filtered the row away while its light was still fading out: hide the light above the clip box rather than leave it where the row was.
        glow.style.transform = 'translateY(-100vh)'
        return
      }
      // Offsets do not include scrolling, so take off the list's scroll.
      for (let node = row.parentElement; node && node !== box; node = node.parentElement) {
        x -= node.scrollLeft
        y -= node.scrollTop
      }
      glow.style.transform = `translate(${x}px, ${y + row.offsetHeight / 2}px)`
      // read by the image when it is fitted to the row
      glow.style.setProperty('--row-width', `${row.offsetWidth}px`)
    }
    place()
    scroller?.addEventListener('scroll', place, { passive: true })
    window.addEventListener('resize', place)
    // Rows above this one change height or are filtered away as the search changes.
    const observer = new ResizeObserver(place)
    observer.observe(row)
    if (list) observer.observe(list)
    return () => {
      scroller?.removeEventListener('scroll', place)
      window.removeEventListener('resize', place)
      observer.disconnect()
    }
  }, [row])

  // Removes the light once it has faded out of a row the focus has left. The timer covers a fade that never ends, such as when the light is not displayed. It allows twice the fade, since the fade's clock starts only when the browser renders the next frame.
  useEffect(() => {
    if (isPresent) return
    const timer = setTimeout(safeToRemove, durations.get('fast') * 2)
    return () => clearTimeout(timer)
  }, [isPresent, safeToRemove])

  return (
    <div
      ref={glowRef}
      // Crossfade: fades in when the row gains the focus and out in place once it has moved on. The two fades overlap, so the light crossfades between rows instead of sliding.
      // A CSS transition rather than a Motion animation, so the light runs on the same clock as the row's own focus transitions: the Activate pill, the shortcut chip and the title. Motion dates an animation from when JavaScript asked for it, while a CSS transition starts when the browser renders the change. After a slow frame, the light would be well into its fade before the Activate pill had started its own.
      onTransitionEnd={e => {
        if (!isPresent && e.target === e.currentTarget) safeToRemove()
      }}
      className={css({
        transition: 'opacity {durations.fast} ease-out',
        opacity: isPresent ? 1 : 0,
        _starting: { opacity: 0 },
        position: 'absolute',
        // Moved onto the row by the transform set above.
        top: 0,
        left: 0,
      })}
    >
      <motion.img
        src='/img/dialog/dialog-selection.avif'
        alt=''
        draggable={false}
        // Active and disabled state, and the zoom away: half strength for a command that cannot run, and fading out while growing when a detail page opens.
        initial={false}
        animate={{ opacity: isActive ? (disabled ? 0.5 : 1) : 0, scale: isActive ? 1 : 1.2 }}
        transition={{
          opacity: { duration: isActive ? commandUniverseMotion.duration : 0.22 },
          scale: { ...commandUniverseMotion, duration: isActive ? 0 : commandUniverseMotion.duration },
        }}
        className={css({
          position: 'absolute',
          // Tuned by eye: with the -50% translate below, the image's center sits 0.2rem above the row's middle, and its left edge 3.3rem left of the row's, which lines its brightest part up with the row.
          top: '-0.2rem',
          left: '-3.3rem',
          // When fitted, the light keeps the width it has when it is not fitted and is cut off by the mask below. It is stretched only for a row that would otherwise reach the dark half of the image.
          width: fitRow ? 'max(50.3rem, calc((var(--row-width) + 3.3rem) * 2))' : 'auto',
          // A fitted row is a single line, or two short ones, so its light is shorter, to keep off the rows beside it.
          height: fitRow ? '9rem' : '13.8rem', // the glow's size, tuned by eye; its width follows the image's aspect ratio unless it is fitted to the row
          maxWidth: 'none',
          pointerEvents: 'none',
          userSelect: 'none',
          filter: disabled ? 'grayscale(0.5)' : 'none',
          transformOrigin: '10% 50%', // grows out from the light source when the glow zooms away
          willChange: 'transform',
          // Fades the image's own left edge, which falls inside the clip box, so it does not end in a hard line.
          maskImage: fitRow
            ? 'linear-gradient(to right, transparent 0, black 4rem, black calc(var(--row-width) + 2.3rem), transparent calc(var(--row-width) + 5.3rem))'
            : 'linear-gradient(to right, transparent 0%, black 8%)',
        })}
        style={{ translateY: '-50%' }}
      />
    </div>
  )
}

export default RowGlow
