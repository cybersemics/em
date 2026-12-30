/** How quickly a light fades from its center: opacity = peak × exp(−LIGHT_FALLOFF × distance²), where the distance is 1 at the edge. Shared by the GPU and CSS renderers so their lights have the same shape. */
export const LIGHT_FALLOFF = 4.5

/** The most lights one group can have. The shader's arrays have a fixed size. */
export const MAX_LIGHTS = 16

/** The most variants one group can have. */
export const MAX_VARIANTS = 3
