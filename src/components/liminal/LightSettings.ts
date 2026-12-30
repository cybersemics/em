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

/** Lights that share a box. A group without LightLayers has one, which fills the group's area. */
export interface LightLayerSettings {
  lights: Light[]
  /** Position and size of the box, from css(). Missing when the layer fills the group's area. */
  className?: string
  strength: number
  aspectRatio?: number
}

/** What a light group looks like, apart from the values that animate. */
interface LightSettings {
  /** The group's layers, back to front. */
  layers: LightLayerSettings[]
  /** The names of the color sets that the group crossfades between, in the order they are layered. Has one unnamed entry when the lights have one color each. */
  variants: string[]
  strength: number
  /** Whether the lights brighten what is behind them, rather than covering it. */
  additive?: boolean
  area?: LightArea | [LightArea, LightArea]
  mask?: LightMask
}

export default LightSettings
