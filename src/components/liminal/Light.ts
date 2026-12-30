/** A position or size along one side of the light group: a number of CSS pixels, or a percentage of that side. */
export type LightLength = number | `${number}%`

/** One soft elliptical light, as written in JSX. See docs/lighting.md. */
interface Light {
  /** Center, from the left of the group. */
  x: LightLength
  /** Center, from the top of the group. */
  y: LightLength
  /** Horizontal radius, before it is rotated. */
  rx: LightLength
  /** Vertical radius, before it is rotated. */
  ry: LightLength
  /** Clockwise rotation in degrees. */
  rotate?: number
  color: `rgb(${number}, ${number}, ${number})`
  /** Opacity at the brightest point, from 0 to 1. */
  peak: number
}

export default Light
