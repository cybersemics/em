import { KnownDevices } from 'puppeteer'
import newThoughtCommand from '../../../commands/newThought'
import clickNote from '../helpers/clickNote'
import clickThought from '../helpers/clickThought'
import command from '../helpers/command'
import deviceEmulation from '../helpers/deviceEmulation'
import exportThoughts from '../helpers/exportThoughts'
import gesture from '../helpers/gesture'
import getCaretOffset from '../helpers/getCaretOffset'
import getEditingText from '../helpers/getEditingText'
import keyboard from '../helpers/keyboard'
import newThought from '../helpers/newThought'
import paste from '../helpers/paste'
import press from '../helpers/press'
import setSelection from '../helpers/setSelection'
import waitForCursor from '../helpers/waitForCursor'
import waitForNoteFocus from '../helpers/waitForNoteFocus'
import waitForSelector from '../helpers/waitForSelector'
import { page } from '../session'

vi.setConfig({ testTimeout: 20000, hookTimeout: 20000 })

/** Gets the rendered note and character-relative caret offset. */
const getNoteState = () =>
  page.evaluate(() => {
    const note = document.querySelector('[aria-label="note-editable"]')
    const selection = window.getSelection()
    const focusInsideNote = !!selection?.focusNode && !!note?.contains(selection.focusNode)
    const range = document.createRange()

    if (note && selection?.focusNode && focusInsideNote) {
      range.selectNodeContents(note)
      range.setEnd(selection.focusNode, selection.focusOffset)
    }

    return {
      focusInsideNote,
      offset: note && focusInsideNote ? range.toString().length : null,
      text: note?.textContent ?? null,
    }
  })

/** Waits for the rendered note to match the expected text, or to be removed when null. */
const waitForNoteText = (text: string | null) =>
  page.waitForFunction(
    expected => {
      const note = document.querySelector('[aria-label="note-editable"]')
      return expected === null ? !note : note?.textContent === expected
    },
    {},
    text,
  )

/** Gets the current native selection within the rendered note. */
const getNoteSelection = () =>
  page.evaluate(() => {
    const note = document.querySelector('[aria-label="note-editable"]')
    const selection = window.getSelection()

    return {
      isCollapsed: selection?.isCollapsed ?? null,
      selectedText: selection?.toString() ?? null,
      selectionInsideNote:
        !!note &&
        !!selection?.anchorNode &&
        !!selection.focusNode &&
        note.contains(selection.anchorNode) &&
        note.contains(selection.focusNode),
    }
  })

// https://github.com/cybersemics/em/issues/4479
it('undoes and redoes contiguous note typing with its caret', async () => {
  await newThought('a')
  await command('note')
  await waitForSelector('[aria-label="note-editable"]')
  await keyboard.type('abc')
  await waitForNoteText('abc')

  await press('z', { meta: true })
  await waitForNoteText('')
  const undone = await getNoteState()

  await press('z', { meta: true, shift: true })
  await waitForNoteText('abc')
  const redone = await getNoteState()

  expect({ redone, undone }).toEqual({
    redone: {
      focusInsideNote: true,
      offset: 3,
      text: 'abc',
    },
    undone: {
      focusInsideNote: true,
      offset: 0,
      text: '',
    },
  })
})

// https://github.com/cybersemics/em/pull/4524#issuecomment-4899593086
it('restores the note caret after undo so Backspace edits the note without merging thoughts', async () => {
  await paste(`
    - One
    - Two
      - =note
        - The world of birds
  `)

  const note = await waitForSelector('[aria-label="note-editable"]')
  if (!note) throw new Error('Note editable not found')
  await note.click()
  await press('Home')
  await press('ArrowRight')
  await press('ArrowRight')
  await press('ArrowRight')
  await press('ArrowRight')
  await press('ArrowRight')
  await press('ArrowRight')
  await press('ArrowRight')
  await press('ArrowRight')
  await press('ArrowRight')
  await press('Backspace')
  await waitForNoteText('The worl of birds')

  await press('z', { meta: true })
  await waitForNoteText('The world of birds')
  const undone = await getNoteState()

  await press('Backspace')
  const afterBackspace = await getNoteState()
  // Leave the note, which saves what was typed, as leaving a thought does.
  await press('Escape')

  const exported = (await exportThoughts()).trimEnd()
  expect({ afterBackspace, exported, undone }).toEqual({
    afterBackspace: {
      focusInsideNote: true,
      offset: 8,
      text: 'The worl of birds',
    },
    exported: `
- One
- Two
  - =note
    - The worl of birds`,
    undone: {
      focusInsideNote: true,
      offset: 9,
      text: 'The world of birds',
    },
  })
})

