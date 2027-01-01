import { MotionValue, motion, useMotionTemplate, useTransform } from 'motion/react'
import { FC } from 'react'
import { css, cx } from '../../styled-system/css'
import useBreakpoint from '../hooks/useBreakpoint'
import alertOpacity from '../stores/alertOpacity'
import backgroundGlowStore from '../stores/backgroundGlowStore'
import backgroundGlowImageClassName from './backgroundGlowImageClassName'

/** The falloff that softly cuts off the content behind a bottom sheet, and the glow over it. Placed inside the Sheet, before its container. */
const SheetFalloff: FC<{ height: MotionValue<number>; opacity: MotionValue<number> }> = ({ height, opacity }) => {
  const backgroundGlow = backgroundGlowStore.useState()

  // Reveals the glow-mode falloff only within the sheet area, with the same soft 2.5rem top edge as the plain falloff gradient. Anchored to the bottom of the viewport since the sheet is bottom-anchored.
  const backgroundGlowMask = useMotionTemplate`linear-gradient(to top, black calc(${height}px - 2.5rem), transparent ${height}px)`

  // Keep the sheet's light out of the alert band, fading it back in below the toolbar.
  // Only the corner alert needs this. The phone alert has an opaque scrim.
  const isLargeDevice = useBreakpoint('lg')
  const glowMask = useTransform(alertOpacity, value =>
    value === 0 || !isLargeDevice ? 'none' : `linear-gradient(to bottom, rgb(0 0 0 / ${1 - value}) 5rem, black 11rem)`,
  )

  return (
    <>
      {backgroundGlow.image ? (
        <motion.div
          /** Falloff when a BackgroundGlow image is active. An exact copy of the app background (glow image at its opacity over the opaque background color), masked to the sheet area with a soft top edge. Because the layer is identical to the background behind the content, the masked blend is a pure crossfade: the thoughts fade out over the mask ramp while the glow brightness stays constant, with no dark seam. The fixed position and identical background sizing keep the image pixel-aligned with the BackgroundGlow layer behind the content. */
          className={css({
            position: 'fixed',
            inset: 0,
            pointerEvents: 'none',
            backgroundColor: 'bg',
          })}
          style={{
            maskImage: backgroundGlowMask,
            WebkitMaskImage: backgroundGlowMask,
          }}
        >
          <div
            className={cx(
              backgroundGlowImageClassName[backgroundGlow.image],
              css({
                position: 'absolute',
                inset: 0,
                backgroundSize: 'cover',
                backgroundPosition: 'bottom center',
                backgroundRepeat: 'no-repeat',
              }),
            )}
            style={{ opacity: backgroundGlow.opacity }}
          />
        </motion.div>
      ) : (
        <motion.div
          /** Falloff. Softly cuts off the content behind the sheet by fading to the opaque background color. */
          className={css({
            pointerEvents: 'none',
            position: 'absolute',
            background: 'linear-gradient(180deg, {colors.bgTransparent} 0%, {colors.bg} 2.5rem)',
            paddingTop: '0.711rem',
            bottom: 0,
            width: '100%',
            height: '100%',
          })}
          style={{ height }}
        />
      )}
      <motion.div
        // the glow, which brightens as the sheet opens
        className={css({
          position: 'fixed',
          pointerEvents: 'none',
          backgroundImage: 'url(/img/command-center/overlay.webp)',
          backgroundSize: 'cover',
          backgroundPosition: 'center bottom',
          height: '100vh',
          width: '100%',
          bottom: 0,
        })}
        style={{ opacity, maskImage: glowMask, WebkitMaskImage: glowMask }}
      />
    </>
  )
}

export default SheetFalloff
