/** How quickly a light fades from its center: opacity = peak × exp(−LIGHT_FALLOFF × distance²), where the distance is 1 at the edge. Shared by the GPU and CSS renderers so their lights have the same shape. */
export const LIGHT_FALLOFF = 4.5

/** The most lights one group can have. The shader's arrays have a fixed size, and together have to fit in the 224 values that every WebGL 2 device allows. */
export const MAX_LIGHTS = 40

/** The most colors one group can have: its lights multiplied by its variants. */
export const MAX_COLORS = 48

/** The most layers one group can have. */
export const MAX_LAYERS = 6

/** The most variants one group can have. */
export const MAX_VARIANTS = 3