// https://github.com/cybersemics/em/issues/5491
it('undoing the first edit after clicking into a note puts the caret back where the note was clicked', async () => {
  await paste(`
    - One
      - =note
        - Wonderful
  `)

  // A click within a word places the caret where it lands. A click on the left half of the space between two words is
  // recorded one character before where the browser places the caret, for thoughts as well as notes, and Undo restores
  // the recorded offset. #6257 has Undo restore the caret read just before the edit instead, after which the click can
  // land on a space again.
  await clickNote('Wonderful')
  const clicked = await getNoteState()
  if (clicked.offset === null) throw new Error('The click did not place the caret in the note')
  // The click must land inside the text, so that restoring it cannot be mistaken for a caret placed at either end.
  expect(clicked.offset).toBeGreaterThan(0)
  expect(clicked.offset).toBeLessThan('Wonderful'.length)

  await keyboard.type('X')
  await waitForNoteText(`${'Wonderful'.slice(0, clicked.offset)}X${'Wonderful'.slice(clicked.offset)}`)

  await press('z', { meta: true })
  await waitForNoteText('Wonderful')

  expect(await getNoteState()).toEqual({
    focusInsideNote: true,
    offset: clicked.offset,
    text: 'Wonderful',
  })
})

// https://github.com/cybersemics/em/issues/6339
it('undoing Bold in a note leaves the caret where it was when Bold was applied', async () => {
  await paste(`
    - foo bar
      - =note
        - one two
  `)

  await clickNote('one two')
  await press('Home')
  await command('bold')
  await waitForSelector('[aria-label="note-editable"] b')

  await press('z', { meta: true })
  await waitForSelector('[aria-label="note-editable"] b', { hidden: true })

  expect(await getNoteState()).toEqual({
    focusInsideNote: true,
    offset: 0,
    text: 'one two',
  })
})

// https://github.com/cybersemics/em/issues/6339
it('undoing Bold applied to part of a note leaves the caret at the end of what was selected', async () => {
  await paste(`
    - foo bar
      - =note
        - one two
  `)

  await clickNote('one two')
  await press('Home')
  await press('ArrowRight', { shift: true })
  await press('ArrowRight', { shift: true })
  await press('ArrowRight', { shift: true })
  await command('bold')
  await waitForSelector('[aria-label="note-editable"] b')

  await press('z', { meta: true })
  await waitForSelector('[aria-label="note-editable"] b', { hidden: true })

  expect(await getNoteState()).toEqual({
    focusInsideNote: true,
    offset: 'one'.length,
    text: 'one two',
  })
})

// https://github.com/cybersemics/em/issues/6338
it('Backspace edits a note after undoing Bold', async () => {
  await paste(`
    - a
      - =note
        - x
  `)

  await clickNote('x')
  await press('End')
  await command('bold')
  await waitForSelector('[aria-label="note-editable"] b')
  await press('z', { meta: true })
  await waitForSelector('[aria-label="note-editable"] b', { hidden: true })

  await press('Backspace')
  // The deletion is the assertion, so report what the note shows if it never happens.
  try {
    await page.waitForFunction(() => document.querySelector('[aria-label="note-editable"]')?.textContent === '', {
      timeout: 6000,
    })
  } catch {
    throw new Error(`Backspace did not delete x. The note shows ${JSON.stringify(await getNoteState())}.`)
  }

  expect(await getNoteState()).toEqual({
    focusInsideNote: true,
    offset: 0,
    text: '',
  })
})

