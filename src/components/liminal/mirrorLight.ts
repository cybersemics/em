import type Light from './Light'

/** Mirrors a light left to right within its area. */
const mirrorLight = (light: Light): Light => {
  const { x, rotate } = light
  if (typeof x === 'number') throw new Error('The x of a light in a mirrored LightGroup must be a percentage.')
  return { ...light, x: `${100 - parseFloat(x)}%`, rotate: rotate && -rotate }
}

export default mirrorLight
