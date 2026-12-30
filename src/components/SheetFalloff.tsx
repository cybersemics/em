import { MotionValue, motion, useMotionTemplate, useTransform } from 'motion/react'
import { FC } from 'react'
import { css, cx } from '../../styled-system/css'
import backgroundGlowStore from '../stores/backgroundGlowStore'
import backgroundGlowImageClassName from './backgroundGlowImageClassName'
import LightGroup from './liminal/LightGroup'
import RadialLight from './liminal/RadialLight'

interface SheetFalloffProps {
  /** How far the sheet has risen, in CSS pixels. */
  height: MotionValue<number>
  /** The sheet's progress from closed to open. */
  opacity: MotionValue<number>
}

/** Fades out the content behind the sheet, with a soft top edge that rises with it. A layer as tall as the screen hangs below it and slides up, so that the compositor moves a finished layer rather than repainting a new height or mask on every frame. */
const Falloff: FC<{ height: MotionValue<number> }> = ({ height }) => {
  const backgroundGlow = backgroundGlowStore.useState()
  const y = useTransform(height, height => -height)
  const plainTransform = useMotionTemplate`translateY(calc(${y}px - 0.711rem))`

  return backgroundGlow.image ? (
    // With a BackgroundGlow image, the content fades out into an exact copy of the app's background, so that the glow keeps its brightness behind the sheet.
    <motion.div
      className={css({
        position: 'fixed',
        top: '100%',
        left: 0,
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        pointerEvents: 'none',
        mask: 'linear-gradient(to bottom, transparent, black 2.5rem)',
        willChange: 'transform',
      })}
      style={{ y }}
    >
      {/* Moves the opposite way, so that the copy stays aligned with the background while its mask slides over it. */}
      <motion.div
        className={css({
          position: 'absolute',
          top: '-100%',
          left: 0,
          width: '100%',
          height: '100%',
          backgroundColor: 'bg',
          willChange: 'transform',
        })}
        style={{ y: height }}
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
    </motion.div>
  ) : (
    <motion.div
      className={css({
        position: 'fixed',
        top: '100%',
        left: 0,
        width: '100%',
        height: 'calc(100% + 0.711rem)',
        pointerEvents: 'none',
        background: 'linear-gradient(180deg, {colors.bgTransparent} 0%, {colors.bg} 2.5rem)',
        willChange: 'transform',
      })}
      style={{ transform: plainTransform }}
    />
  )
}

/** The falloff that softly cuts off the content behind a bottom sheet, and the glow over it, which brightens as the sheet opens. Placed inside the Sheet, before its container. */
const SheetFalloff: FC<SheetFalloffProps> = ({ height, opacity }) => (
  <>
    <Falloff height={height} />
    <LightGroup
      opacity={opacity}
      // The lights were drawn on a 384 x 852 phone screen. Like a cover image, the group keeps that shape and grows until it covers the screen, from the bottom center.
      className={css({
        bottom: 0,
        left: 'calc(50% - max(50vw, 100vh * 192 / 852))',
        width: 'max(100vw, 100vh * 384 / 852)',
        height: 'max(100vh, 100vw * 852 / 384)',
      })}
    >
      <RadialLight
        x='-39.36%'
        y='156.91%'
        rx='75.15%'
        ry='146.8%'
        rotate={21.7}
        color='rgb(33, 137, 179)'
        peak={0.398}
      />
      <RadialLight
        x='59.44%'
        y='110.66%'
        rx='69.03%'
        ry='124.27%'
        rotate={38.7}
        color='rgb(89, 115, 200)'
        peak={0.336}
      />
      <RadialLight
        x='-11.1%'
        y='93.44%'
        rx='162.07%'
        ry='31.21%'
        rotate={-68}
        color='rgb(195, 173, 178)'
        peak={0.389}
      />
      <RadialLight
        x='69.64%'
        y='66.43%'
        rx='106.96%'
        ry='64.08%'
        rotate={53.2}
        color='rgb(109, 81, 160)'
        peak={0.217}
      />
      <RadialLight
        x='-35.44%'
        y='41.21%'
        rx='50.41%'
        ry='34.53%'
        rotate={-38.9}
        color='rgb(208, 102, 94)'
        peak={0.659}
      />
      <RadialLight x='54.04%' y='93.43%' rx='76.8%' ry='61.92%' rotate={26.3} color='rgb(170, 191, 195)' peak={0.183} />
      <RadialLight x='1.42%' y='65.22%' rx='51.21%' ry='92.06%' rotate={45.5} color='rgb(126, 72, 134)' peak={0.133} />
      <RadialLight x='13.65%' y='41.76%' rx='66%' ry='17.02%' rotate={44.1} color='rgb(217, 112, 119)' peak={0.134} />
    </LightGroup>
  </>
)

export default SheetFalloff