it('redoes a note edit that was undone after the cursor left the note', async () => {
  await paste(`
    - One
      - =note
        - birds
    - Two
  `)

  const note = await waitForSelector('[aria-label="note-editable"]')
  if (!note) throw new Error('Note editable not found')
  await note.click()
  await press('End')
  await keyboard.type(' of prey')
  await waitForNoteText('birds of prey')

  // move the cursor out of the note, so that undo has a navigation step to revert before the edit
  await clickThought('Two')
  await waitForCursor('Two')

  await press('z', { meta: true })
  await waitForNoteText('birds')

  // the caret returns to the note as the edit is undone
  await waitForNoteFocus()

  await press('z', { meta: true, shift: true })

  const exported = (await exportThoughts()).trimEnd()
  expect(exported).toBe(`
- One
  - =note
    - birds of prey
- Two`)
})

// https://github.com/cybersemics/em/issues/6574
it('restores the caret within the thought when Add Note is undone', async () => {
  await newThought('alpha')
  await press('Home')
  await press('ArrowRight')
  expect(await getCaretOffset()).toBe(1)

  await press('n', { meta: true, alt: true })
  await waitForNoteFocus()

  await press('z', { meta: true })
  await waitForNoteText(null)
  expect(await getCaretOffset()).toBe(1)
})

// https://github.com/cybersemics/em/issues/6574
it('returns the caret to the note when Add Note is redone', async () => {
  await paste(`- a`)
  await clickThought('a')
  await press('n', { meta: true, alt: true })
  await waitForNoteFocus()

  await press('z', { meta: true })
  await waitForNoteText(null)

  await press('z', { meta: true, shift: true })
  await waitForNoteText('')
  await keyboard.type('b')
  await waitForNoteText('b')
  // Leave the note, which saves what was typed, as leaving a thought does.
  await press('Escape')

  const exported = (await exportThoughts()).trimEnd()
  expect(exported).toBe(`
- a
  - =note
    - b`)
})

// https://github.com/cybersemics/em/issues/6574
it('returns the caret to the note when Add Note is redone after the caret moved to the thought', async () => {
  await paste(`- a`)
  await clickThought('a')
  await press('n', { meta: true, alt: true })
  await waitForNoteFocus()

  await clickThought('a')
  await waitForCursor('a')

  await press('z', { meta: true })
  await waitForNoteText(null)

  await press('z', { meta: true, shift: true })
  await waitForNoteText('')
  await keyboard.type('b')
  await waitForNoteText('b')
  // Leave the note, which saves what was typed, as leaving a thought does.
  await press('Escape')

  const exported = (await exportThoughts()).trimEnd()
  expect(exported).toBe(`
- a
  - =note
    - b`)
})

// https://github.com/cybersemics/em/issues/6574
it('puts the caret in the note when Add Note is repeated after it was undone', async () => {
  await paste(`- a`)
  await clickThought('a')
  await press('n', { meta: true, alt: true })
  await waitForNoteFocus()

  await press('z', { meta: true })
  await waitForNoteText(null)

  await press('n', { meta: true, alt: true })
  await waitForNoteText('')
  await keyboard.type('b')
  await waitForNoteText('b')
  // Leave the note, which saves what was typed, as leaving a thought does.
  await press('Escape')

  const exported = (await exportThoughts()).trimEnd()
  expect(exported).toBe(`
- a
  - =note
    - b`)
})

// https://github.com/cybersemics/em/pull/4524#issuecomment-4936720071
it('keeps a double-clicked word selected within a note', async () => {
  await paste(`
    - One
      - =note
        - Hello world
  `)

  const note = await waitForSelector('[aria-label="note-editable"]')
  if (!note) throw new Error('Note editable not found')
  const boundingBox = await note.boundingBox()
  if (!boundingBox) throw new Error('Note bounding box not found')

  await page.mouse.click(boundingBox.x + 1, boundingBox.y + boundingBox.height / 2, { count: 2 })
  await page.evaluate(
    () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  )

  expect(await getNoteSelection()).toEqual({
    isCollapsed: false,
    selectedText: 'Hello',
    selectionInsideNote: true,
  })
})

