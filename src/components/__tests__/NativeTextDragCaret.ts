import { fireEvent } from '@testing-library/react'
import { act } from 'react'
import { importTextActionCreator as importText } from '../../actions/importText'
import { toggleContextViewActionCreator as toggleContextView } from '../../actions/toggleContextView'
import { undoActionCreator as undo } from '../../actions/undo'
import { HOME_TOKEN } from '../../constants'
import exportContext from '../../selectors/exportContext'
import { getChildrenRanked } from '../../selectors/getChildren'
import store from '../../stores/app'
import createTestApp, { cleanupTestApp } from '../../test-helpers/createTestApp'
import selectRange from '../../test-helpers/selectRange'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'

// The platform is read from the user agent when the browser module loads, so it must be set before any import. The
// native text drag handlers in useNativeTextDrag are gated on isAndroid, which is true for both Android browsers and
// the Android app, so an Android Chrome user agent covers both.
vi.hoisted(() => {
  Object.defineProperty(navigator, 'userAgent', {
    configurable: true,
    value:
      'Mozilla/5.0 (Linux; Android 16; SM-A566B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
  })
})

beforeEach(createTestApp)
afterEach(cleanupTestApp)

/** Imports the given outline into the home context. */
const importOutline = async (text: string) => {
  act(() => {
    store.dispatch(importText({ text }))
  })
  await act(vi.runOnlyPendingTimersAsync)
}

/** Returns the editable of the thought with the given text, which may be split by formatting. */
const getEditable = (text: string) => {
  const editable = [...document.querySelectorAll<HTMLElement>('[data-editable]')].find(
    editable => editable.textContent === text,
  )
  if (!editable) throw new Error(`No editable with the text "${text}"`)
  return editable
}

/** Returns the position of the rendered drop caret, or null if none is rendered. */
const getDropCaret = () => {
  const caret = document.querySelector<HTMLElement>('[data-testid="native-text-drag-caret"]')
  return caret && { x: caret.style.left, y: caret.style.top, height: caret.style.height }
}

/** Selects the given word in the editable, as a double tap does. */
const selectWord = (editable: HTMLElement, word: string) => {
  const start = editable.textContent!.indexOf(word)
  selectRange(editable, start, start + word.length)
}

/**
 * Lays out the editable for document.caretRangeFromPoint, which JSDOM does not implement, with the caret before the
 * given word on the line at y 50–70.
 */
const layOutCaretBefore = (editable: HTMLElement, word: string) => {
  Object.defineProperty(document, 'caretRangeFromPoint', {
    configurable: true,
    value: (x: number, y: number) => {
      if (y < 50 || y > 70) return null
      const walker = document.createTreeWalker(editable, NodeFilter.SHOW_TEXT)
      let text = walker.nextNode()!
      while (!text.textContent!.includes(word)) text = walker.nextNode()!
      const range = document.createRange()
      range.setStart(text, text.textContent!.indexOf(word))
      return Object.assign(range, { getBoundingClientRect: () => new DOMRect(x, 50, 0, 20) })
    },
  })
  onTestFinished(() => {
    delete (document as { caretRangeFromPoint?: unknown }).caretRangeFromPoint
  })
}

/**
 * Lays out the editable for document.caretRangeFromPoint, which JSDOM does not implement, with the caret at the end of
 * its text on the line at y 50–70.
 */
const layOutCaretAtEnd = (editable: HTMLElement) => {
  Object.defineProperty(document, 'caretRangeFromPoint', {
    configurable: true,
    value: (x: number, y: number) => {
      if (y < 50 || y > 70) return null
      const walker = document.createTreeWalker(editable, NodeFilter.SHOW_TEXT)
      let text = walker.nextNode()!
      for (let next = walker.nextNode(); next; next = walker.nextNode()) text = next
      const range = document.createRange()
      range.setStart(text, text.textContent!.length)
      return Object.assign(range, { getBoundingClientRect: () => new DOMRect(x, 50, 0, 20) })
    },
  })
  onTestFinished(() => {
    delete (document as { caretRangeFromPoint?: unknown }).caretRangeFromPoint
  })
}

