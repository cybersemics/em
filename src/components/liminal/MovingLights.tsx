import { MotionValue, animate, cancelFrame, frame } from 'motion/react'
import { useEffect, useLayoutEffect, useRef } from 'react'
import { css } from '../../../styled-system/css'
import durations from '../../util/durations'
import type LightSettings from './LightSettings'
import lightPicture, { LightPlacement, placeCanvas, placeLights } from './lightPicture'
import movingLightRenderer from './movingLightRenderer'
import sharedLightRenderer, { FinishedPicture } from './sharedLightRenderer'

/** How long the lights must be still before they are swapped for a finished picture, in milliseconds. Long enough that a slow frame does not count as stopping. */
const SETTLE_DELAY = 100

/**
 * Draws a light group whose lights can move. It has two canvases in the same place, and shows one at a time:
 *
 * - While something is changing, movingLightRenderer draws each frame straight to its canvas in the page.
 * - Once everything is still, the last frame is drawn as a finished picture by the shared renderer, and drawing stops.
 *
 * Both draw the same picture with the same dithering, so the swap cannot be seen. A change of variant is mixed in the
 * shader rather than by the browser, because each variant would otherwise need its own renderer while the lights move.
 */
const MovingLights = ({
  settings,
  progress,
  activeIndex,
}: {
  settings: LightSettings
  progress: MotionValue<number>
  activeIndex: number
}) => {
  const ref = useRef<HTMLDivElement>(null)
  /** Each variant's current opacity. */
  const weightsRef = useRef<number[]>(settings.variants.map((_, i) => (i === activeIndex ? 1 : 0)))
  const previousIndexRef = useRef(activeIndex)
  /** Draws the lights on the next frame. */
  const scheduleRef = useRef<() => void>(null)

  useLayoutEffect(() => {
    const element = ref.current!
    const moving = movingLightRenderer.claim()
    let still: FinishedPicture | null = null
    let placement: LightPlacement | null = null
    let timer: ReturnType<typeof setTimeout> | undefined

    /** Shows one of the two canvases. */
    const show = (isMoving: boolean) => {
      if (moving) moving.style.visibility = isMoving ? 'visible' : 'hidden'
      if (still) still.canvas.style.visibility = isMoving ? 'hidden' : 'visible'
    }

    /** Describes the lights as they are now. */
    const picture = (placement: LightPlacement) =>
      lightPicture({ settings, placement, progress: progress.get(), weights: weightsRef.current })

    /** Shows a finished picture of the lights as they are now. */
    const settle = () => {
      if (!placement) return
      const next = sharedLightRenderer.take(picture(placement), still)
      if (!next) return
      still = next
      placeCanvas(still.canvas, placement)
      if (still.canvas.parentElement !== element) element.prepend(still.canvas)
      show(false)
    }

    /** Draws one frame of movement. */
    const drawFrame = () => {
      if (!placement) return
      clearTimeout(timer)
      if (moving && movingLightRenderer.draw(picture(placement))) {
        show(true)
        timer = setTimeout(settle, SETTLE_DELAY)
      } else {
        settle()
      }
    }

    /** Measures the visible part of the lights, and draws them if the picture has changed. */
    const update = () => {
      placement = placeLights(element, settings)
      if (!placement) return
      if (moving) placeCanvas(moving, placement)
      settle()
    }

    /** Draws at the end of the frame, once however many values change in it. */
    const schedule = () => frame.render(drawFrame)

    if (moving) {
      moving.style.visibility = 'hidden'
      element.append(moving)
    }
    update()
    scheduleRef.current = schedule
    const unsubscribe = progress.on('change', schedule)
    window.addEventListener('resize', update)
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => {
      unsubscribe()
      cancelFrame(drawFrame)
      clearTimeout(timer)
      window.removeEventListener('resize', update)
      observer.disconnect()
      if (moving) movingLightRenderer.release(moving)
      if (!still) return
      still.canvas.remove()
      sharedLightRenderer.release(still)
    }
  }, [progress, settings])

  /** Crossfades to the active variant, from wherever an unfinished crossfade had got to. */
  useEffect(() => {
    if (previousIndexRef.current === activeIndex) return
    previousIndexRef.current = activeIndex
    const from = weightsRef.current
    const controls = animate(0, 1, {
      duration: durations.get('slow') / 1000,
      ease: 'linear',
      onUpdate: t => {
        weightsRef.current = from.map((weight, i) => weight + ((i === activeIndex ? 1 : 0) - weight) * t)
        scheduleRef.current?.()
      },
    })
    return () => controls.stop()
  }, [activeIndex])

  return <div ref={ref} className={css({ position: 'absolute', inset: 0 })} />
}

export default MovingLights
