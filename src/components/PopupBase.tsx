import { motion } from 'motion/react'
import React, { PropsWithChildren, useLayoutEffect } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { css } from '../../styled-system/css'
import { token } from '../../styled-system/tokens'
import { alertActionCreator as alert } from '../actions/alert'
import { dismissTipActionCreator as dismissTip } from '../actions/dismissTip'
import { AlertType } from '../constants'
import useCombinedRefs from '../hooks/useCombinedRefs'
import usePositionFixed from '../hooks/usePositionFixed'
import useSwipeToDismiss from '../hooks/useSwipeToDismiss'
import CloseButton from './CloseButton'

export type PopupBaseProps = PropsWithChildren<
  {
    /** If true, the popup will be positioned at the bottom of the screen. */
    anchorFromBottom?: boolean
    /** The offset (in pixels) from the top or bottom of the screen. */
    anchorOffset?: number
    background?: string
    /** If true, a border will be added to the popup. */
    border?: boolean
    circledCloseButton?: boolean
    /** If true, the popup will take up the full width and height of the screen. */
    fullScreen?: boolean
    /** The stacking layer for the popup. */
    layer?: 'popup' | 'gestureMenu'
    /** If defined, will show a small x in the upper right corner. */
    onClose?: () => void
    padding?: string
    showXOnHover?: boolean
    textAlign?: 'center' | 'left' | 'right'
  } & Omit<React.HTMLAttributes<HTMLDivElement>, 'className'>
>

/** A low-level popup component implementing core dismissal and positioning logic. */
const PopupBase = React.forwardRef<HTMLDivElement, PopupBaseProps>(
  (
    {
      anchorFromBottom,
      anchorOffset,
      background = token('colors.bg'),
      border = false,
      children,
      circledCloseButton,
      fullScreen = false,
      layer = 'popup',
      onClose,
      padding,
      showXOnHover,
      textAlign,
      onMouseOver,
      onMouseLeave,
      onTouchStart,
      onTouchEnd,
      onTouchCancel,
    },
    ref,
  ) => {
    const dispatch = useDispatch()
    const fontSize = useSelector(state => state.fontSize)
    const multicursor = useSelector(state => state.alert?.alertType === AlertType.MulticursorActive)
    /** Used when `anchorFromBottom = true` for calculating position on mobile safari. */
    const [height, setHeight] = React.useState(0)
    const innerRef = React.useRef<HTMLDivElement>(null)
    const positionFixedStyles = usePositionFixed({
      fromBottom: anchorFromBottom,
      offset: anchorOffset,
      height,
    })

    // measure the height of the popup after it has been rendered
    useLayoutEffect(() => {
      if (innerRef.current && anchorFromBottom) {
        setHeight(innerRef.current.getBoundingClientRect().height)
      }
    }, [anchorFromBottom]) // measure on mount
    const useSwipeToDismissProps = useSwipeToDismiss({
      // dismiss after animation is complete to avoid touch events going to the Toolbar
      onDismissEnd: () => {
        dispatch([alert(null), dismissTip()])
      },
      swipeDown: true,
    })

    // disable swipe-to-dismiss when multicursor is active
    const swipeProps: typeof useSwipeToDismissProps = multicursor ? {} : useSwipeToDismissProps

    const fullScreenStyles = fullScreen
      ? {
          boxShadow: 'none',
          border: 'none',
          display: 'block',
          width: '100%',
          // use 100dvh for fixed positioning so Android WebView reliably fills the visual viewport
          height: positionFixedStyles.position === 'fixed' ? '100dvh' : '100%',
          marginBlock: positionFixedStyles.position === 'fixed' ? 'auto' : undefined,
          // when keyboard is open, position is 'absolute' and top is scroll-adjusted — preserve it
          // when keyboard is closed, position is 'fixed' so top/bottom 0 covers the full viewport
          top: positionFixedStyles.position === 'absolute' ? positionFixedStyles.top : 0,
          bottom: positionFixedStyles.position === 'absolute' ? positionFixedStyles.bottom : 0,
        }
      : {}

    return (
      <motion.div
        className={css({
          boxSizing: 'border-box',
          textAlign,
          zIndex: layer === 'gestureMenu' ? 'gestureMenu' : 'popup',
          // leave space so the circledCloseButton doesn't get cut off from the screen
          maxWidth: circledCloseButton ? 'calc(100% - 2rem)' : '100%',
          maxHeight: '100%',
          marginInline: 'auto',
          left: 0,
          right: 0,
          width: 'max-content',
          // Ternaries instead of a spread from a variable, because PandaCSS does not extract styles spread from a variable.
          border: border ? '1px solid {colors.panelBorder}' : undefined,
          borderRadius: border ? '8px' : undefined,
          '&:hover': {
            '& [data-close-button]': {
              opacity: showXOnHover ? 1 : undefined,
            },
          },
          /** It should be possible to drag elements through a popup without interference. During the drag too, since the
           * touch backend finds the drop target under the finger with elementFromPoint, which would otherwise find the
           * popup, such as the drag-and-drop alert at the bottom edge where scroll-at-edge scrolls (#6281). */
          pointerEvents: { _dragHold: 'none', _dragInProgress: 'none' },
        })}
        {...swipeProps}
        // A drag held over a popup at the bottom of the screen, such as the drag-and-drop alert, drops just above it
        // (see dropPoint in DragAndDropContext).
        data-drop-above={anchorFromBottom && !fullScreen ? true : undefined}
        // the hook measures the element whether or not swipe-to-dismiss is enabled, so its ref is always attached
        ref={useCombinedRefs([ref, innerRef, useSwipeToDismissProps.ref])}
        // merge style with useSwipeToDismissProps.style (transform, transition, and touchAction for sticking to user's touch)
        style={{
          ...positionFixedStyles,
          ...fullScreenStyles,
          background,
          fontSize,
          padding,
          ...swipeProps.style,
        }}
        onMouseOver={onMouseOver}
        onMouseLeave={onMouseLeave}
        // chained rather than spread, since swipeProps binds the same three events
        onTouchStart={e => {
          swipeProps.onTouchStart?.(e)
          onTouchStart?.(e)
        }}
        onTouchEnd={e => {
          swipeProps.onTouchEnd?.(e)
          onTouchEnd?.(e)
        }}
        onTouchCancel={e => {
          swipeProps.onTouchCancel?.(e)
          onTouchCancel?.(e)
        }}
      >
        {children}
        {onClose ? (
          <CloseButton
            circled={circledCloseButton}
            transparent={showXOnHover}
            onClose={onClose}
            disableSwipeToDismiss
          />
        ) : null}
      </motion.div>
    )
  },
)

PopupBase.displayName = 'PopupBase'

export default PopupBase