/** Long presses the selected text in the editable until a native drag starts. Returns the dragstart event. */
const startDrag = async (editable: HTMLElement) => {
  const dragStart = new Event('dragstart', { bubbles: true, cancelable: true })
  editable.firstChild!.dispatchEvent(dragStart)
  await act(vi.runOnlyPendingTimersAsync)
  return dragStart
}

/** Drags to a finger 40px below the drop caret laid out by layOutCaretBefore, and lifts it. */
const dropBelowCaret = async (editable: HTMLElement) => {
  const finger = { bubbles: true, cancelable: true, clientX: 30, clientY: 100 }
  const drop = new MouseEvent('drop', finger)
  act(() => {
    editable.dispatchEvent(new MouseEvent('dragover', finger))
    editable.dispatchEvent(drop)
    editable.dispatchEvent(new Event('dragend', { bubbles: true }))
  })
  await act(vi.runOnlyPendingTimersAsync)
  return drop
}

// https://github.com/cybersemics/em/issues/4225
it('dismisses the selection menu during a native drag of selected text', async () => {
  await importOutline('- Sed et fringilla lacus')
  const editable = getEditable('Sed et fringilla lacus')
  selectWord(editable, 'fringilla')

  // a long press on the selected word starts a native drag
  const dragStart = new Event('dragstart', { bubbles: true, cancelable: true })
  editable.firstChild!.dispatchEvent(dragStart)

  // the native drag goes ahead, with the selection intact for the drag image the browser takes after dragstart
  expect(dragStart.defaultPrevented).toBe(false)
  expect(window.getSelection()!.toString()).toBe('fringilla')

  // the selection menu is shown only for a ranged selection, so the selection is collapsed while dragging
  await act(vi.runOnlyPendingTimersAsync)
  expect(window.getSelection()!.isCollapsed).toBe(true)

  // the native caret is hidden while dragging
  expect(document.body.dataset.nativeTextDrag).toBe('true')
})

// https://github.com/cybersemics/em/issues/4225
it('drags selected text with an opaque drag image of the text', async () => {
  await importOutline('- Sed et fringilla lacus')
  const editable = getEditable('Sed et fringilla lacus')
  selectWord(editable, 'fringilla')

  const setDragImage = vi.fn()
  const dragStart = new MouseEvent('dragstart', { bubbles: true, cancelable: true, clientX: 30, clientY: 10 })
  Object.assign(dragStart, { dataTransfer: { setDragImage } })
  editable.firstChild!.dispatchEvent(dragStart)

  // the image is laid out when the browser paints it after dragstart, with the finger where it was on the selected
  // text, which JSDOM lays out at the origin, offset by the image's border and padding
  const [image, x, y] = setDragImage.mock.calls[0]
  expect(image.textContent).toBe('fringilla')
  expect(image.isConnected).toBe(true)
  expect([x, y]).toEqual([35, 13])

  await act(vi.runOnlyPendingTimersAsync)
  expect(image.isConnected).toBe(false)
})

// https://github.com/cybersemics/em/issues/4225
it('does not let the long press context menu interrupt a native drag of selected text', async () => {
  await importOutline('- Sed et fringilla lacus')
  const editable = getEditable('Sed et fringilla lacus')
  selectWord(editable, 'fringilla')
  editable.firstChild!.dispatchEvent(new Event('dragstart', { bubbles: true, cancelable: true }))

  // em's long press handler, which blurs the editable and closes the keyboard, is not reached
  const onContextMenu = vi.fn()
  editable.addEventListener('contextmenu', onContextMenu)
  const contextMenu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
  Object.assign(contextMenu, { pointerType: 'touch' })
  editable.dispatchEvent(contextMenu)

  expect(contextMenu.defaultPrevented).toBe(true)
  expect(onContextMenu).not.toHaveBeenCalled()
})

