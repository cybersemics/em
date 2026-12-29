/** A position or size along one side of the lights' area: a number of CSS pixels, or a percentage of that side. */
export type LightLength = number | `${number}%`

export type LightColor = `rgb(${number}, ${number}, ${number})`

/** One soft elliptical light, as written in JSX. See docs/lighting.md. */
interface Light {
  /** Center, from the left of the area. */
  x: LightLength
  /** Center, from the top of the area. */
  y: LightLength
  /** Horizontal radius, before it is rotated. */
  rx: LightLength
  /** Vertical radius, before it is rotated. */
  ry: LightLength
  /** Clockwise rotation in degrees. */
  rotate?: number
  /** One color, or one for each of the group's variants. */
  color: LightColor | Record<string, LightColor>
  /** Opacity at the brightest point, from 0 to 1. */
  peak: number
}

export default Light
