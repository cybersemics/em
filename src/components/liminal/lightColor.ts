import type Light from './Light'
import type { LightColor } from './Light'

/** Returns a light's color in one of its group's variants. */
const lightColor = ({ color }: Light, variant: string): LightColor =>
  typeof color === 'string' ? color : color[variant]

export default lightColor