// https://github.com/cybersemics/em/issues/5976
it('does not let the long press context menu that arrives before dragstart interrupt a native drag of selected text', async () => {
  await importOutline('- Sed et fringilla lacus')
  const editable = getEditable('Sed et fringilla lacus')
  selectWord(editable, 'fringilla')

  // the long press on the selected word begins, and its context menu arrives before the native drag starts
  fireEvent.touchStart(editable, { touches: [{ clientX: 0, clientY: 0 }] })
  const onContextMenu = vi.fn()
  editable.addEventListener('contextmenu', onContextMenu)
  const contextMenu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
  Object.assign(contextMenu, { pointerType: 'touch' })
  editable.dispatchEvent(contextMenu)

  expect(contextMenu.defaultPrevented).toBe(true)
  expect(onContextMenu).not.toHaveBeenCalled()
  expect(window.getSelection()!.toString()).toBe('fringilla')
})

// https://github.com/cybersemics/em/issues/5976
it('lets the long press context menu reach em after the long press selects the word under the finger', async () => {
  await importOutline('- Sed et fringilla lacus')
  const editable = getEditable('Sed et fringilla lacus')

  // a long press on text that is not selected selects the word under the finger before its context menu arrives
  fireEvent.touchStart(editable, { touches: [{ clientX: 0, clientY: 0 }] })
  selectWord(editable, 'fringilla')

  // em's long press handler, which clears the selection so the press can become a thought drag, is reached
  const onContextMenu = vi.fn()
  editable.addEventListener('contextmenu', onContextMenu)
  const contextMenu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
  Object.assign(contextMenu, { pointerType: 'touch' })
  editable.dispatchEvent(contextMenu)

  expect(onContextMenu).toHaveBeenCalled()
})

// https://github.com/cybersemics/em/issues/4225
it('moves dragged text to a single drop caret above the finger', async () => {
  await importOutline('- Sed et fringilla lacus')
  const editable = getEditable('Sed et fringilla lacus')
  layOutCaretBefore(editable, 'lacus')
  selectWord(editable, 'fringilla')
  await startDrag(editable)

  // the finger is below the line, so the drop caret is drawn on the line above it
  const dragOver = new MouseEvent('dragover', { bubbles: true, cancelable: true, clientX: 30, clientY: 100 })
  act(() => {
    editable.dispatchEvent(dragOver)
  })

  // canceling dragover clears the browser's own drop caret under the finger
  expect(dragOver.defaultPrevented).toBe(true)
  expect(getDropCaret()).toEqual({ x: '30px', y: '50px', height: '20px' })

  const drop = await dropBelowCaret(editable)

  // the dragged text is inserted as is, and a single space is left where it was
  expect(drop.defaultPrevented).toBe(true)
  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Sed et fringillalacus`)
  expect(getDropCaret()).toBeNull()
  expect(document.body.dataset.nativeTextDrag).toBeUndefined()

  // a move within a thought is a single undo step
  act(() => {
    store.dispatch(undo())
  })
  await act(vi.runOnlyPendingTimersAsync)
  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Sed et fringilla lacus`)
})

// https://github.com/cybersemics/em/issues/4225
it('moves dragged text with its formatting into another thought', async () => {
  await importOutline(`- foo <b>bar</b> baz
- one two`)
  const source = getEditable('foo bar baz')
  const target = getEditable('one two')
  layOutCaretBefore(target, 'two')
  selectWord(source, 'bar')
  await startDrag(source)

  await dropBelowCaret(target)

  expect(getChildrenRanked(store.getState(), HOME_TOKEN).map(thought => thought.value)).toEqual([
    'foo baz',
    'one <b>bar</b>two',
  ])
  act(() => {
    store.dispatch(undo())
  })
  await act(vi.runOnlyPendingTimersAsync)
  expect(getChildrenRanked(store.getState(), HOME_TOKEN).map(thought => thought.value)).toEqual([
    'foo <b>bar</b> baz',
    'one two',
  ])
})

