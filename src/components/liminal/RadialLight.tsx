import type Light from './Light'

/** Describes one light. LightGroup reads its props instead of rendering it, because lights have to be drawn together. */
const RadialLight = (_: Light): null => {
  throw new Error('RadialLight must go directly inside LightGroup or LightLayer.')
}

export default RadialLight
