import { FC } from 'react'
import { css, cx } from '../../../styled-system/css'
import useRemAsPx from '../../hooks/useRemAsPx'
import fastClick from '../../util/fastClick'
import CloseIcon from '../icons/CloseIcon'

/** The faint "× Clear" under a notification's text that dismisses it, or "× Cancel" when it cancels what it reports. */
const NotificationClearButton: FC<{ label?: string; onClick: () => void; className?: string }> = ({
  label = 'Clear',
  onClick,
  className,
}) => {
  const closeIconSize = useRemAsPx(7 / 16)
  return (
    <div
      className={cx(
        css({
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          cursor: 'pointer',
          fontFamily: 'radioCanada',
          fontSize: '0.6875rem',
          lineHeight: 1.2,
          color: 'color-mix(in srgb, {colors.fg} 50%, transparent)',
          textShadow: '0 0 6px color-mix(in srgb, {colors.fg} 25%, transparent)',
          opacity: 0.7,
          WebkitTapHighlightColor: 'transparent',
          transition: 'opacity {durations.fast} ease',
          _hover: { opacity: 1 },
          _active: { opacity: 0.5 },
        }),
        className,
      )}
      {...fastClick(onClick)}
    >
      <CloseIcon size={closeIconSize} className={css({ opacity: 0.9, mixBlendMode: 'plus-lighter' })} />
      <span>{label}</span>
    </div>
  )
}

export default NotificationClearButton