// https://github.com/cybersemics/em/issues/5952
it('keeps the formatting that encloses dragged text and leaves a single space where it was', async () => {
  await importOutline('- <b>foo bar baz</b> qux')
  const editable = getEditable('foo bar baz qux')
  layOutCaretAtEnd(editable)
  selectWord(editable, 'bar')
  await startDrag(editable)

  await dropBelowCaret(editable)

  expect(getChildrenRanked(store.getState(), HOME_TOKEN).map(thought => thought.value)).toEqual([
    '<b>foo baz</b> qux<b>bar</b>',
  ])
})

// https://github.com/cybersemics/em/issues/5952
it('keeps a source space when moving a word leaves whitespace-only formatting', async () => {
  await importOutline(`- foo<b> bar</b> baz
- qux`)
  const source = getEditable('foo bar baz')
  const target = getEditable('qux')
  layOutCaretAtEnd(target)
  selectWord(source, 'bar')
  await startDrag(source)

  await dropBelowCaret(target)

  expect(source.textContent).toBe('foo baz')
  expect(target.innerHTML).toBe('qux<b>bar</b>')
})

// https://github.com/cybersemics/em/pull/5967#discussion_r4299621368
it('does not nest formatting when dragged text is dropped into the same formatting', async () => {
  await importOutline('- <b>Foo Bar Baz Qux</b>')
  const editable = getEditable('Foo Bar Baz Qux')
  layOutCaretBefore(editable, 'Qux')
  selectWord(editable, 'Bar')
  await startDrag(editable)

  await dropBelowCaret(editable)

  expect(getChildrenRanked(store.getState(), HOME_TOKEN).map(thought => thought.value)).toEqual([
    '<b>Foo Baz BarQux</b>',
  ])
})

// https://github.com/cybersemics/em/pull/5967#discussion_r4299621368
it('nests only the formatting that the drop point does not already have', async () => {
  await importOutline(`- <b>Foo Baz Qux</b>
- <b><i>Bar</i></b>`)
  const target = getEditable('Foo Baz Qux')
  const source = getEditable('Bar')
  layOutCaretBefore(target, 'Qux')
  selectWord(source, 'Bar')
  await startDrag(source)

  await dropBelowCaret(target)

  expect(getChildrenRanked(store.getState(), HOME_TOKEN).map(thought => thought.value)).toEqual([
    '<b>Foo Baz <i>Bar</i>Qux</b>',
    '',
  ])
})

// https://github.com/cybersemics/em/pull/5967#discussion_r4300374926
it('does not nest a color in the same color when dragged text is dropped into it', async () => {
  await importOutline('- <span style="color: #ff0000;">Foo Bar Baz Qux</span>')
  const editable = getEditable('Foo Bar Baz Qux')
  layOutCaretBefore(editable, 'Qux')
  selectWord(editable, 'Bar')
  await startDrag(editable)

  await dropBelowCaret(editable)

  expect(getChildrenRanked(store.getState(), HOME_TOKEN).map(thought => thought.value)).toEqual([
    '<span style="color: #ff0000;">Foo Baz BarQux</span>',
  ])
})

