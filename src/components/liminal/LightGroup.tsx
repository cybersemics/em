import { MotionValue, motion } from 'motion/react'
import { Children, ComponentProps, FC, PropsWithChildren, ReactNode, isValidElement, useMemo } from 'react'
import { css, cx } from '../../../styled-system/css'
import liminalStore from '../../stores/liminalStore'
import CSSLiminalRenderer from './CSSLiminalRenderer'
import type Light from './Light'
import LightLayer from './LightLayer'
import LightSettings, { LightLayerSettings, LightMask } from './LightSettings'
import WebGLLiminalRenderer from './WebGLLiminalRenderer'
import mirrorLight from './mirrorLight'
import readLights from './readLights'

/** Lists the names of a group's color sets, in the order they are layered. */
const variantNames = (lights: Light[]): string[] => {
  const colors = lights.map(({ color }) => color).find(color => typeof color === 'object')
  return colors ? Object.keys(colors) : ['']
}

/** Reads the layers from a group's children, back to front. Lights that are directly inside the group make up one layer that fills its area. */
const readLayers = (
  children: ReactNode,
  { aspectRatio, mirrored }: { aspectRatio?: number; mirrored?: boolean },
): LightLayerSettings[] => {
  const layers = Children.toArray(children).filter(child => isValidElement(child) && child.type === LightLayer)
  if (layers.length === 0) {
    const lights = readLights(children)
    return [{ lights: mirrored ? lights.map(mirrorLight) : lights, strength: 1, aspectRatio }]
  }
  if (mirrored) throw new Error('A LightGroup with LightLayers cannot be mirrored.')
  if (layers.length !== Children.count(children)) throw new Error('LightGroup cannot mix lights and LightLayers.')
  return layers.map(layer => {
    const { children: lights, strength = 1, ...props } = (layer as { props: ComponentProps<typeof LightLayer> }).props
    return { ...props, strength, lights: readLights(lights) }
  })
}

/** Draws the RadialLights or LightLayers inside it as one picture, back to front. Combining them before rounding to the screen's colors, and dithering once, avoids the visible steps that separate layers leave. See docs/lighting.md. */
const LightGroup: FC<
  PropsWithChildren<{
    /** Position, size and blend mode, from css(). */
    className?: string
    /** Overrides the width from className, for a width that is only known at runtime. */
    width?: string
    /** Fades the whole group in and out. */
    opacity?: MotionValue<number>
    /** A fixed opacity for the whole group, from 0 to 1. Use this rather than CSS opacity, which would be applied after dithering and bring the steps back. */
    strength?: number
    /** Brightens what is behind the group, like the plus-lighter blend mode. Unlike a blend mode, it still works inside a surface that is moving or fading. */
    additive?: boolean
    /** The box that the lights are measured from, in CSS pixels from the top left of the group. Defaults to the whole group. A pair stretches the lights from the first box to the second as progress changes. */
    area?: LightSettings['area']
    /** Moves the lights between the two areas, from 0 to 1. The surface that owns the value animates it. */
    progress?: MotionValue<number>
    /** The width of the area divided by its height when the lights were drawn. Rotated lights stretch with the area from this shape, as a picture would. Defaults to the shape of the area. */
    aspectRatio?: number
    /** Flips the lights left to right within the area. Use this rather than a CSS transform, which would hide the wrong part of a group that reaches past the edge of the screen. */
    mirrored?: boolean
    /** Which of the lights' colors to show. A change crossfades. */
    variant?: string
    /** Fades the group out towards one edge, before dithering. */
    mask?: LightMask
  }>
> = ({
  children,
  className,
  width,
  opacity,
  strength = 1,
  additive,
  area,
  progress,
  aspectRatio,
  mirrored,
  variant,
  mask,
}) => {
  const renderer = liminalStore.useSelector(state => state.renderer)
  const layers = readLayers(children, { aspectRatio, mirrored })
  const variants = variantNames(layers.flatMap(({ lights }) => lights))
  // The lights are new objects on every render, so compare them by value. Rendering again must not draw again.
  const serialized = JSON.stringify({
    layers,
    variants,
    strength,
    additive,
    area,
    mask,
  } satisfies LightSettings)
  const settings = useMemo(() => JSON.parse(serialized) as LightSettings, [serialized])
  const activeIndex = variant === undefined ? 0 : variants.indexOf(variant)

  return (
    <motion.div
      aria-hidden
      // Its own compositor layer, so fading or moving the group does not repaint it.
      className={cx(
        css({
          position: 'absolute',
          pointerEvents: 'none',
          willChange: 'opacity',
          // Gradients cannot add light by themselves.
          mixBlendMode: additive && renderer === 'css' ? 'plus-lighter' : undefined,
        }),
        className,
      )}
      style={{ opacity, width }}
    >
      {renderer === 'webgl' ? (
        <WebGLLiminalRenderer settings={settings} progress={progress} activeIndex={activeIndex} />
      ) : (
        <CSSLiminalRenderer settings={settings} progress={progress} activeIndex={activeIndex} />
      )}
    </motion.div>
  )
}

export default LightGroup
