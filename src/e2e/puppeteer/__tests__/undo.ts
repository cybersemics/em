import { KnownDevices } from 'puppeteer'
import newThoughtCommand from '../../../commands/newThought'
import click from '../helpers/click'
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
import refresh from '../helpers/refresh'
import setClipboard from '../helpers/setClipboard'
import setSelection from '../helpers/setSelection'
import waitForCursor from '../helpers/waitForCursor'
import waitForEditable from '../helpers/waitForEditable'
import waitForNoteFocus from '../helpers/waitForNoteFocus'
import waitForSelector from '../helpers/waitForSelector'
import { page } from '../session'
import { usePersistentTreecrdtStorage } from '../setup'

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

  await command('undo')
  await waitForNoteText('')
  const undone = await getNoteState()

  await command('redo')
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

// https://github.com/cybersemics/em/pull/6277
it('redoes a pasted no-break space with the caret after it in a note', async () => {
  await paste(`
    - a
      - =note
        - one two
  `)
  await clickNote('one two')
  await press('Home')
  await setClipboard({ text: '\u00a0' })
  await press('v', { ctrl: true })
  await waitForNoteText('\u00a0one two')
  await press('z', { ctrl: true })
  await waitForNoteText('one two')

  await press('z', { ctrl: true, shift: true })

  await waitForNoteText('\u00a0one two')
  expect(await getNoteState()).toEqual({
    focusInsideNote: true,
    offset: 1,
    text: '\u00a0one two',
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

  await command('undo')
  await waitForNoteText('The world of birds')
  const undone = await getNoteState()

  await press('Backspace')
  const afterBackspace = await getNoteState()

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

  await command('undo')
  await waitForNoteText('birds')

  // the caret returns to the note as the edit is undone
  await waitForNoteFocus()

  await command('redo')

  const exported = (await exportThoughts()).trimEnd()
  expect(exported).toBe(`
- One
  - =note
    - birds of prey
- Two`)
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

describe('persistent storage', () => {
  usePersistentTreecrdtStorage()

  // https://github.com/cybersemics/em/pull/6359#pullrequestreview-6068254746
  it('undoes a space typed at the start of a thought when there is nothing else to undo', async () => {
    await paste(`
      - One
      - Two
      - Three
    `)
    await waitForEditable('Three')
    // Reloading empties the undo history, so the unsaved space is all there is to undo.
    await refresh()
    await waitForEditable('Three')

    await clickThought('Three')
    await press('Home')
    await keyboard.type(' ')
    expect(await getEditingText()).toBe(' Three')

    await press('z', { ctrl: true })

    expect(await getEditingText()).toBe('Three')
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

// https://github.com/cybersemics/em/issues/6221
it('redo of a click into another thought should place the caret where the click placed it', async () => {
  await paste(`
    - hello
    - wonderful
  `)

  await clickThought('hello')
  await press('b', { meta: true })
  await waitForEditable('<b>hello</b>')

  // Click after "wonderf".
  await click(await waitForEditable('wonderful'), { offset: 7 })
  await waitForCursor('wonderful')

  // Undo removes the bold along with the click, then Redo restores the bold and Redo again restores the click.
  await press('z', { meta: true })
  await waitForEditable('hello')
  await press('z', { meta: true, shift: true })
  await waitForEditable('<b>hello</b>')
  await press('z', { meta: true, shift: true })
  await waitForCursor('wonderful')

  try {
    await page.waitForFunction(() => window.getSelection()?.focusOffset === 7, { timeout: 5000 })
  } catch {
    throw new Error(`Expected the caret after "wonderf" (7), but it is at ${await getCaretOffset()}.`)
  }
})

it('undo of an edit followed at once by a click into another thought should return the caret to the edited thought', async () => {
  await paste(`
    - hello
    - wonderful
  `)

  await clickThought('hello')
  await press('End')
  // The click comes within the edit throttle, before the edit has been saved.
  await keyboard.type('x')
  await click(await waitForEditable('wonderful'), { offset: 3 })
  await waitForCursor('wonderful')

  await press('z', { meta: true })
  await waitForEditable('hello')
  try {
    await page.waitForFunction(
      () => document.querySelector('[data-editing=true] [data-editable]')?.innerHTML === 'hello',
      { timeout: 5000 },
    )
  } catch {
    throw new Error(`Expected the cursor back on "hello", but it is on "${await getEditingText()}".`)
  }
  expect(await exportThoughts()).toBe(`
- hello
- wonderful
`)
})

it('undo of a note edit followed by a click into another thought should return the caret to the note', async () => {
  await paste(`
    - a
      - =note
        - x
    - b
  `)

  await clickThought('a')
  await clickNote('x')
  await press('End')
  await keyboard.type('y')
  await clickThought('b')
  await waitForCursor('b')

  await press('z', { meta: true })
  await waitForNoteFocus()
  await waitForCursor('a')
  expect(await exportThoughts()).toBe(`
- a
  - =note
    - x
- b
`)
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
// https://github.com/cybersemics/em/issues/6395
it('undo returns the caret to where the arrow keys moved it before the edit', async () => {
  await paste(`
    - one two three
  `)

  await clickThought('one two three')
  await press('End')
  for (let i = 0; i < 10; i++) await press('ArrowLeft')
  await press('Backspace')
  await waitForEditable('on two three')

  await press('z', { meta: true })
  await waitForEditable('one two three')

  expect(await getCaretOffset()).toBe('one'.length)
})

// https://github.com/cybersemics/em/issues/6395
it('undo of deleting a selection made with the keyboard returns the caret to where the selection began', async () => {
  await paste(`
    - one two three
  `)

  await clickThought('one two three')
  await press('End')
  for (let i = 0; i < 10; i++) await press('ArrowLeft')
  // select one from its end, so the selection begins at the end of one
  for (let i = 0; i < 3; i++) await press('ArrowLeft', { shift: true })
  await press('Backspace')
  await waitForEditable(' two three')

  await press('z', { meta: true })
  await waitForEditable('one two three')

  expect(await getCaretOffset()).toBe('one'.length)
})

// https://github.com/cybersemics/em/issues/6395
it('undo of deleting a selection made by dragging returns the caret to where the drag began', async () => {
  await paste(`
    - one two three
  `)

  await clickThought('one two three')

  // drag from the start of one to its end
  const { start, end } = await page.evaluate(() => {
    const editable = [...document.querySelectorAll('[data-editable]')].find(el => el.innerHTML === 'one two three')
    const text = editable?.firstChild
    if (!text) throw new Error('one two three not found')
    const range = document.createRange()
    range.setStart(text, 0)
    range.setEnd(text, 1)
    const first = range.getBoundingClientRect()
    range.setStart(text, 2)
    range.setEnd(text, 3)
    const last = range.getBoundingClientRect()
    const y = first.top + first.height / 2
    return { start: { x: first.left + 1, y }, end: { x: last.right - 0.5, y } }
  })
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 5 })
  await page.mouse.up()

  await press('Backspace')
  await waitForEditable(' two three')

  await press('z', { meta: true })
  await waitForEditable('one two three')

  expect(await getCaretOffset()).toBe(0)
})

// https://github.com/cybersemics/em/issues/6395
it('undo of deleting a word selected by double-clicking returns the caret to the start of the word', async () => {
  await paste(`
    - one two three
  `)

  await clickThought('one two three')

  // double-click the middle of two, away from either end of the word
  const point = await page.evaluate(() => {
    const editable = [...document.querySelectorAll('[data-editable]')].find(el => el.innerHTML === 'one two three')
    const text = editable?.firstChild
    if (!text) throw new Error('one two three not found')
    const range = document.createRange()
    range.setStart(text, 'one t'.length)
    range.setEnd(text, 'one tw'.length)
    const rect = range.getBoundingClientRect()
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  })
  await page.mouse.click(point.x, point.y, { count: 2 })

  await press('Backspace')
  await waitForEditable('one  three')

  await press('z', { meta: true })
  await waitForEditable('one two three')

  expect(await getCaretOffset()).toBe('one '.length)
})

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
