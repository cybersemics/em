/** A line of text to sit on the backdrop: where it starts and ends vertically, and where it ends on the right (px). */
export interface TextLine {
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

export default textBackdropPath
