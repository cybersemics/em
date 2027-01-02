import clickThought from '../helpers/clickThought'
import exportThoughts from '../helpers/exportThoughts'
import getEditingText from '../helpers/getEditingText'
import keyboard from '../helpers/keyboard'
import multiselectThoughts from '../helpers/multiselectThoughts'
import paste from '../helpers/paste'
import press from '../helpers/press'
import waitForCursor from '../helpers/waitForCursor'
import waitForEditable from '../helpers/waitForEditable'
import waitForEditingTextChange from '../helpers/waitForEditingTextChange'
import waitForNoteFocus from '../helpers/waitForNoteFocus'
import { page } from '../session'

// https://github.com/cybersemics/em/issues/6001
it('pressing Enter mid-note creates an empty sibling without changing the thought or the note', async () => {
  await paste(`- aaa bbb ccc ddd`)
  await clickThought('aaa bbb ccc ddd')
  await press('n', { meta: true, alt: true })
  await waitForNoteFocus()
  await keyboard.type('eee fff ggg')

  // place the caret after "eee"
  await press('Home')
  await press('ArrowRight')
  await press('ArrowRight')
  await press('ArrowRight')
  await press('Enter')
  await waitForEditingTextChange('aaa bbb ccc ddd')

  expect(await getEditingText()).toBe('')
  expect(await exportThoughts()).toBe(`
- aaa bbb ccc ddd
  - =note
    - eee fff ggg
- 
`)
})

// https://github.com/cybersemics/em/pull/6004#discussion_r4304406695
it('pressing Enter mid-note with one thought multiselected creates an empty sibling without changing the thought or the note', async () => {
  await paste(`- foo bar`)
  await multiselectThoughts(['foo bar'])
  await press('n', { meta: true, alt: true })
  await waitForNoteFocus()
  await keyboard.type('hello world')

  // place the caret after "hello"
  await press('Home')
  await press('ArrowRight')
  await press('ArrowRight')
  await press('ArrowRight')
  await press('ArrowRight')
  await press('ArrowRight')
  await press('Enter')
  await waitForEditingTextChange('foo bar')

  expect(await getEditingText()).toBe('')
  expect(await exportThoughts()).toBe(`
- foo bar
  - =note
    - hello world
- 
`)
})

// https://github.com/cybersemics/em/pull/6004#discussion_r4304406695
it('pressing Enter mid-note with multiple thoughts multiselected creates an empty sibling after each without changing their text', async () => {
  await paste(`
    - foo bar
    - baz qux
  `)
  await multiselectThoughts(['foo bar', 'baz qux'])
  await press('n', { meta: true, alt: true })
  await waitForNoteFocus()
  await keyboard.type('hello world')

  // place the caret after "hello"
  await press('Home')
  await press('ArrowRight')
  await press('ArrowRight')
  await press('ArrowRight')
  await press('ArrowRight')
  await press('ArrowRight')
  await press('Enter')
  await waitForEditingTextChange('baz qux')

  expect(await getEditingText()).toBe('')
  expect(await exportThoughts()).toBe(`
- foo bar
  - =note
    - 
- 
- baz qux
  - =note
    - hello world
- 
`)
})

// Parity with main for the first #5491 PR. Remove when notes show link icons and superscripts (#6530).
it('wraps a note that contains a url rather than truncating it', async () => {
  const url = `https://example.com/${'very-'.repeat(60)}long-path`
  await paste(`
    - a
      - =note
        - ${url}
    - b
  `)
  await clickThought('b')

  const note = await page.waitForSelector('[aria-label="note-editable"]')
  const { height, lineHeight, overflows } = await note!.evaluate(el => ({
    height: el.getBoundingClientRect().height,
    lineHeight: parseFloat(getComputedStyle(el).lineHeight),
    overflows: el.scrollWidth > el.clientWidth,
  }))

  expect(height).toBeGreaterThan(lineHeight * 1.5)
  expect(overflows).toBe(false)
})

