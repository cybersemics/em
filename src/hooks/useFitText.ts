import { once } from 'lodash'
import { RefObject, useLayoutEffect } from 'react'

/** Returns the canvas context every fit measures with. One context serves them all, since measuring only sets its font. It is created on first use rather than when the module loads, so that importing a component that fits text does not create a canvas. */
const getMeasuringContext = once(() => document.createElement('canvas').getContext('2d'))

/**
 * Fit one line of text and an optional inline icon in the width left by the other controls.
 * The controls outside the label have their own widths. An icon inside the label scales with
 * its font, so we can fit the pair with one canvas measurement and no trial layouts.
 */
const useFitText = (
  ref: RefObject<HTMLElement | null>,
  {
    text,
    maxFontSize,
    inlineIcon,
  }: {
    /** The text to fit. Pass an empty string to leave the element at maxFontSize, such as an input once it has a value. */
    text: string
    /** The largest font size in px, which is what the text is shown at whenever it fits. */
    maxFontSize: number
    /** A square icon inside the fitted element that scales with the text up to a pixel limit. */
    inlineIcon?: { widthEm: number; maxWidthPx: number }
  },
) => {
  useLayoutEffect(() => {
    const element = ref.current
    const parent = element?.parentElement
    const context = getMeasuringContext()
    if (!element || !parent || !context) return
    if (!text) {
      element.style.fontSize = `${maxFontSize}px`
      return
    }

    /** Measures the text at maxFontSize against the room the parent leaves for it, and sets the font size that fits. */
    const fit = () => {
      const style = window.getComputedStyle(element)
      const parentStyle = window.getComputedStyle(parent)
      // Siblings taken out of the flow, such as an icon laid over an input, do not take room from the text.
      const siblings = [...parent.children].filter(
        child => child !== element && !['absolute', 'fixed'].includes(window.getComputedStyle(child).position),
      )
      const gap = parseFloat(parentStyle.columnGap) || 0
      const iconGap = inlineIcon ? parseFloat(style.columnGap) || 0 : 0
      const room =
        parent.clientWidth -
        parseFloat(parentStyle.paddingLeft) -
        parseFloat(parentStyle.paddingRight) -
        siblings.reduce((total, sibling) => total + sibling.getBoundingClientRect().width, 0) -
        gap * siblings.length -
        iconGap -
        parseFloat(style.paddingLeft) -
        parseFloat(style.paddingRight) -
        // The browser lays the text out a fraction of a pixel wider than the canvas measures it. Without this margin, text sized to exactly fill the room overflows it by that fraction and is cut off.
        1

      context.font = `${style.fontStyle} ${style.fontWeight} ${maxFontSize}px ${style.fontFamily}`
      // A percentage letter spacing is relative to the font size, and stays a percentage in the computed style, which the canvas does not accept.
      context.letterSpacing =
        style.letterSpacing === 'normal'
          ? '0px'
          : style.letterSpacing.endsWith('%')
            ? `${(parseFloat(style.letterSpacing) / 100) * maxFontSize}px`
            : style.letterSpacing
      const textWidthEm = context.measureText(text).width / maxFontSize
      const pairSize = room / (textWidthEm + (inlineIcon?.widthEm ?? 0))
      // If the icon hits its cap first, the text can use the rest of the row.
      const fitSize =
        inlineIcon && pairSize * inlineIcon.widthEm > inlineIcon.maxWidthPx
          ? (room - inlineIcon.maxWidthPx) / textWidthEm
          : pairSize
      element.style.fontSize = `${Math.min(maxFontSize, fitSize)}px`
    }

    fit()
    // Changing the font size changes the parent's height but not its width, so the observer settles after one extra call.
    const observer = new ResizeObserver(fit)
    observer.observe(parent)
    // A web font that finishes loading after the fit leaves the text measured with the fallback font's metrics, and loading it does not resize the parent, so fit again once it has loaded. The dialog's text is set in Radio Canada, which loads after the page.
    document.fonts.addEventListener('loadingdone', fit)
    return () => {
      observer.disconnect()
      document.fonts.removeEventListener('loadingdone', fit)
    }
  }, [ref, text, maxFontSize, inlineIcon])
}

export default useFitText
