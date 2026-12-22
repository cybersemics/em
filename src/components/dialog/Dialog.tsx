import { MotionValue, motion } from 'motion/react'
import React, { CSSProperties, PropsWithChildren, useCallback, useEffect, useRef } from 'react'
import { css, cx } from '../../../styled-system/css'
import { dialogRecipe } from '../../../styled-system/recipes'
import useBreakpoint from '../../hooks/useBreakpoint'
import useOnClickOutside from '../../hooks/useOnClickOutside'
import usePositionFixed from '../../hooks/usePositionFixed'

interface DialogProps {
  animation?: { opacity: MotionValue<number>; scale: MotionValue<number> }
  onClose: () => void
  nodeRef: React.RefObject<HTMLDivElement | null>
  /** The unobscured viewport height when an overlay keyboard is visible. */
  availableHeight?: number
  /** Keep the dialog anchored as the keyboard closes. */
  alignTop?: boolean
  /**
   * Painted in the overlay just before the scaling wrapper, over the app and its scrim and under the glass. A
   * backdrop-filter must live here rather than in children: inside the wrapper Chrome cannot see the app behind it.
   */
  backdrop?: React.ReactNode
}

/**
 * Full-screen overlay and scaling wrapper for a liminal glass dialog. Callers compose its parts as children: the glass sheet (DialogGlass) and anything that sits outside it, such as a footer. All styling lives in dialogRecipe.
 */
const Dialog: React.FC<PropsWithChildren<DialogProps>> = ({
  children,
  onClose,
  nodeRef,
  animation,
  backdrop,
  availableHeight,
  alignTop,
}) => {
  const wrapperRef = useRef<HTMLDivElement | null>(null)
  const dialog = dialogRecipe()
  const isDesktop = useBreakpoint('lg')
  const positionFixed = usePositionFixed({
    keyboardOpen: availableHeight !== undefined,
    safeArea: false,
    scrollThrottle: 100,
  })

  // Close the dialog when the user clicks or taps outside of it. A press on a surface layered above the dialog, marked
  // data-above-dialog, is not outside it: the dialog is still what the user is working in.
  const closeUnlessAbove = useCallback(
    (event: MouseEvent | TouchEvent) => {
      if (event.target instanceof Element && event.target.closest('[data-above-dialog]')) return
      onClose()
    },
    [onClose],
  )
  useOnClickOutside(wrapperRef, closeUnlessAbove)

  /**
   * Disable swipe-to-go-back.
   * On iOS Safari, swiping from the left edge of the page functions similarly to hitting the back button.
   * This is disabled in the main app, probably by MultiGesture, and needs to be disabled while a dialog is open.
   */
  useEffect(() => {
    const overlayElement = nodeRef.current
    const dialogElement = wrapperRef.current

    if (!overlayElement || !dialogElement) return

    /** This event handler prevents touch events from propagating to the page. */
    const preventTouchMove = (e: TouchEvent) => {
      const target = e.target as Node
      if (!dialogElement.contains(target)) {
        e.preventDefault()
      }
    }

    overlayElement.addEventListener('touchmove', preventTouchMove, { passive: false })

    return () => {
      overlayElement.removeEventListener('touchmove', preventTouchMove)
    }
  }, [nodeRef])

  return (
    <>
      <motion.div
        ref={nodeRef}
        data-testid='dialog-overlay'
        className={cx(
          dialog.overlay,
          alignTop || availableHeight !== undefined
            ? css({
                // Keep the header light at its usual position and size for an 80dvh sheet as the form resizes.
                '--dialog-light-top': '-10dvh',
                '--dialog-light-height': '32dvh',
                lgDown: {
                  '--dialog-max-height': 'calc(100dvh - env(safe-area-inset-top) - env(safe-area-inset-bottom) - 2rem)',
                },
                alignItems: 'flex-start',
                paddingTop: 'calc(env(safe-area-inset-top) + 1rem)',
                paddingBottom: '1rem',
                boxSizing: 'border-box',
                touchAction: 'pan-y',
              })
            : undefined,
        )}
        style={{
          opacity: isDesktop ? 1 : animation?.opacity,
          ...(availableHeight !== undefined
            ? ({
                ...positionFixed,
                // Safari shows the page behind its keyboard controls beyond the visual viewport.
                height: positionFixed.position === 'absolute' ? '100dvh' : availableHeight,
                bottom: 'auto',
                '--dialog-max-height': `calc(${availableHeight}px - env(safe-area-inset-top) - 2rem)`,
              } as CSSProperties)
            : undefined),
        }}
      >
        <motion.div className={dialog.appScrim} style={{ opacity: animation?.opacity }} />
        {/* Soft full-screen color glow rendered behind the glass. */}
        <div className={dialog.backgroundGlow} />
        {backdrop}

        {/* Wrapper around the glass sheet — lets unclipped highlights bleed past the glass edges. */}
        <motion.div ref={wrapperRef} className={dialog.wrapper} style={{ scale: animation?.scale }}>
          {/* Top-of-screen light highlight that bleeds past the glass top edge. */}
          <div className={dialog.highlightUnclipped} />
          {/* Rainbow refraction that bleeds past the glass top edge. */}
          <div className={dialog.rainbowUnclipped} />

          {children}
        </motion.div>
      </motion.div>
    </>
  )
}

export default Dialog
