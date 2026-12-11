import { cleanup, render } from '@testing-library/react'
import { createElement, useRef } from 'react'
import TextBackdrop from '../TextBackdrop'

/** How far the SVG starts outside its layer, which TextBackdrop takes as three times its blur. */
const OVERHANG = 36

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

/**
 * Renders a TextBackdrop over some text whose lines are at the given positions, and returns the path it draws. The test
 * DOM has no layout, so the lines are reported through Range.getClientRects. It places the layer at 0, 0, and the SVG
 * starts the overhang outside it, so each line is given that much further up and left on screen than it is in the SVG.
 * The positions below are then the SVG's own, as they appear in the path.
 */
const backdropPath = (lines: { top: number; bottom: number; right: number }[], padding: { x: number; y: number }) => {
  const rects = lines.map(({ top, bottom, right }) => ({
    top: top - OVERHANG,
    bottom: bottom - OVERHANG,
    left: -OVERHANG,
    right: right - OVERHANG,
    width: right,
    height: bottom - top,
  }))
  vi.spyOn(Range.prototype, 'getClientRects').mockReturnValue(
    Object.assign(rects, { item: () => null }) as unknown as DOMRectList,
  )

  /** The text, and the backdrop fitted to it in the same layer. */
  const Backdrop = () => {
    const textRef = useRef<HTMLDivElement>(null)
    return createElement(
      'div',
      null,
      createElement(TextBackdrop, { target: textRef, padding }),
      createElement('div', { ref: textRef }, 'Some text'),
    )
  }
  const { container } = render(createElement(Backdrop))
  return container.querySelector('path')!.getAttribute('d')
}

it('draws nothing for text with no lines', () => {
  expect(backdropPath([], { x: 10, y: 4 })).toBe('')
})

it('covers a single line from the top-left corner to its padded end', () => {
  expect(backdropPath([{ top: 10, bottom: 30, right: 100 }], { x: 5, y: 5 })).toBe('M0 0 L105 0 L105 35 L0 35 Z')
})

it('steps in under a shorter second line', () => {
  expect(
    backdropPath(
      [
        { top: 10, bottom: 30, right: 200 },
        { top: 34, bottom: 50, right: 120 },
      ],
      { x: 10, y: 4 },
    ),
  ).toBe('M0 0 L210 0 L210 34 L130 34 L130 54 L0 54 Z')
})

it('steps out where a longer second line overlaps the first', () => {
  expect(
    backdropPath(
      [
        { top: 10, bottom: 30, right: 100 },
        { top: 34, bottom: 50, right: 180 },
      ],
      { x: 10, y: 4 },
    ),
  ).toBe('M0 0 L110 0 L110 30 L190 30 L190 54 L0 54 Z')
})

it('leaves a gap between lines whose padding does not meet', () => {
  expect(
    backdropPath(
      [
        { top: 0, bottom: 20, right: 100 },
        { top: 60, bottom: 80, right: 50 },
      ],
      { x: 0, y: 0 },
    ),
  ).toBe('M0 0 L100 0 L100 20 L0 20 L0 60 L50 60 L50 80 L0 80 Z')
})
