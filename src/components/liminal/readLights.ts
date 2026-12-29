import { Children, ReactNode, isValidElement } from 'react'
import type Light from './Light'
import RadialLight from './RadialLight'

/** Reads the lights from a group's children, back to front. */
const readLights = (children: ReactNode): Light[] =>
  Children.toArray(children).map(child => {
    if (!isValidElement(child) || child.type !== RadialLight) {
      throw new Error('Only lights can go directly inside LightGroup.')
    }
    return child.props as Light
  })

export default readLights
