import { MotionValue, motion, useTransform } from 'motion/react'
import { FC } from 'react'
import { css } from '../../styled-system/css'

/**
 * Progressive blur over the content behind a bottom sheet, rising a little above it. Must be placed outside the Sheet
 * to avoid separation from the background content due to the fixed position of the parent.
 */
const SheetBlur: FC<{ height: MotionValue<number> }> = ({ height }) => {
  const y = useTransform(height, height => -height)

  return (
    <motion.div
      // As tall as the screen and hanging below it, so that it slides up as a finished layer. Changing its height would repaint its mask on every frame.
      className={css({
        position: 'fixed',
        pointerEvents: 'none',
        backdropFilter: 'blur(2px)',
        mask: 'linear-gradient(180deg, {colors.bgTransparent} 0%, black 110px, black 100%)',
        top: '100%',
        width: '100%',
        height: '100%',
        zIndex: 'commandCenterBlur',
        willChange: 'transform',
      })}
      style={{ y }}
    />
  )
}

export default SheetBlur
