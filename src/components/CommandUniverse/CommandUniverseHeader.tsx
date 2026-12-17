import React, { FC, PropsWithChildren, useRef } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { css } from '../../../styled-system/css'
import { token } from '../../../styled-system/tokens'
import { toggleHelpGenieActionCreator as toggleHelpGenie } from '../../actions/toggleHelpGenie'
import useFitText from '../../hooks/useFitText'
import useRemAsPx from '../../hooks/useRemAsPx'
import CircleButton from '../dialog/CircleButton'
import DialogHeader from '../dialog/DialogHeader'
import ArrowLeftIcon from '../icons/ArrowLeftIcon'
import ArrowRightIcon from '../icons/ArrowRightIcon'
import InfoGenieIcon from '../icons/InfoGenieIcon'
import XIcon from '../icons/XIcon'

/** The dialog's title. It follows the user's font size for as long as it fits between the header's buttons, which depends on the width of the phone, and holds the largest size that fits beyond that. */
const DialogTitle: FC<PropsWithChildren> = ({ children }) => {
  const ref = useRef<HTMLHeadingElement>(null)
  useFitText(ref, { text: typeof children === 'string' ? children : '', maxFontSize: useRemAsPx(1.25) })
  return (
    <h2
      ref={ref}
      className={css({
        flex: 1,
        fontWeight: '400',
        color: 'fg',
        borderBottom: 'none',
        margin: 0,
        textAlign: 'center',
        lg: { textAlign: 'left' },
        whiteSpace: 'nowrap',
        minWidth: 0,
        // A last resort in case the measurement and the rendered text disagree by a pixel.
        overflow: 'hidden',
        textOverflow: 'ellipsis',
      })}
    >
      {children}
    </h2>
  )
}

interface CommandUniverseHeaderProps {
  onClose: () => void
  onBack?: () => void
  onForward?: () => void
  canGoBack?: boolean
  canGoForward?: boolean
  searchControls?: React.ReactNode
}

/**
 * Dialog header row. Three parts: left button cluster (Back/Forward), centered title,
 * right button cluster (Help/Close). Fixed button clusters leave the remaining width for the title.
 *
 * Back and Forward navigate the dialog history. Help lets the help genie out, or puts it back.
 */
const CommandUniverseHeader: React.FC<PropsWithChildren<CommandUniverseHeaderProps>> = ({
  children,
  onClose,
  onBack,
  onForward,
  canGoBack = false,
  canGoForward = false,
  searchControls,
}) => {
  const iconFill = token('colors.dialogHeaderButtonIcon')
  const dispatch = useDispatch()
  const genieVisible = useSelector(state => state.helpGenie.visible)
  const genieUnavailable = useSelector(state => state.helpGenie.unavailable)
  // Leave at least 3px on either side inside the fixed 36px button.
  const iconSize = Math.min(useRemAsPx(1.5), 30)
  const headerSide = css({
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    flex: 'none',
    '&:last-child': {
      justifyContent: 'flex-end',
      lg: { flex: '0 0 auto' },
    },
    '&:first-child': {
      lg: { flex: '0 0 auto' },
    },
  })
  return (
    <DialogHeader>
      {searchControls && (
        <div
          aria-hidden
          className={css({
            position: 'absolute',
            inset: 0,
            // Hangs 2rem below the header and fades out across its bottom edge, so the light dissolves into the list
            // instead of stopping at a hard line where the header meets it. The list paints above this layer, so the
            // overhang only lights the glass behind the rows.
            bottom: '-2rem',
            pointerEvents: 'none',
            backgroundImage: 'url(/img/dialog/dialog-search-background.avif)',
            // Offset by half the overhang so the image stays centred on the header row rather than on the taller box.
            backgroundPosition: 'center calc(50% - 1rem)',
            backgroundSize: 'cover',
            maskImage: 'linear-gradient(to bottom, black 0, black calc(100% - 3.5rem), transparent 100%)',
            WebkitMaskImage: 'linear-gradient(to bottom, black 0, black calc(100% - 3.5rem), transparent 100%)',
            opacity: 0.14,
            mixBlendMode: 'overlay',
          })}
        />
      )}
      {!searchControls && (
        <div className={headerSide}>
          <CircleButton ariaLabel='Back' onClick={onBack} disabled={!canGoBack}>
            <ArrowLeftIcon size={iconSize} fill={iconFill} />
          </CircleButton>
          <CircleButton ariaLabel='Forward' onClick={onForward} disabled={!canGoForward}>
            <ArrowRightIcon size={iconSize} fill={iconFill} />
          </CircleButton>
        </div>
      )}
      {!searchControls && <DialogTitle>{children}</DialogTitle>}
      {searchControls && (
        <div className={css({ display: 'flex', flex: 1, minWidth: 0, alignItems: 'center', gap: '0.5rem' })}>
          {searchControls}
        </div>
      )}
      <div className={headerSide}>
        <CircleButton
          ariaLabel='Help'
          pressed={genieVisible}
          disabled={genieUnavailable}
          onClick={() => dispatch(toggleHelpGenie({}))}
        >
          <InfoGenieIcon size={iconSize} fill={iconFill} />
        </CircleButton>
        <CircleButton ariaLabel='Close' onClick={onClose}>
          <XIcon size={iconSize} fill={iconFill} />
        </CircleButton>
      </div>
    </DialogHeader>
  )
}

export default CommandUniverseHeader
