import { MotionValue, useMotionValue } from 'motion/react'
import { useCallback, useLayoutEffect } from 'react'
import { isCapacitor, isSafari } from '../browser'
import viewportStore from '../stores/viewportStore'
import virtualKeyboardStore from '../stores/virtualKeyboardStore'
import useScrollTop from './useScrollTop'

type PositionFixedOptions = {
  /** Anchor the element to the bottom instead of the top. */
  fromBottom?: boolean
  /** Additional pixel offset from the anchored edge (top or bottom). */
  offset?: number
  /** Container height for bottom positioning on mobile Safari. */
  height?: number
  /** Hold the last anchor while the consumer animates away independently of the keyboard. */
  paused?: boolean
}

/**
 * Safe-area-aware, keyboard-aware and iOS-safe fixed positioning for mobile.
 *
 * Returns `{ position, top, bottom }` styles that keep an element pinned to a viewport edge, while offsetting the
 * position of the element to ensure it remains visible when the keyboard is open and avoids safe areas.
 * Bottom-anchored consumers receive MotionValues for their keyboard-dependent styles and must use a Motion element.
 * Scalar store subscriptions update those values without rendering the consumer on each keyboard frame.
 *
 * The hook handles three concerns:
 *
 * 1. Safe-area insets: Offsets elements from the notch/status bar (top) and home indicator
 * (bottom) on rounded screens via `env(safe-area-inset-top)` / `env(safe-area-inset-bottom)`.
 *
 * 2. Keyboard avoidance: For bottom-anchored elements, offsets y position by the virtual keyboard
 * height – ensuring they remain visible even when the keyboard is open.
 *
 * 3. Broken `position: fixed` on iOS Safari: In MobileSafari, position: fixed is disabled when the keyboard
 * opens, leaving elements to scroll out of place. The workaround is to switch to `position: absolute`\
 * and recompute `top` from the current scroll position on every scroll frame, effectively re-implementing
 * fixed positioning.
 *
 */
function usePositionFixed(options?: PositionFixedOptions & { fromBottom?: false }): {
  position: 'fixed' | 'absolute'
  top?: string
  bottom?: string
}
function usePositionFixed(options: PositionFixedOptions): {
  position: 'fixed' | 'absolute'
  top?: string | MotionValue<string>
  bottom?: string
  translate?: MotionValue<string>
}
function usePositionFixed({ fromBottom, offset = 0, height, paused }: PositionFixedOptions = {}): {
  position: 'fixed' | 'absolute'
  top?: string | MotionValue<string>
  bottom?: string
  translate?: MotionValue<string>
} {
  const keyboardOpen = virtualKeyboardStore.useSelector(state => state.open)
  // On iOS Safari, emulate `position: fixed` using absolute positioning when the virtual keyboard is open.
  const position = keyboardOpen && isSafari() && !isCapacitor() ? 'absolute' : 'fixed'

  // Only subscribe to scroll events when emulating with position: fixed. mode — in fixed mode, scroll position
  // is irrelevant and listening would cause unnecessary re-renders.
  const scrollTop = useScrollTop({ disabled: position === 'fixed' })
  const { innerHeight } = viewportStore.useState()

  const bodyHeight = position === 'absolute' && fromBottom ? document.body.scrollHeight : 0
  const currentHeight = virtualKeyboardStore.getState().height
  const keyboardTranslate = useMotionValue(`0 ${-currentHeight}px`)

  /**
   * Clamp the visible bottom to the document, then subtract the popup height and both offsets.
   * Keep the same MotionValue bound when switching to fixed positioning. Removing it leaves the last
   * document coordinate on the element, displacing the popup by the page's scroll distance.
   */
  const calculateKeyboardTop = useCallback(
    (value: number) =>
      position === 'absolute'
        ? `calc(min(${bodyHeight}px, ${scrollTop + innerHeight}px - ${value}px) - ${(height ?? 0) + offset}px - env(safe-area-inset-bottom))`
        : 'auto',
    [position, bodyHeight, scrollTop, innerHeight, height, offset],
  )
  const keyboardTop = useMotionValue(calculateKeyboardTop(currentHeight))
  useLayoutEffect(() => {
    if (!fromBottom || paused) return
    /** Maps scalar geometry directly to declarative styles, without another derived-value frame. */
    const update = (value: number) => {
      keyboardTranslate.set(`0 ${-value}px`)
      keyboardTop.set(calculateKeyboardTop(value))
    }
    update(virtualKeyboardStore.getState().height)
    return virtualKeyboardStore.subscribeSelector(state => state.height, update)
  }, [fromBottom, paused, calculateKeyboardTop, keyboardTranslate, keyboardTop])

  if (fromBottom) {
    return position === 'absolute'
      ? { position, top: keyboardTop }
      : {
          position,
          top: keyboardTop,
          bottom: `calc(env(safe-area-inset-bottom) + ${offset}px)`,
          // Moving by the keyboard height with translate avoids a layout on each frame.
          translate: keyboardTranslate,
        }
  }

  return {
    position,
    top:
      position === 'absolute'
        ? `calc(${scrollTop}px + env(safe-area-inset-top) + ${offset}px)`
        : `calc(env(safe-area-inset-top) + ${offset}px)`,
    bottom: undefined,
  }
}

export default usePositionFixed
