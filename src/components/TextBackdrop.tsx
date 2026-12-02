import { FC, RefObject, useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { css } from '../../styled-system/css'
import textBackdropPath from '../util/textBackdropPath'

/** How far the backdrop is blurred (px). Its edge fades over about three times this distance. */
const BLUR = 12

/** How far the backdrop extends past the end of each line, and above and below it (px), so the blur fades out clear of the text. */
const PAD_X = 48
const PAD_Y = 22

/**
 * How far the SVG reaches past its layer's top and left edges (px). The blur fades every edge of the shape, so the edges
 * along the layer's own edges are drawn outside it, where their fade cannot be seen.
 */
const OVERHANG = BLUR * 3

/**
 * A dark, blurred shape fitted to the lines of text in the target element, so the text stays legible over whatever is
 * beneath it without darkening anything beside it. It is a staircase that runs from the left edge of the layer it is
 * rendered in to the end of each line, and from the layer's top edge to the last line. It suits text that starts at that
 * left edge, such as the alert in the top-left corner of the screen, where the shape also covers the menu button above
 * the first line. The layer must be positioned, and the shape takes no pointer events.
 *
 * Block elements report the width of their container rather than of their text, so each text node's lines are measured
 * with a Range, along with each icon.
 *
 * The shape is measured after each render and whenever the target's box changes size, such as when a web font finishes
 * loading or the font size changes. ResizeObserver has caused trouble here before (#3356): a callback that set React
 * state changed the layout of the very element it observed, so the browser reported "ResizeObserver loop completed with
 * undelivered notifications". This callback cannot do that. It sets no state, so nothing re-renders, and it writes only
 * attributes of an SVG that is absolutely positioned outside the target, so the target's layout never changes.
 */
const TextBackdrop: FC<{ target: RefObject<HTMLElement | null> }> = ({ target }) => {
  const svgRef = useRef<SVGSVGElement>(null)
  const pathRef = useRef<SVGPathElement>(null)

  const measure = useCallback(() => {
    const text = target.current
    const svg = svgRef.current
    const path = pathRef.current
    const layer = svg?.parentElement
    if (!text || !svg || !path || !layer) return

    // The SVG starts outside its layer, so its own coordinates are offset from the layer's by that overhang. The shape's
    // top and left edges, at the SVG's 0, are then outside the layer too.
    const layerRect = layer.getBoundingClientRect()
    const origin = { top: layerRect.top - OVERHANG, left: layerRect.left - OVERHANG }
    const range = document.createRange()
    const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT)
    const rects: DOMRect[] = []
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim()) continue
      range.selectNodeContents(node)
      rects.push(...range.getClientRects())
    }
    text.querySelectorAll('svg').forEach(icon => rects.push(icon.getBoundingClientRect()))

    const lines = rects
      .filter(rect => rect.width > 0 && rect.height > 0)
      .map(rect => ({ top: rect.top - origin.top, bottom: rect.bottom - origin.top, right: rect.right - origin.left }))
    const right = Math.max(0, ...lines.map(line => line.right)) + PAD_X
    const bottom = Math.max(0, ...lines.map(line => line.bottom)) + PAD_Y

    path.setAttribute('d', textBackdropPath(lines, { padX: PAD_X, padY: PAD_Y }))
    // Room for the blur beyond the shape's right and bottom edges.
    svg.setAttribute('width', String(Math.ceil(right + OVERHANG)))
    svg.setAttribute('height', String(Math.ceil(bottom + OVERHANG)))
  }, [target])

  // Every render may change the text, so the shape is redrawn before the browser paints.
  useLayoutEffect(measure)

  useEffect(() => {
    if (!target.current) return
    const observer = new ResizeObserver(measure)
    observer.observe(target.current)
    return () => observer.disconnect()
  }, [target, measure])

  return (
    <svg
      ref={svgRef}
      aria-hidden
      className={css({
        position: 'absolute',
        top: -OVERHANG,
        left: -OVERHANG,
        overflow: 'visible',
        pointerEvents: 'none',
        filter: `blur(${BLUR}px)`,
      })}
    >
      <path ref={pathRef} className={css({ fill: 'bg' })} />
    </svg>
  )
}

export default TextBackdrop