it('Re-render cursor thought on undo', async () => {
  // create a thought "hello"
  await press('Enter')
  await keyboard.type('hello')

  // create a thought "a"
  await press('Enter')
  await keyboard.type('a')

  // edit "hello" to "hello world"
  await clickThought('hello')
  await press('ArrowRight', { ctrl: true })
  await keyboard.type(' world')

  // undo
  await press('z', { meta: true })

  const thoughtValue = await getEditingText()
  expect(thoughtValue).toBe('hello')
})

/** Dispatches a native undo/redo beforeinput event on the thought currently being edited, as iOS does for a three-finger swipe or shake-to-undo. */
const dispatchNativeHistory = (inputType: 'historyUndo' | 'historyRedo') =>
  page.evaluate(type => {
    const editable = document.querySelector('[data-editing=true] [data-editable]')
    editable?.dispatchEvent(new InputEvent('beforeinput', { inputType: type, bubbles: true, cancelable: true }))
  }, inputType)

// iOS three-finger swipe and shake-to-undo dispatch a beforeinput event with inputType historyUndo/historyRedo rather than Cmd+Z.
// Left to run natively, WebKit's contentEditable undo mutates the DOM out of sync with Redux (duplicating text, e.g. an autocorrected
// word and its original both re-inserted on redo). Verify these events are intercepted and routed through the app's undo/redo. (#4477)
it('Native undo/redo beforeinput (iOS three-finger swipe / shake-to-undo) routes through the app undo/redo', async () => {
  // create a thought "hello"
  await press('Enter')
  await keyboard.type('hello')

  // create a thought "a"
  await press('Enter')
  await keyboard.type('a')

  // edit "hello" to "hello world"
  await clickThought('hello')
  await press('ArrowRight', { ctrl: true })
  await keyboard.type(' world')

  expect(await getEditingText()).toBe('hello world')

  // native undo (dispatched as iOS does, not via Cmd+Z)
  await dispatchNativeHistory('historyUndo')
  expect(await getEditingText()).toBe('hello')

  // native redo restores the edit exactly, without duplicating text
  await dispatchNativeHistory('historyRedo')
  expect(await getEditingText()).toBe('hello world')
})

// https://github.com/cybersemics/em/pull/4692#pullrequestreview-4863986059
it('Native undo places the caret at the end of the restored thought', async () => {
  // create a thought "correct"
  await press('Enter')
  await keyboard.type('correct')

  // create a thought "a"
  await press('Enter')
  await keyboard.type('a')

  // tap into the middle of the thought, then replace the first letter as the iOS keyboard does when it autocorrects a word
  await clickThought('correct')
  await setSelection(0, 1)
  await keyboard.type('C')
  expect(await getEditingText()).toBe('Correct')

  // native undo (dispatched as iOS does, not via Cmd+Z)
  await dispatchNativeHistory('historyUndo')
  expect(await getEditingText()).toBe('correct')
  expect(await getCaretOffset()).toBe('correct'.length)
})

describe('mobile only', () => {
  deviceEmulation.useForSuite(KnownDevices['iPhone 15 Pro'])

  // Test the gesture-level chain because it is assembled above the individual command action-creators and shares one command transaction.
  it('Undo Select All + Categorize chained command in one step', async () => {
    // create thoughts a, b, c
    await gesture(newThoughtCommand)
    await keyboard.type('a')
    await gesture(newThoughtCommand)
    await keyboard.type('b')
    await gesture(newThoughtCommand)
    await keyboard.type('c')

    // Select All + Categorize
    await gesture('ldr' + 'lu')

    // make sure multicursor is disabled after chained command
    const highlightedCountAfterChain = await page.evaluate(
      () => document.querySelectorAll('[data-highlighted=true]').length,
    )

    expect(highlightedCountAfterChain).toBe(0)

    const exported1 = await exportThoughts()
    expect(exported1).toBe(`
- 
  - a
  - b
  - c
`)

    await press('z', { meta: true })

    const exported2 = await exportThoughts()
    expect(exported2).toBe(`
- a
- b
- c
`)

    // make sure multicursor is disabled after undo
    const highlightedCount = await page.evaluate(() => document.querySelectorAll('[data-highlighted=true]').length)

    expect(highlightedCount).toBe(0)
  })
})
