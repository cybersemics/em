import { MotionValue, motion } from 'motion/react'
import { FC, PropsWithChildren } from 'react'
import { css, cx } from '../../../styled-system/css'
import liminalStore from '../../stores/liminalStore'
import CSSLiminalRenderer from './CSSLiminalRenderer'
import WebGLLiminalRenderer from './WebGLLiminalRenderer'
import readLights from './readLights'

/** Draws the RadialLights inside it as one layer, back to front. Combining them before rounding to the screen's colors, and dithering once, avoids the visible steps that separate layers leave. See docs/lighting.md. */
const LightGroup: FC<
  PropsWithChildren<{
    /** Position, size and blend mode, from css(). */
    className?: string
    /** Fades the whole group in and out. */
    opacity?: MotionValue<number>
    /** A fixed opacity for the whole group, from 0 to 1. Use this rather than CSS opacity, which would be applied after dithering and bring the steps back. */
    strength?: number
  }>
> = ({ children, className, opacity, strength = 1 }) => {
  const lights = readLights(children)
  const renderer = liminalStore.useSelector(state => state.renderer)

  return (
    <motion.div
      aria-hidden
      // Its own compositor layer, so fading or moving the group does not repaint it.
      className={cx(css({ position: 'absolute', pointerEvents: 'none', willChange: 'opacity' }), className)}
      style={{ opacity }}
    >
      {renderer === 'webgl' ? (
        <WebGLLiminalRenderer lights={lights} strength={strength} />
      ) : (
        <CSSLiminalRenderer lights={lights} strength={strength} />
      )}
    </motion.div>
  )
}

export default LightGroup
