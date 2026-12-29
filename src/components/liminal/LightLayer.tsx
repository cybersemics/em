import { PropsWithChildren } from 'react'

/** Gives the RadialLights inside it their own box and strength within a LightGroup, which reads its props instead of rendering it. Use it to draw lights with different boxes in one group, so that they are only rounded and dithered once. Layers cannot move. */
const LightLayer = (
  _: PropsWithChildren<{
    /** Position and size within the group, from css(). Can reach outside the group. */
    className: string
    /** A fixed opacity for the layer, from 0 to 1. */
    strength?: number
    /** The width of the box divided by its height when the lights were drawn. See LightGroup. */
    aspectRatio?: number
  }>,
): null => {
  throw new Error('LightLayer must go directly inside LightGroup.')
}

export default LightLayer
