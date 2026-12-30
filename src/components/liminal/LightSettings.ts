import type Light from './Light'
import type { LightLength } from './Light'

/** The box that lights are measured from, in CSS pixels from the top left of their group. */
export interface LightArea {
  x: number
  y: number
  width: number
  height: number
}

/** Fades a group out towards one edge. Both distances are measured from that edge. */
export interface LightMask {
  edge: 'bottom' | 'right'
  /** Where the group becomes fully transparent. */
  transparent: LightLength
  /** Where the group becomes fully visible. */
  opaque: LightLength
}

/** What a light group looks like, apart from the values that animate. */
interface LightSettings {
  lights: Light[]
  /** The names of the color sets that the group crossfades between, in the order they are layered. Has one unnamed entry when the lights have one color each. */
  variants: string[]
  strength: number
  /** Whether the lights brighten what is behind them, rather than covering it. */
  additive?: boolean
  area?: LightArea | [LightArea, LightArea]
  aspectRatio?: number
  mask?: LightMask
}

export default LightSettings
