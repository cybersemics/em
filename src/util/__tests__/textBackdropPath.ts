import textBackdropPath from '../../util/textBackdropPath'

it('returns an empty path for no lines', () => {
  expect(textBackdropPath([], { padX: 10, padY: 4 })).toBe('')
})

it('covers a single line from the top-left corner to its padded end', () => {
  expect(textBackdropPath([{ top: 10, bottom: 30, right: 100 }], { padX: 5, padY: 5 })).toBe(
    'M0 0 L105 0 L105 35 L0 35 Z',
  )
})

it('steps in under a shorter second line', () => {
  expect(
    textBackdropPath(
      [
        { top: 10, bottom: 30, right: 200 },
        { top: 34, bottom: 50, right: 120 },
      ],
      { padX: 10, padY: 4 },
    ),
  ).toBe('M0 0 L210 0 L210 34 L130 34 L130 54 L0 54 Z')
})

it('steps out where a longer second line overlaps the first', () => {
  expect(
    textBackdropPath(
      [
        { top: 10, bottom: 30, right: 100 },
        { top: 34, bottom: 50, right: 180 },
      ],
      { padX: 10, padY: 4 },
    ),
  ).toBe('M0 0 L110 0 L110 30 L190 30 L190 54 L0 54 Z')
})

it('leaves a gap between lines whose padding does not meet', () => {
  expect(
    textBackdropPath(
      [
        { top: 0, bottom: 20, right: 100 },
        { top: 60, bottom: 80, right: 50 },
      ],
      { padX: 0, padY: 0 },
    ),
  ).toBe('M0 0 L100 0 L100 20 L0 20 L0 60 L50 60 L50 80 L0 80 Z')
})