// https://github.com/cybersemics/em/pull/5967#discussion_r4300374926
it('keeps the color of dragged text dropped into text of another color', async () => {
  await importOutline(`- <span style="color: #ff0000;">Left Right</span>
- <span style="color: #0000ff;">Blue</span>
- <span style="color: #ff0000;">Red</span>`)

  const blue = getEditable('Blue')
  layOutCaretBefore(getEditable('Left Right'), 'Right')
  selectWord(blue, 'Blue')
  await startDrag(blue)
  await dropBelowCaret(getEditable('Left Right'))

  expect(getChildrenRanked(store.getState(), HOME_TOKEN).map(thought => thought.value)).toEqual([
    '<span style="color: #ff0000;">Left </span><span style="color: #0000ff;">Blue</span><span style="color: #ff0000;">Right</span>',
    '',
    '<span style="color: #ff0000;">Red</span>',
  ])

  // the red text is dropped between "Bl" and "ue", inside the blue text, which is inside no red text any more
  const red = getEditable('Red')
  layOutCaretBefore(getEditable('Left BlueRight'), 'ue')
  selectWord(red, 'Red')
  await startDrag(red)
  await dropBelowCaret(getEditable('Left BlueRight'))

  expect(getChildrenRanked(store.getState(), HOME_TOKEN).map(thought => thought.value)).toEqual([
    '<span style="color: #ff0000;">Left </span><span style="color: #0000ff;">Bl</span><span style="color: #ff0000;">Red</span><span style="color: #0000ff;">ue</span><span style="color: #ff0000;">Right</span>',
    '',
    '',
  ])
})

// https://github.com/cybersemics/em/pull/5967#discussion_r4300374926
it('keeps the formatting at the drop point on colored text dropped into text of another color', async () => {
  await importOutline(`- <span style="color: #ff0000;"><b>Left Right</b></span>
- <span style="color: #0000ff;">Blue</span>`)
  const target = getEditable('Left Right')
  const source = getEditable('Blue')
  layOutCaretBefore(target, 'Right')
  selectWord(source, 'Blue')
  await startDrag(source)

  await dropBelowCaret(target)

  expect(getChildrenRanked(store.getState(), HOME_TOKEN).map(thought => thought.value)).toEqual([
    '<span style="color: #ff0000;"><b>Left </b></span><span style="color: #0000ff;"><b>Blue</b></span><span style="color: #ff0000;"><b>Right</b></span>',
    '',
  ])
})

// https://github.com/cybersemics/em/pull/5967#discussion_r4300374926
it('colors uncolored dragged text dropped into colored text', async () => {
  await importOutline(`- <span style="color: #ff0000;">Left Right</span>
- Plain`)
  const target = getEditable('Left Right')
  const source = getEditable('Plain')
  layOutCaretBefore(target, 'Right')
  selectWord(source, 'Plain')
  await startDrag(source)

  await dropBelowCaret(target)

  expect(getChildrenRanked(store.getState(), HOME_TOKEN).map(thought => thought.value)).toEqual([
    '<span style="color: #ff0000;">Left PlainRight</span>',
    '',
  ])
})

// Text has a single color, a text color or a background, never both (#3877, #3930).
// https://github.com/cybersemics/em/pull/5967#discussion_r4314432805
it('keeps only the nearest source color of dragged text', async () => {
  await importOutline(`- <span style="background-color: #ffff00;">Left <span style="color: #0000ff;">Blue</span>Right</span>
- Plain`)
  const source = getEditable('Left BlueRight')
  const target = getEditable('Plain')
  layOutCaretAtEnd(target)
  selectWord(source, 'Blue')
  await startDrag(source)

  await dropBelowCaret(target)

  expect(getChildrenRanked(store.getState(), HOME_TOKEN).map(thought => thought.value)).toEqual([
    '<span style="background-color: #ffff00;">Left Right</span>',
    'Plain<span style="color: #0000ff;">Blue</span>',
  ])
})

