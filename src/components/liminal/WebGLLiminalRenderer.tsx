import { useLayoutEffect, useMemo, useRef } from 'react'
import { css } from '../../../styled-system/css'
import type Light from './Light'
import sharedLightRenderer, { FinishedPicture } from './sharedLightRenderer'

/** How far past the screen to draw, as a fraction of its size. Dialogs open from 95% of their size, which brings a little more of their lights on screen. */
const OVERSCAN = 0.06

/** Works out the part of a box that can be seen along one axis, in device pixels from the start of the box. Covers whole CSS pixels: browsers blur the dithering of a canvas that ends partway through one, which brings back some of the banding. */
const visibleRange = ({
  start,
  size,
  scale,
  screen,
}: {
  start: number
  size: number
  scale: number
  screen: number
}) => {
  const overscan = screen * OVERSCAN
  // The visible part in CSS pixels from the start of the box, before the box is scaled.
  const from = Math.max(0, (-overscan - start) / scale)
  const to = Math.min(size, (screen + overscan - start) / scale)
  const offset = Math.floor(from)
  const length = Math.ceil(to) - offset
  return { offset: Math.round(offset * devicePixelRatio), length: Math.round(length * devicePixelRatio) }
}

/** Draws lights with WebGL, as one finished picture that covers the visible part of its parent. */
const WebGLLiminalRenderer = ({ lights, strength }: { lights: Light[]; strength: number }) => {
  const ref = useRef<HTMLDivElement>(null)
  // The lights are new objects on every render, so compare them by value. Rendering again must not draw again.
  const serialized = JSON.stringify(lights)
  const stableLights = useMemo(() => JSON.parse(serialized) as Light[], [serialized])

  useLayoutEffect(() => {
    const element = ref.current!
    let current: FinishedPicture | null = null

    /** Measures the visible part of the lights, and draws them if the picture has changed. */
    const update = () => {
      // The computed size keeps fractions of a pixel, and ignores the scale of a dialog that is opening.
      const style = getComputedStyle(element)
      const width = parseFloat(style.width)
      const height = parseFloat(style.height)
      // The size is missing while a surface is hidden.
      if (!width || !height) return
      const rect = element.getBoundingClientRect()
      // Below 1 while a dialog is opening.
      const scale = rect.width / width
      const across = visibleRange({ start: rect.left, size: width, scale, screen: window.innerWidth })
      const down = visibleRange({ start: rect.top, size: height, scale, screen: window.innerHeight })
      if (across.length <= 0 || down.length <= 0) return

      const next = sharedLightRenderer.take(
        {
          width: across.length,
          height: down.length,
          box: {
            left: -across.offset,
            top: -down.offset,
            width: width * devicePixelRatio,
            height: height * devicePixelRatio,
          },
          pixelRatio: devicePixelRatio,
          lights: stableLights,
          strength,
        },
        current,
      )
      if (!next || next === current) return
      current = next
      // Each pixel of the canvas is exactly one pixel of the screen.
      Object.assign(current.canvas.style, {
        position: 'absolute',
        left: `${across.offset / devicePixelRatio}px`,
        top: `${down.offset / devicePixelRatio}px`,
        width: `${across.length / devicePixelRatio}px`,
        height: `${down.length / devicePixelRatio}px`,
      })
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
  }, [stableLights, strength])

  return <div ref={ref} className={css({ position: 'absolute', inset: 0 })} />
}

export default WebGLLiminalRenderer
