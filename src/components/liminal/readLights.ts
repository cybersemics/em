import { Children, Fragment, PropsWithChildren, ReactNode, isValidElement } from 'react'
import type Light from './Light'
import RadialLight from './RadialLight'

/** Reads lights from JSX, back to front. Fragments let two layers share the same lights. */
const readLights = (children: ReactNode): Light[] =>
  Children.toArray(children).flatMap(child => {
    if (isValidElement<PropsWithChildren>(child) && child.type === Fragment) return readLights(child.props.children)
    if (!isValidElement(child) || child.type !== RadialLight) {
      throw new Error('Only lights can go directly inside LightGroup or LightLayer.')
    }
    return child.props as Light
  })

export default readLights
