import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { css, cx } from '../../../styled-system/css'
import { isAndroid } from '../../browser'
import durations from '../../util/durations'
import type LightSettings from './LightSettings'
import lightPicture, { placeCanvas, placeLights } from './lightPicture'
import sharedLightRenderer, { FinishedPicture } from './sharedLightRenderer'

/** Draws one variant of a light group as a finished picture. */
const LightCanvas = ({
  settings,
  index,
}: {
  settings: LightSettings
  /** Which variant to draw. */
  index: number
}) => {
  const ref = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const element = ref.current!
    let current: FinishedPicture | null = null

    /** Measures the visible part of the lights, and draws them if the picture has changed. */
    const update = () => {
      const placement = placeLights(element, settings)
      if (!placement) return
      const weights = settings.variants.map((_, i) => (i === index ? 1 : 0))
      const next = sharedLightRenderer.take(lightPicture({ settings, placement, weights }), current)
      if (!next) return
      current = next
      placeCanvas(current.canvas, placement)
      if (current.canvas.parentElement !== element) element.append(current.canvas)
    }

    update()
    // A resized window can show a different part of the lights, or change the pixel density, without resizing them.
    window.addEventListener('resize', update)
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => {
      window.removeEventListener('resize', update)
      observer.disconnect()
      if (!current) return
      current.canvas.remove()
      sharedLightRenderer.release(current)
    }
  }, [index, settings])

  return (
    <div ref={ref} className={css({ position: 'absolute', inset: 0 })}>
      {settings.layers.map(
        ({ className }, i) =>
          // Empty boxes for placeLights to measure.
          className && <div key={i} data-light-layer className={cx(css({ position: 'absolute' }), className)} />,
      )}
    </div>
  )
}

/** Draws a light group whose lights stay where they are. Each variant is a finished picture, so the browser can fade between them without drawing anything again. */
const StillLights = ({ settings, activeIndex }: { settings: LightSettings; activeIndex: number }) => {
  const duration = durations.get('slow')
  // Whether to draw the variants that have not been shown yet. They wait until the surface has finished opening.
  const [showAll, setShowAll] = useState(false)
  const [initialIndex] = useState(activeIndex)

  useEffect(() => {
    const timer = setTimeout(() => setShowAll(true), duration)
    return () => clearTimeout(timer)
  }, [duration])

  return settings.variants.map((variant, i) => (
    <div
      key={variant}
      className={css({ position: 'absolute', inset: 0 })}
      style={{
        opacity: i === activeIndex ? 1 : 0,
        transition: `opacity ${duration}ms linear`,
        // Android: promote the crossfade to avoid repaint flicker.
        willChange: isAndroid && settings.variants.length > 1 ? 'opacity' : undefined,
      }}
    >
      {(showAll || i === activeIndex || i === initialIndex) && <LightCanvas settings={settings} index={i} />}
    </div>
  ))
}

export default StillLights
