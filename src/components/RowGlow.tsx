import { motion, usePresence } from 'motion/react'
import { FC, useEffect, useLayoutEffect, useRef } from 'react'
import { css } from '../../styled-system/css'
import durations from '../util/durations'
import commandUniverseMotion from './CommandUniverse/commandUniverseMotion'
import LightGroup from './liminal/LightGroup'
import RadialLight from './liminal/RadialLight'

/** The light for one focused row of a list, shared by the Command Universe and the Redo chooser. Placed in the containing block that holds the list, outside its scroller, so that it can spill past the list. Each focused row gets its own, so two exist while the light crossfades from one row to the next. */
const RowGlow: FC<{
  /** The focused row. */
  row: HTMLElement
  /** False while the surface that holds the list closes or shows another page, which fades the light out. */
  isActive: boolean
  /** Shows the light at half strength, for a row that cannot be chosen. */
  disabled?: boolean
  /** Ends the light softly at the end of the row, which also hides the dark end of the lights. A screen blend makes the dark end invisible, but on a surface that is composited on its own, such as a bottom sheet, the blend cannot reach what is behind the surface, and it would show as a smudge. */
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
      // Whole pixels, so that the browser does not blur the light's dithering.
      glow.style.transform = `translate(${Math.round(x)}px, ${Math.round(y + row.offsetHeight / 2)}px)`
      // read by the light when it is fitted to the row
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
      <motion.div
        // Fades out while growing when a detail page opens.
        initial={false}
        animate={{ opacity: isActive ? 1 : 0, scale: isActive ? 1 : 1.2 }}
        transition={{
          opacity: { duration: isActive ? commandUniverseMotion.duration : 0.22 },
          scale: { ...commandUniverseMotion, duration: isActive ? 0 : commandUniverseMotion.duration },
        }}
        className={css({
          position: 'absolute',
          // Tuned by eye: the light's center sits 0.2rem above the row's middle, and its left edge 3.3rem left of the row's, which lines its brightest part up with the row.
          top: fitRow ? '-4.7rem' : '-7.1rem',
          left: '-3.3rem',
          // When fitted, the light keeps the width it has when it is not fitted and is cut off by the mask below. It is stretched only for a row that would otherwise reach the dark half of the light.
          width: fitRow ? 'max(50.3rem, calc((var(--row-width) + 3.3rem) * 2))' : '50.3rem',
          // A fitted row is a single line, or two short ones, so its light is shorter, to keep off the rows beside it.
          height: fitRow ? '9rem' : '13.8rem',
          filter: disabled ? 'grayscale(0.5)' : 'none',
          transformOrigin: '10% 50%', // grows out from the light source when the glow zooms away
          willChange: 'transform',
          // Softens the left end of the light, and ends a fitted light at the end of the row.
          maskImage: fitRow
            ? 'linear-gradient(to right, transparent 0, black 4rem, black calc(var(--row-width) + 2.3rem), transparent calc(var(--row-width) + 5.3rem))'
            : 'linear-gradient(to right, transparent 0%, black 8%)',
        })}
      >
        <LightGroup aspectRatio={1571 / 431} strength={disabled ? 0.5 : 1} className={css({ inset: 0 })}>
          <RadialLight
            x='84.94%'
            y='48.98%'
            rx='18.14%'
            ry='55.17%'
            rotate={3.5}
            color='rgb(26, 24, 22)'
            peak={0.4082}
          />
          <RadialLight
            x='70.63%'
            y='48.62%'
            rx='33.56%'
            ry='52.52%'
            rotate={3.6}
            color='rgb(29, 7, 10)'
            peak={0.4495}
          />
          <RadialLight
            x='13.02%'
            y='51.21%'
            rx='14.43%'
            ry='55.38%'
            rotate={6.7}
            color='rgb(163, 188, 232)'
            peak={0.3356}
          />
          <RadialLight
            x='21.78%'
            y='52.19%'
            rx='22.72%'
            ry='52%'
            rotate={-0.3}
            color='rgb(168, 198, 244)'
            peak={0.3448}
          />
          <RadialLight
            x='48.2%'
            y='49.58%'
            rx='46.64%'
            ry='54.3%'
            rotate={4.8}
            color='rgb(96, 91, 116)'
            peak={0.4602}
          />
          <RadialLight
            x='33.2%'
            y='54.29%'
            rx='32.96%'
            ry='50.46%'
            rotate={4.2}
            color='rgb(165, 188, 232)'
            peak={0.276}
          />
        </LightGroup>
      </motion.div>
    </div>
  )
}

export default RowGlow
