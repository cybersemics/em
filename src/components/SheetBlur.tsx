import { MotionValue, motion } from 'motion/react'
import { FC } from 'react'
import { css } from '../../styled-system/css'

/**
 * Progressive blur over the content behind a bottom sheet, rising a little above it. Must be placed outside the Sheet
 * to avoid separation from the background content due to the fixed position of the parent.
 */
const SheetBlur: FC<{ height: MotionValue<number> }> = ({ height }) => (
  <motion.div
    className={css({
      position: 'fixed',
      pointerEvents: 'none',
      backdropFilter: 'blur(2px)',
      mask: 'linear-gradient(180deg, {colors.bgTransparent} 0%, black 110px, black 100%)',
      bottom: 0,
      width: '100%',
      zIndex: 'commandCenterBlur',
    })}
    style={{ height }}
  />
)

export default SheetBlur
