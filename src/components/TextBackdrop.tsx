import { FC, RefObject, useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { css } from '../../styled-system/css'

/** How far the backdrop is blurred (px). Its edge fades over about three times this distance. */
const BLUR = 12

/**
 * How far the SVG reaches past its layer's top and left edges (px). The blur fades every edge of the shape, so the edges
 * along the layer's own edges are drawn outside it, where their fade cannot be seen.
 */
const OVERHANG = BLUR * 3

/** A line of text to sit on the backdrop: where it starts and ends vertically, and where it ends on the right (px). */
interface TextLine {
  top: number
  bottom: number
  right: number
}

/**
 * Traces an SVG path around lines of text that start at the left edge, as a staircase whose right edge follows each
 * line's length, so a dark shape drawn from it sits behind the text and nothing else. Each line is padded by padX to the
 * right and padY above and below, which is what lets the lines of a paragraph overlap into one shape and leaves room for
 * a blur to soften the edge without uncovering the text. The shape always runs from the top edge (y = 0) to the last
 * line, so whatever sits above the first line, such as a menu button in the corner, is covered too. Where lines
 * overlap vertically, the longer one wins. Returns an empty string for no lines.
 */
const textBackdropPath = (lines: TextLine[], { padX, padY }: { padX: number; padY: number }): string => {
  if (lines.length === 0) return ''

  const padded = lines.map(line => ({ top: line.top - padY, bottom: line.bottom + padY, right: line.right + padX }))
  const firstTop = Math.min(...padded.map(line => line.top))
  // Stretch the topmost line up to the top edge.
  const boxes = padded.map(box => (box.top === firstTop ? { ...box, top: 0 } : box))

  // The y positions where the right edge can change, top to bottom.
  const edges = [...new Set(boxes.flatMap(box => [box.top, box.bottom]))].sort((a, b) => a - b)

  // The right edge across each band between consecutive edges: the longest line that covers the band, or 0 in a gap.
  // Neighbouring bands with the same right edge are merged, so the path has a corner only where the edge moves.
  const bands = edges.slice(0, -1).reduce<{ top: number; bottom: number; right: number }[]>((acc, top, i) => {
    const bottom = edges[i + 1]
    const right = Math.max(0, ...boxes.filter(box => box.top < bottom && box.bottom > top).map(box => box.right))
    const prev = acc[acc.length - 1]
    if (prev?.right === right) {
      prev.bottom = bottom
      return acc
    }
    return [...acc, { top, bottom, right }]
  }, [])

  /** Rounds to a tenth of a pixel, which is finer than the blur can show and keeps the path short. */
  const round = (n: number) => Math.round(n * 10) / 10

  const points = bands.flatMap(band => [
    [band.right, band.top],
    [band.right, band.bottom],
  ])
  const last = edges[edges.length - 1]
  return `M0 0 ${points.map(([x, y]) => `L${round(x)} ${round(y)}`).join(' ')} L0 ${round(last)} Z`
}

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
const TextBackdrop: FC<{
  /** The element whose text the shape is fitted to. */
  target: RefObject<HTMLElement | null>
  /**
   * How far the shape extends past the end of each line (x), and above and below it (y), in px. It needs to be at least
   * the blur's fade so that the fade lands clear of the text; more covers whatever behind the text sticks out further.
   */
  padding?: { x: number; y: number }
}> = ({ target, padding = { x: BLUR * 3, y: BLUR } }) => {
  const { x: padX, y: padY } = padding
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
    const right = Math.max(0, ...lines.map(line => line.right)) + padX
    const bottom = Math.max(0, ...lines.map(line => line.bottom)) + padY

    path.setAttribute('d', textBackdropPath(lines, { padX, padY }))
    // Room for the blur beyond the shape's right and bottom edges.
    svg.setAttribute('width', String(Math.ceil(right + OVERHANG)))
    svg.setAttribute('height', String(Math.ceil(bottom + OVERHANG)))
  }, [target, padX, padY])

  // Every render may change the text, so the shape is redrawn before the browser paints.
  useLayoutEffect(measure)

  useEffect(() => {
    if (!target.current) return
    // The target may come after this component in the tree, as the alert's text does, so its ref is attached only after
    // the layout effect above first runs. By now it is, so the shape is drawn when the target first appears.
    measure()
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
