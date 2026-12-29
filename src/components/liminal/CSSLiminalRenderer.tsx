import { MotionValue, motion, useMotionValue, useTransform } from 'motion/react'
import { css, cx } from '../../../styled-system/css'
import durations from '../../util/durations'
import type Light from './Light'
import type { LightLength } from './Light'
import LightSettings, { LightMask } from './LightSettings'
import areaAt from './areaAt'
import { LIGHT_FALLOFF } from './constants'
import lightColor from './lightColor'

/** The falloff, sampled at every tenth of the radius. See docs/lighting.md. */
const FALLOFF = Array.from({ length: 11 }, (_, i) => (i === 10 ? 0 : Math.exp(-LIGHT_FALLOFF * (i / 10) ** 2)))

/** Writes a length for CSS. */
const cssLength = (length: LightLength) => (typeof length === 'number' ? `${length}px` : length)

/** Writes a light's color stops, from its center to its edge. */
const colorStops = (light: Light, variant: string) => {
  const color = lightColor(light, variant)
  return FALLOFF.map(
    (value, i) => `${color.replace('rgb(', 'rgba(').replace(')', `, ${(light.peak * value).toFixed(5)})`)} ${i * 10}%`,
  ).join(', ')
}

/** Writes a mask for CSS. */
const cssMask = ({ edge, transparent, opaque }: LightMask) =>
  `linear-gradient(to ${edge === 'bottom' ? 'top' : 'left'}, transparent ${cssLength(transparent)}, black ${cssLength(opaque)})`

/** Draws the lights of one variant, filling the element they are in. */
const CssVariant = ({ lights, variant }: { lights: Light[]; variant: string }) =>
  lights.some(light => light.rotate) ? (
    // A gradient's ellipse cannot be rotated, so each light needs an element that can be.
    lights.map((light, i) => (
      <div
        key={i}
        className={css({ position: 'absolute' })}
        style={{
          left: cssLength(light.x),
          top: cssLength(light.y),
          width: `calc(2 * ${cssLength(light.rx)})`,
          height: `calc(2 * ${cssLength(light.ry)})`,
          transform: `translate(-50%, -50%) rotate(${light.rotate ?? 0}deg)`,
          background: `radial-gradient(closest-side, ${colorStops(light, variant)})`,
        }}
      />
    ))
  ) : (
    <div
      className={css({ position: 'absolute', inset: 0 })}
      style={{
        // CSS lists the front gradient first.
        background: [...lights]
          .reverse()
          .map(
            light =>
              `radial-gradient(${cssLength(light.rx)} ${cssLength(light.ry)} at ${cssLength(light.x)} ${cssLength(light.y)}, ${colorStops(light, variant)})`,
          )
          .join(', '),
      }}
    />
  )

/** Draws lights as CSS gradients, for when WebGL cannot be used. */
const CSSLiminalRenderer = ({
  settings: { layers, variants, strength, area, mask },
  progress,
  activeIndex,
}: {
  settings: LightSettings
  progress?: MotionValue<number>
  activeIndex: number
}) => {
  const still = useMotionValue(0)
  const start = area && areaAt(area, 0)
  const { lights, aspectRatio, className } = layers[0]
  // The lights are laid out in the shape they were drawn for, then stretched to fit the area, so that rotated lights stretch the way a picture would.
  const height = start && (aspectRatio ? start.width / aspectRatio : start.height)
  const transform = useTransform(progress ?? still, value => {
    if (!area || !start || !height) return 'none'
    const current = areaAt(area, value)
    return `translate(${current.x}px, ${current.y}px) scale(${current.width / start.width}, ${current.height / height})`
  })

  return className ? (
    <div
      className={css({ position: 'absolute', inset: 0 })}
      style={{ opacity: strength, maskImage: mask && cssMask(mask) }}
    >
      {layers.map((layer, i) => (
        <div
          key={i}
          className={css({ position: 'absolute', inset: 0 })}
          style={{
            opacity: layer.strength,
          }}
        >
          <div className={cx(css({ position: 'absolute', overflow: 'hidden' }), layer.className)}>
            <CssVariant lights={layer.lights} variant={variants[activeIndex]} />
          </div>
        </div>
      ))}
    </div>
  ) : (
    <div
      className={css({ position: 'absolute', inset: 0, overflow: 'hidden' })}
      style={{ opacity: strength, maskImage: mask && cssMask(mask) }}
    >
      {variants.map((variant, i) => (
        <motion.div
          key={variant}
          className={css({ position: 'absolute', transformOrigin: 'top left', overflow: 'hidden' })}
          style={{
            ...(start ? { top: 0, left: 0, width: start.width, height } : { inset: 0 }),
            transform,
            opacity: i === activeIndex ? 1 : 0,
            transition: `opacity ${durations.get('slow')}ms linear`,
          }}
        >
          <CssVariant lights={lights} variant={variant} />
        </motion.div>
      ))}
    </div>
  )
}

export default CSSLiminalRenderer