// https://github.com/cybersemics/em/pull/5967#discussion_r4314432805
it('keeps only the nearest source color of dragged text dropped into another color', async () => {
  await importOutline(`- <span style="background-color: #ffff00;">Left <span style="color: #0000ff;">Blue</span>Right</span>
- <span style="color: #ff0000;">One Two</span>`)
  const source = getEditable('Left BlueRight')
  const target = getEditable('One Two')
  layOutCaretBefore(target, 'Two')
  selectWord(source, 'Blue')
  await startDrag(source)

  await dropBelowCaret(target)

  expect(getChildrenRanked(store.getState(), HOME_TOKEN).map(thought => thought.value)).toEqual([
    '<span style="background-color: #ffff00;">Left Right</span>',
    '<span style="color: #ff0000;">One </span><span style="color: #0000ff;">Blue</span><span style="color: #ff0000;">Two</span>',
  ])
})

// https://github.com/cybersemics/em/pull/5967#issuecomment-5629711975
it('does not give dragged text a text color and a background at once', async () => {
  await importOutline(`- <span style="background-color: #ffff00;">Left right</span>
- <span style="color: #0000ff;">Blue</span>`)
  const target = getEditable('Left right')
  const source = getEditable('Blue')
  layOutCaretBefore(target, 'right')
  selectWord(source, 'Blue')
  await startDrag(source)

  await dropBelowCaret(target)

  expect(getChildrenRanked(store.getState(), HOME_TOKEN).map(thought => thought.value)).toEqual([
    '<span style="background-color: #ffff00;">Left </span><span style="color: #0000ff;">Blue</span><span style="background-color: #ffff00;">right</span>',
    '',
  ])
})

// https://github.com/cybersemics/em/issues/4225
it('does not drop dragged text into a read-only thought', async () => {
  await importOutline(`- foo bar baz
- protected thought
  - =readonly`)
  const source = getEditable('foo bar baz')
  const target = getEditable('protected thought')
  layOutCaretBefore(target, 'thought')
  selectWord(source, 'bar')
  await startDrag(source)

  // there is no drop caret over the read-only thought
  act(() => {
    target.dispatchEvent(new MouseEvent('dragover', { bubbles: true, cancelable: true, clientX: 30, clientY: 100 }))
  })
  expect(getDropCaret()).toBeNull()

  await dropBelowCaret(target)

  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - foo bar baz
  - protected thought
    - =readonly`)
  expect(target.textContent).toBe('protected thought')
  expect(store.getState().error).toBeNull()

  // the dragged text is reselected where it was
  expect(window.getSelection()!.toString()).toBe('bar')
})

// https://github.com/cybersemics/em/issues/4225
it('does not drag text out of a read-only thought', async () => {
  await importOutline(`- protected thought
  - =readonly`)
  const editable = getEditable('protected thought')
  selectWord(editable, 'thought')

  const dragStart = await startDrag(editable)

  expect(dragStart.defaultPrevented).toBe(true)
  expect(document.body.dataset.nativeTextDrag).toBeUndefined()
})

// https://github.com/cybersemics/em/issues/4225
it('reselects dragged text when the drag ends without a drop', async () => {
  await importOutline('- Sed et fringilla lacus')
  const editable = getEditable('Sed et fringilla lacus')
  selectWord(editable, 'fringilla')
  await startDrag(editable)

  editable.dispatchEvent(new Event('dragend', { bubbles: true }))

  expect(window.getSelection()!.toString()).toBe('fringilla')
  expect(document.body.dataset.nativeTextDrag).toBeUndefined()
})

it('moves text that was typed while the context view is open and is not saved yet', async () => {
  await importOutline('- Sed et lacus')
  await act(async () => {
    store.dispatch([setCursor(['Sed et lacus']), toggleContextView()])
  })
  await act(vi.runOnlyPendingTimersAsync)

  const editable = getEditable('Sed et lacus')
  editable.innerHTML = 'Sed et fringilla lacus'
  fireEvent.input(editable, { bubbles: true })

  selectWord(editable, 'fringilla ')
  layOutCaretBefore(editable, 'Sed')
  await startDrag(editable)
  await dropBelowCaret(editable)
  await act(async () => fireEvent.focusOut(editable))

  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - fringilla Sed et lacus`)
})