// https://github.com/cybersemics/em/issues/5491
// The thought annotation is drawn over the note when it has a style annotation, and always on iOS Safari for the faux caret.
it('leaves the same space after a note with a thought annotation as after one without', async () => {
  await paste(`
    - a
      - =note
        - Plain note
    - b
      - =note
        - Highlighted note
          - =styleAnnotation
            - backgroundColor
              - rgb(0, 0, 255)
    - c
  `)
  await clickThought('c')

  const { afterPlain, afterHighlighted } = await page.evaluate(() => {
    /** Returns the bounding rect of the editable with the given text. */
    const rect = (text: string) =>
      Array.from(document.querySelectorAll('[data-editable]'))
        .find(el => (el as HTMLElement).innerText === text)!
        .getBoundingClientRect()
    return {
      afterPlain: rect('b').top - rect('Plain note').bottom,
      afterHighlighted: rect('c').top - rect('Highlighted note').bottom,
    }
  })

  expect(afterHighlighted).toBeCloseTo(afterPlain, 0)
})

// https://github.com/cybersemics/em/issues/5491
// A note's text lines up with its thought's text whether or not the thought's bullet is hidden. c is a thought whose
// bullet is shown, for comparison.
it.each([
  [
    'its parent hides its bullet with =children/=bullet',
    `
      - a
        - =children
          - =bullet
            - None
        - b
          - =note
            - Note b
      - c
        - =note
          - Note c
    `,
  ],
  [
    'it hides the bullets of its grandchildren with =grandchildren/=bullet',
    `
      - a
        - b
          - =grandchildren
            - =bullet
              - None
          - =note
            - Note b
      - c
        - =note
          - Note c
    `,
  ],
])('lines up a note with its thought when %s', async (_description, text) => {
  await paste(text)
  await clickThought('a')
  await waitForEditable('Note b')

  const { offset, offsetOfControl } = await page.evaluate(() => {
    /** Returns the left edge of the editable with the given text. */
    const left = (text: string) =>
      Array.from(document.querySelectorAll('[data-editable]'))
        .find(el => (el as HTMLElement).innerText === text)!
        .getBoundingClientRect().left
    return { offset: left('Note b') - left('b'), offsetOfControl: left('Note c') - left('c') }
  })

  expect(offset).toBeCloseTo(offsetOfControl, 0)
})

// https://github.com/cybersemics/em/issues/6742
describe('multiple notes', () => {
  /** Returns the top and bottom of the editable with the given text. */
  const verticalBounds = (text: string) =>
    page.evaluate(text => {
      const rect = Array.from(document.querySelectorAll('[data-editable]'))
        .find(el => (el as HTMLElement).innerText === text)!
        .getBoundingClientRect()
      return { top: rect.top, bottom: rect.bottom }
    }, text)

  it('stacks the notes beneath their thought, and keeps the cursor on the thought with the caret in a later note', async () => {
    await paste(`
      - a
        - =note
          - Note x
          - Note y
      - b
    `)
    await clickThought('Note y')
    await waitForCursor('Note y')

    const a = await verticalBounds('a')
    const x = await verticalBounds('Note x')
    const y = await verticalBounds('Note y')
    const b = await verticalBounds('b')
    expect(x.top).toBeGreaterThanOrEqual(a.top)
    expect(y.top).toBeGreaterThanOrEqual(x.bottom - 1)
    expect(b.top).toBeGreaterThanOrEqual(y.bottom)

    // the cursor overlay is drawn on the thought the notes belong to
    const overlayTop = await page.$eval('[data-testid="bullet-cursor-overlay"]', el => el.getBoundingClientRect().top)
    expect(overlayTop).toBeGreaterThanOrEqual(a.top)
    expect(overlayTop).toBeLessThan(a.bottom)
  })

  it('stacks the notes of a table column 1 thought beneath it, and clears them before the next row', async () => {
    await paste(`
      - t
        - =view
          - Table
        - a
          - =note
            - Note x
            - Note y
          - c
        - b
          - d
    `)
    await clickThought('t')
    await waitForEditable('Note y')

    const x = await verticalBounds('Note x')
    const y = await verticalBounds('Note y')
    const b = await verticalBounds('b')
    expect(y.top).toBeGreaterThanOrEqual(x.bottom - 1)
    expect(b.top).toBeGreaterThanOrEqual(y.bottom)
  })
})
