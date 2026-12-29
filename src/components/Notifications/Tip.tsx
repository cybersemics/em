import { FC, PropsWithChildren, useRef } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { css } from '../../../styled-system/css'
import TipId from '../../@types/TipId'
import { dismissTipActionCreator as dismissTip } from '../../actions/dismissTip'
import { isTouch } from '../../browser'
import useBreakpoint from '../../hooks/useBreakpoint'
import NotificationClearButton from './NotificationClearButton'
import NotificationSurface from './NotificationSurface'
import RainbowGlow from './RainbowGlow'

/** A tip notification with its own visibility rules, message, and Clear control. */
const Tip: FC<PropsWithChildren<{ tipId: TipId }>> = ({ tipId, children }) => {
  const surfaceRef = useRef<{ dismiss: () => void }>(null)
  const dispatch = useDispatch()
  const tip = useSelector(state => state.tip)

  // Hide tips temporarily while another surface needs the user's attention.
  const isHidden = useSelector(
    state => (state.isKeyboardOpen && isTouch) || state.showCommandCenter || state.showSidebar || !!state.showModal,
  )

  const isLargeDevice = useBreakpoint('lg')
  const isTipActive = tip === tipId

  // The surface is rendered whether or not this tip is active, so that it fades out however the tip is dismissed,
  // including from elsewhere, such as when a popup opens.
  return (
    <NotificationSurface
      ref={surfaceRef}
      key={tipId}
      anchor={{ base: 'bottom-full', lg: 'bottom-right' }}
      glow={<RainbowGlow anchor={isLargeDevice ? 'bottom-right' : 'bottom-full'} />}
      isVisible={isTipActive && !isHidden}
      swipeToDismiss
      onDismiss={() => dispatch(dismissTip())}
    >
      {/* TIP label — plus-lighter gives it a subtle luminous effect against the gradient. */}
      <span
        className={css({
          fontSize: '0.75rem',
          fontWeight: 800,
          textTransform: 'uppercase',
          color: 'fg',
          mixBlendMode: 'plus-lighter',
          opacity: 0.5,
          textShadow: '0 0 8px {colors.fgOverlay40}',
        })}
      >
        TIP
      </span>

      <div
        className={css({
          color: 'fg',
          maxWidth: '24rem',
          opacity: 0.8,
          fontSize: '1rem',
          mixBlendMode: 'plus-lighter',
          lineHeight: 1.4,
          fontWeight: 600,
          textShadow: '0 0 4px {colors.fgOverlay40}',
        })}
      >
        {children}
      </div>

      <NotificationClearButton onClick={() => surfaceRef.current?.dismiss()} />
    </NotificationSurface>
  )
}

Tip.displayName = 'Tip'

export default Tip
