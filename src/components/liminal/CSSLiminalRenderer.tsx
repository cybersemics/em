import { css } from '../../../styled-system/css'
import type Light from './Light'
import type { LightLength } from './Light'
import { LIGHT_FALLOFF } from './constants'

/** The falloff, sampled at every tenth of the radius. See docs/lighting.md. */
const FALLOFF = Array.from({ length: 11 }, (_, i) => (i === 10 ? 0 : Math.exp(-LIGHT_FALLOFF * (i / 10) ** 2)))

/** Writes a length for CSS. */
const cssLength = (length: LightLength) => (typeof length === 'number' ? `${length}px` : length)

/** Writes a light's color stops, from its center to its edge. */
const colorStops = ({ color, peak }: Light) =>
  FALLOFF.map(
    (value, i) => `${color.replace('rgb(', 'rgba(').replace(')', `, ${(peak * value).toFixed(5)})`)} ${i * 10}%`,
  ).join(', ')

/** Draws lights as CSS gradients, for when WebGL cannot be used. */
const CSSLiminalRenderer = ({ lights, strength }: { lights: Light[]; strength: number }) => (
  <div className={css({ position: 'absolute', inset: 0, overflow: 'hidden' })} style={{ opacity: strength }}>
    {lights.some(light => light.rotate) ? (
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
            background: `radial-gradient(closest-side, ${colorStops(light)})`,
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
                `radial-gradient(${cssLength(light.rx)} ${cssLength(light.ry)} at ${cssLength(light.x)} ${cssLength(light.y)}, ${colorStops(light)})`,
            )
            .join(', '),
        }}
      />
    )}
  </div>
)

export default CSSLiminalRenderer
