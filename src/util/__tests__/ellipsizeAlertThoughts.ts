import type SimplePath from '../../@types/SimplePath'
import composeAlert from '../composeAlert'
import ellipsizeAlertThoughts from '../ellipsizeAlertThoughts'

const parent =
  'Plan for the family reunion weekend at the lake house in late August, including cabins, boats, and games'
const child = 'Book a larger table at the seafood restaurant near the marina for Saturday dinner with the whole family'

// At 918px and a 16px font, 100 characters fit on one line.
const wide = { innerWidth: 918, fontSize: 16 }

it('shows every thought in full when the message fits on one line', () => {
  const parts = composeAlert`"${{ thought: 'Trip' }}" is read-only so "${{ thought: 'This is a thought' }}" may not be indented.`

  expect(ellipsizeAlertThoughts(parts, { innerWidth: 1280, fontSize: 12 })).toEqual(parts)
})

it('cuts every thought to the longest length that still fits on one line', () => {
  const parts = composeAlert`"${{ thought: parent }}" moved to "${{ thought: child }}".`

  // The result is 99 characters long. One more character per thought would make it 101.
  expect(ellipsizeAlertThoughts(parts, wide)).toEqual(
    composeAlert`"${{ thought: 'Plan for the family reunion weekend at ...' }}" moved to "${{ thought: 'Book a larger table at the seafood rest...' }}".`,
  )
})

it('keeps a short thought in full while cutting a long one', () => {
  const parts = composeAlert`"${{ thought: 'Trip' }}" moved to "${{ thought: child }}".`

  expect(ellipsizeAlertThoughts(parts, wide)).toEqual(
    composeAlert`"${{ thought: 'Trip' }}" moved to "${{ thought: 'Book a larger table at the seafood restaurant near the marina for Saturday din...' }}".`,
  )
})

it('cuts a very long thought to the longest length that fits rather than the ellipsize default', () => {
  // 572 characters, so a cut to a tenth of it, 57 characters, still does not fit.
  const lorem =
    'Lorem Ipsum is simply dummy text of the printing and typesetting industry. Lorem Ipsum has been the industry standard dummy text ever since the 1500s, when an unknown printer took a galley of type and scrambled it to make a type specimen book. It has survived not only five centuries, but also the leap into electronic typesetting, remaining essentially unchanged. It was popularised in the 1960s with the release of Letraset sheets containing Lorem Ipsum passages, and more recently with desktop publishing software like Aldus PageMaker including versions of Lorem Ipsum.'
  const parts = composeAlert`"${{ thought: lorem }}" moved to "${{ thought: parent }}".`

  expect(ellipsizeAlertThoughts(parts, wide)).toEqual(
    composeAlert`"${{ thought: 'Lorem Ipsum is simply dummy text of the...' }}" moved to "${{ thought: 'Plan for the family reunion weekend at ...' }}".`,
  )
})

it('cuts thoughts to the ellipsize default when even that does not fit on one line', () => {
  const parts = composeAlert`"${{ thought: parent }}" moved to "${{ thought: child }}".`

  expect(ellipsizeAlertThoughts(parts, { innerWidth: 375, fontSize: 16 })).toEqual(
    composeAlert`"${{ thought: 'Plan for the f...' }}" moved to "${{ thought: 'Book a larger ...' }}".`,
  )
})

it('returns a thought as visible text and keeps its link', () => {
  const simplePath = ['a', 'b'] as unknown as SimplePath
  const parts = composeAlert`Added "${{ thought: '<b>Trip</b> &amp; dinner', simplePath }}" to favorites`

  expect(ellipsizeAlertThoughts(parts, wide)).toEqual(
    composeAlert`Added "${{ thought: 'Trip & dinner', simplePath }}" to favorites`,
  )
})

it('counts only the visible text of a thought when deciding whether the message fits on one line', () => {
  // The message is 89 characters of visible text, but 125 with the markup, which would not fit on one line.
  const thought =
    '<span style="color: red">Book a larger table</span> at the seafood restaurant near the marina &amp; pier'
  const parts = composeAlert`Added "${{ thought }}" to favorites`

  expect(ellipsizeAlertThoughts(parts, wide)).toEqual(
    composeAlert`Added "${{ thought: 'Book a larger table at the seafood restaurant near the marina & pier' }}" to favorites`,
  )
})

it('cuts thoughts to fit maxWidth when it is narrower than the screen', () => {
  const parts = composeAlert`"${{ thought: parent }}" moved to "${{ thought: child }}".`

  // A wide screen capped at the width of `wide` fits the same 100 characters.
  expect(ellipsizeAlertThoughts(parts, { innerWidth: 2000, fontSize: 16, maxWidth: 918 * 0.97 })).toEqual(
    ellipsizeAlertThoughts(parts, wide),
  )
})
