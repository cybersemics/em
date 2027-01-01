import { fireEvent, getByLabelText, queryByLabelText, screen } from '@testing-library/dom'
import { act } from 'react'
import { formatLetterCaseActionCreator as formatLetterCase } from '../../actions/formatLetterCase'
import { importTextActionCreator as importText } from '../../actions/importText'
import { redoActionCreator as redo } from '../../actions/redo'
import { toggleContextViewActionCreator as toggleContextView } from '../../actions/toggleContextView'
import { toggleNoteActionCreator as toggleNote } from '../../actions/toggleNote'
import { undoActionCreator as undo } from '../../actions/undo'
import { executeCommandWithMulticursor } from '../../commands'
import noteCommand from '../../commands/note'
import { HOME_TOKEN } from '../../constants'
import contextToThoughtId from '../../selectors/contextToThoughtId'
import exportContext from '../../selectors/exportContext'
import { getChildrenSorted } from '../../selectors/getChildren'
import store from '../../stores/app'
import editableSyncStore from '../../stores/editableSyncStore'
import { addMulticursorAtFirstMatchActionCreator as addMulticursor } from '../../test-helpers/addMulticursorAtFirstMatch'
import createTestApp, { cleanupTestApp } from '../../test-helpers/createTestApp'
import dispatch from '../../test-helpers/dispatch'
import expectPathToEqual from '../../test-helpers/expectPathToEqual'
import findThoughtByText from '../../test-helpers/queries/findThoughtByText'
import getClosestByLabel from '../../test-helpers/queries/getClosestByLabel'
import queryThoughtByText from '../../test-helpers/queries/queryThoughtByText'
import selectRange from '../../test-helpers/selectRange'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'

/**
 * Returns the editable that holds the caret, or null if the caret is not in an editable. The app places the caret by
 * setting the browser selection, which JSDOM does not turn into focus, so the caret is read from the selection rather
 * than from document.activeElement.
 */
const getCaretEditable = (): HTMLElement | null => {
  const node = window.getSelection()?.focusNode
  const element = node?.nodeType === Node.TEXT_NODE ? node.parentElement : (node as HTMLElement | null | undefined)
  return element?.closest<HTMLElement>('[contenteditable="true"]') ?? null
}

beforeEach(createTestApp)
afterEach(cleanupTestApp)

describe('=note', () => {
  // https://github.com/cybersemics/em/issues/5084
  // A note saves whitespace as a thought does: trimmed as it is typed, and shown trimmed once the note blurs.
  test.each([
    ['plain whitespace', '  hello  world  ', 'hello  world'],
    ['formatted whitespace', '<b>  hello <i>world  </i></b>', '<b>hello <i>world</i></b>'],
    ['only whitespace', '   ', ''],
  ])('saves %s trimmed and shows it trimmed after the note blurs', async (_description, input, expected) => {
    await dispatch([importText({ text: '- a\n  - =note\n    - seed' }), setCursor(['a']), toggleNote()])
    await act(vi.runOnlyPendingTimersAsync)
    const noteEditor = screen.getByLabelText('note-editable')

    await act(async () => {
      fireEvent.input(noteEditor, { target: { innerHTML: input } })
      await vi.runOnlyPendingTimersAsync()
    })
    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/html')).toContain(`<li>${expected}</li>`)

    await act(async () => {
      fireEvent.focusOut(noteEditor)
      await vi.runOnlyPendingTimersAsync()
    })
    expect(noteEditor.innerHTML).toBe(expected)
  })

  // A note strips line breaks as a thought does. Neither import nor typing puts one into a note.
  test('preserves internal whitespace and strips line breaks when a note blurs', async () => {
    await dispatch([importText({ text: '- a\n  - =note\n    - seed' }), setCursor(['a']), toggleNote()])
    await act(vi.runOnlyPendingTimersAsync)
    const noteEditor = screen.getByLabelText('note-editable')
    await act(async () => {
      fireEvent.input(noteEditor, { target: { innerHTML: '<b>one&nbsp; two</b><br>three' } })
      fireEvent.focusOut(noteEditor)
      await vi.runOnlyPendingTimersAsync()
    })
    expect(noteEditor.innerHTML).toBe('<b>one&nbsp; two</b>three')
  })

  test('undoes and redoes a note edit typed with surrounding whitespace as one step', async () => {
    await dispatch([importText({ text: '- a\n  - =note\n    - seed' }), setCursor(['a']), toggleNote()])
    await act(vi.runOnlyPendingTimersAsync)
    const noteEditor = screen.getByLabelText('note-editable')
    await act(async () => {
      fireEvent.input(noteEditor, { target: { innerHTML: '  hello  ' } })
      fireEvent.focusOut(noteEditor)
      await vi.runOnlyPendingTimersAsync()
    })
    expect(noteEditor.innerHTML).toBe('hello')
    await act(async () => {
      fireEvent.keyDown(document, { key: 'z', metaKey: true })
      await vi.runOnlyPendingTimersAsync()
    })
    expect(screen.getByLabelText('note-editable').innerHTML).toBe('seed')
    await act(async () => {
      fireEvent.keyDown(document, { key: 'z', metaKey: true, shiftKey: true })
      await vi.runOnlyPendingTimersAsync()
    })
    expect(screen.getByLabelText('note-editable').innerHTML).toBe('hello')
  })

  test('does not add a content undo step when blur leaves the value unchanged', async () => {
    await dispatch([importText({ text: '- a\n  - =note\n    - seed' }), setCursor(['a']), toggleNote()])
    await act(vi.runOnlyPendingTimersAsync)
    const noteEditor = screen.getByLabelText('note-editable')
    await act(async () => {
      fireEvent.input(noteEditor, { target: { innerHTML: 'hello' } })
      fireEvent.focusOut(noteEditor)
      await vi.runOnlyPendingTimersAsync()
    })
    expect(noteEditor.innerHTML).toBe('hello')
    await act(async () => {
      fireEvent.keyDown(document, { key: 'z', metaKey: true })
      await vi.runOnlyPendingTimersAsync()
    })
    expect(screen.getByLabelText('note-editable').innerHTML).toBe('seed')
  })

  test('does not recreate an empty note deleted immediately before blur', async () => {
    await dispatch([importText({ text: '- a\n  - =note\n    - ' }), setCursor(['a']), toggleNote()])
    await act(vi.runOnlyPendingTimersAsync)
    const noteEditor = screen.getByLabelText('note-editable')
    await act(async () => {
      fireEvent.keyDown(noteEditor, { key: 'Backspace' })
      fireEvent.focusOut(noteEditor)
      await vi.runOnlyPendingTimersAsync()
    })
    expect(screen.queryByLabelText('note-editable')).toBeNull()
    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a`)
  })

  // https://github.com/cybersemics/em/issues/6397
  test('names deleting an empty note in the undo alert', async () => {
    await dispatch([importText({ text: '- a\n  - =note\n    - seed' }), setCursor(['a']), toggleNote()])
    await act(vi.runOnlyPendingTimersAsync)
    const noteEditor = screen.getByLabelText('note-editable')

    // empty the note, then delete it with Backspace
    await act(async () => {
      fireEvent.input(noteEditor, { target: { innerHTML: '' } })
      await vi.runOnlyPendingTimersAsync()
    })
    await act(async () => {
      fireEvent.keyDown(noteEditor, { key: 'Backspace' })
      await vi.runOnlyPendingTimersAsync()
    })
    expect(screen.queryByLabelText('note-editable')).toBeNull()

    await act(async () => {
      fireEvent.keyDown(document, { key: 'z', metaKey: true })
    })
    expect(screen.getByTestId('alert-content').textContent).toBe('Undo: Delete Note')
    expect(screen.getByTestId('alert-content')).toBeInTheDocument()
    await act(vi.runOnlyPendingTimersAsync)
  })

  test('basic', async () => {
    await dispatch([
      importText({
        text: `
      - a
        - =note
          - foo`,
      }),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    // Verify note is rendered
    const noteElement = screen.queryByLabelText('note')
    expect(noteElement)

    // Verify note content
    const element = screen.getByText('foo')
    expect(element)
  })

  test('render note when subthought is edited from non-attribute', async () => {
    await dispatch([
      importText({
        text: `
      - a
        - note
          - foo`,
      }),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    // verify the note is not rendered initially
    const noteElementBefore = screen.queryByLabelText('note')
    expect(noteElementBefore).toBeNull()

    const thoughtElement = screen.getAllByText('note')[0]

    await act(async () => {
      fireEvent.focus(thoughtElement)
      fireEvent.input(thoughtElement, { target: { innerHTML: '=note' } })
    })

    await act(vi.runOnlyPendingTimersAsync)

    // hide the meta attribute, so if the note value can be selected on the screen it must be rendered
    await dispatch([setCursor(['a'])])

    await act(vi.runOnlyPendingTimersAsync)

    // verify the note is rendered
    const noteElement = screen.queryByLabelText('note')
    expect(noteElement)

    // verify the note value is rendered
    const element = screen.getByText('foo')
    expect(element)
  })

  // https://github.com/cybersemics/em/issues/4479
  test('undoes and redoes contiguous typing in a note as one edit', async () => {
    await dispatch([
      importText({
        text: `
        - a
          - =note
            - `,
      }),
      setCursor(['a']),
      toggleNote(),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    const noteEditor = screen.getByLabelText('note-editable')

    await act(async () => {
      fireEvent.input(noteEditor, { target: { innerHTML: 'a' } })
      fireEvent.input(noteEditor, { target: { innerHTML: 'ab' } })
      fireEvent.input(noteEditor, { target: { innerHTML: 'abc' } })
    })

    // Undo through its keyboard shortcut, which saves the typing that is still waiting on the edit throttle first.
    await act(async () => {
      fireEvent.keyDown(document, { key: 'z', metaKey: true })
      await vi.runOnlyPendingTimersAsync()
    })

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toEqual(`- ${HOME_TOKEN}
  - a
    - =note
      - `)

    await act(async () => {
      fireEvent.keyDown(document, { key: 'z', metaKey: true, shiftKey: true })
      await vi.runOnlyPendingTimersAsync()
    })

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toEqual(`- ${HOME_TOKEN}
  - a
    - =note
      - abc`)

    await act(vi.runAllTimersAsync)
  })

  // https://github.com/cybersemics/em/issues/4954
  test('move thought down with the caret in a note', async () => {
    await dispatch([
      importText({
        text: `
        - a
          - =note
            - test
        - b`,
      }),
      setCursor(['a']),
      toggleNote(),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    await act(async () => {
      fireEvent.keyDown(screen.getByLabelText('note-editable'), {
        key: 'ArrowDown',
        metaKey: true,
        shiftKey: true,
      })
    })

    await act(vi.runAllTimersAsync)

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toEqual(`- ${HOME_TOKEN}
  - b
  - a
    - =note
      - test`)
  })

  // https://github.com/cybersemics/em/issues/4954
  test('cursor next with the caret in a note', async () => {
    await dispatch([
      importText({
        text: `
        - a
          - =note
            - test
          - x
        - b`,
      }),
      setCursor(['a']),
      toggleNote(),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    await act(async () => {
      fireEvent.keyDown(screen.getByLabelText('note-editable'), {
        key: 'ArrowDown',
        metaKey: true,
      })
    })

    await act(vi.runAllTimersAsync)

    expectPathToEqual(store.getState(), store.getState().cursor, ['b'])
  })

  // https://github.com/cybersemics/em/issues/3679
  test('names adding and editing a note in the undo and redo alerts', async () => {
    await dispatch([importText({ text: '- a' }), setCursor(['a'])])
    await act(vi.runOnlyPendingTimersAsync)

    await act(async () => {
      fireEvent.keyDown(document, { key: 'n', metaKey: true, altKey: true })
      await vi.runOnlyPendingTimersAsync()
    })

    await act(async () => {
      fireEvent.input(screen.getByLabelText('note-editable'), { target: { innerHTML: 'Redoo' } })
      await vi.runOnlyPendingTimersAsync()
    })
    expect(screen.getByLabelText('note-editable').textContent).toBe('Redoo')

    await act(async () => {
      fireEvent.keyDown(document, { key: 'z', metaKey: true })
    })
    expect(screen.getByTestId('alert-content').textContent).toBe('Undo: Edit Note')
    expect(screen.getByTestId('alert-content')).toBeInTheDocument()
    expect(screen.getByLabelText('note-editable').textContent).toBe('')
    await act(vi.runOnlyPendingTimersAsync)

    await act(async () => {
      fireEvent.keyDown(document, { key: 'z', metaKey: true })
    })
    expect(screen.getByTestId('alert-content').textContent).toBe('Undo: Add Note')
    expect(screen.getByTestId('alert-content')).toBeInTheDocument()
    // The note is a thought of its own, which leaves with the exit transition of any removed thought.
    await act(vi.runOnlyPendingTimersAsync)
    expect(screen.queryByLabelText('note-editable')).toBeNull()
    expect(screen.getByText('a', { selector: '[contenteditable="true"]' })).toBeVisible()

    await act(async () => {
      fireEvent.keyDown(document, { key: 'z', metaKey: true, shiftKey: true })
    })
    expect(screen.getByTestId('alert-content').textContent).toBe('Redo: Add Note')
    expect(screen.getByTestId('alert-content')).toBeInTheDocument()
    expect(screen.getByLabelText('note-editable').textContent).toBe('')
    await act(vi.runOnlyPendingTimersAsync)

    await act(async () => {
      fireEvent.keyDown(document, { key: 'z', metaKey: true, shiftKey: true })
    })
    expect(screen.getByTestId('alert-content').textContent).toBe('Redo: Edit Note')
    expect(screen.getByTestId('alert-content')).toBeInTheDocument()
    expect(screen.getByLabelText('note-editable').textContent).toBe('Redoo')
  })

  // https://github.com/cybersemics/em/issues/6345
  test.each([
    [
      'the previous thought has no note',
      `
      - aaa
      - bbb
        - =note
          - ccc`,
      `- ${HOME_TOKEN}
  - aaa
  - bbb
    - =note
      - ccc`,
    ],
    [
      'the previous thought has a note',
      `
      - aaa
        - =note
          - xxx
      - bbb
        - =note
          - ccc`,
      `- ${HOME_TOKEN}
  - aaa
    - =note
      - xxx
  - bbb
    - =note
      - ccc`,
    ],
  ])('Backspace at the start of a non-empty note does nothing when %s', async (_description, text, expected) => {
    await dispatch([importText({ text }), setCursor(['bbb']), toggleNote()])
    await act(vi.runOnlyPendingTimersAsync)
    const noteEditor = screen.getByText('ccc')
    selectRange(noteEditor, 0, 0)

    await act(async () => {
      fireEvent.keyDown(noteEditor, { key: 'Backspace' })
      await vi.runOnlyPendingTimersAsync()
    })

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(expected)
  })

  // https://github.com/cybersemics/em/issues/5491
  test('shows the note beneath its collapsed thought', async () => {
    await dispatch([importText({ text: '- a\n  - =note\n    - n\n  - a1\n- b' }), setCursor(['b'])])
    await act(vi.runOnlyPendingTimersAsync)

    const thought = await findThoughtByText('a')
    const note = screen.getByLabelText('note-editable')

    expect(note.textContent).toBe('n')
    expect(thought!.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // a is collapsed, so only its note is shown beneath it
    expect(await queryThoughtByText('a1')).toBeNull()
  })

  // https://github.com/cybersemics/em/issues/5491
  test('shows the note beneath its expanded thought before its children', async () => {
    await dispatch([importText({ text: '- a\n  - =note\n    - n\n  - a1\n- b' }), setCursor(['a'])])
    await act(vi.runOnlyPendingTimersAsync)

    const thought = await findThoughtByText('a')
    const note = screen.getByLabelText('note-editable')
    const child = await findThoughtByText('a1')

    expect(note.textContent).toBe('n')
    expect(thought!.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(note.compareDocumentPosition(child!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  // https://github.com/cybersemics/em/issues/5491
  test('autofocus treats the caret in a note the same as the cursor on its thought', async () => {
    await dispatch([
      importText({
        text: `
        - x
          - a
            - =note
              - n
            - a1
          - b
        - y`,
      }),
      setCursor(['x', 'a']),
    ])
    await act(vi.runOnlyPendingTimersAsync)

    /** Returns the autofocus opacity of each thought, read from the wrapper that Subthought renders around the element that Thought labels 'child'. */
    const opacities = async () =>
      Object.fromEntries(
        await Promise.all(
          ['x', 'a', 'a1', 'b', 'y'].map(async value => [
            value,
            getComputedStyle(getClosestByLabel(await findThoughtByText(value), 'child')!.parentElement!).opacity,
          ]),
        ),
      )

    expect(await opacities()).toEqual({ x: '0.5', a: '1', a1: '1', b: '0.5', y: '0' })

    await dispatch(toggleNote())
    await act(vi.runOnlyPendingTimersAsync)
    expect(getCaretEditable()).toBe(screen.getByLabelText('note-editable'))

    expect(await opacities()).toEqual({ x: '0.5', a: '1', a1: '1', b: '0.5', y: '0' })
  })

  // https://github.com/cybersemics/em/issues/5491
  test('a context in the context view shows the note of its thought', async () => {
    await dispatch([
      importText({
        text: `
        - a
          - =note
            - note of a
          - m
        - b
          - m`,
      }),
      setCursor(['b', 'm']),
      toggleContextView(),
    ])
    await act(vi.runOnlyPendingTimersAsync)

    // Each context is rendered with breadcrumbs, which distinguishes it from a and b in the normal view. The note of a
    // is rendered beneath the context a, and b, which has no note, follows it.
    const contexts = screen
      .getAllByLabelText('tree-node')
      .filter(node => queryByLabelText(node, 'context-breadcrumbs'))
      .map(node => getByLabelText(node, /^editable-/))
    expect(contexts.map(editable => editable.textContent)).toEqual(['a', 'b'])

    // a is also rendered with its note in the normal view, above the context view.
    const notes = screen.getAllByLabelText('note-editable')
    /** True if node comes after other in the document. */
    const isAfter = (node: Node, other: Node) =>
      !!(other.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)
    const notesOfContextA = notes.filter(note => isAfter(note, contexts[0]) && isAfter(contexts[1], note))
    const notesOfContextB = notes.filter(note => isAfter(note, contexts[1]))
    expect(notesOfContextA.map(note => note.textContent)).toEqual(['note of a'])
    expect(notesOfContextB).toEqual([])
  })

  // https://github.com/cybersemics/em/issues/5491
  test('the Note command puts the caret in a new empty note', async () => {
    await dispatch([importText({ text: '- a' }), setCursor(['a'])])
    await act(vi.runOnlyPendingTimersAsync)

    await act(async () => {
      executeCommandWithMulticursor(noteCommand, { store })
    })
    await act(vi.runOnlyPendingTimersAsync)

    const note = screen.getByLabelText('note-editable')
    expect(note.textContent).toBe('')
    expect(getCaretEditable()).toBe(note)
  })

  // https://github.com/cybersemics/em/issues/5491
  test.each([
    [
      'literal',
      `
      - a
        - =note
          - n`,
      `- ${HOME_TOKEN}
  - a
    - =note
      - n`,
    ],
    [
      'path',
      `
      - a
        - =note
          - =path
            - b
        - b
          - n`,
      `- ${HOME_TOKEN}
  - a
    - =note
      - =path
        - b
    - b
      - n`,
    ],
  ])('the Note command in a %s note returns the caret to the thought', async (_description, text, expected) => {
    await dispatch([importText({ text }), setCursor(['a']), toggleNote()])
    await act(vi.runOnlyPendingTimersAsync)
    expect(getCaretEditable()).toBe(screen.getByLabelText('note-editable'))

    await act(async () => {
      executeCommandWithMulticursor(noteCommand, { store })
    })
    await act(vi.runOnlyPendingTimersAsync)

    expect(getCaretEditable()).toBe(await findThoughtByText('a'))
    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(expected)
  })

  // https://github.com/cybersemics/em/issues/5491
  test.each(['Escape', 'ArrowUp'])('%s in a note returns the caret to the thought and keeps the note', async key => {
    await dispatch([importText({ text: '- a\n  - =note\n    - n\n- b' }), setCursor(['a']), toggleNote()])
    await act(vi.runOnlyPendingTimersAsync)
    expect(getCaretEditable()).toBe(screen.getByLabelText('note-editable'))

    await act(async () => {
      fireEvent.keyDown(screen.getByLabelText('note-editable'), { key })
    })
    await act(vi.runOnlyPendingTimersAsync)

    expect(getCaretEditable()).toBe(await findThoughtByText('a'))
    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a
    - =note
      - n
  - b`)
  })

  // https://github.com/cybersemics/em/issues/5491
  test('keeps the caret in the note after applying letter case to the note', async () => {
    await dispatch([importText({ text: '- Hello World\n  - =note\n    - Hello Note' }), setCursor(['Hello World'])])
    await dispatch(toggleNote())
    await act(vi.runOnlyPendingTimersAsync)

    await dispatch(formatLetterCase('UpperCase'))
    await act(vi.runOnlyPendingTimersAsync)

    const note = screen.getByLabelText('note-editable')
    expect(note.textContent).toBe('HELLO NOTE')
    expect(getCaretEditable()).toBe(note)
  })

  // https://github.com/cybersemics/em/issues/5491
  test('copying with only a caret in a note copies the thought it belongs to, as Copy Cursor does', async () => {
    await dispatch([importText({ text: '- a\n  - =note\n    - n\n  - b' }), setCursor(['a'])])
    await dispatch(toggleNote())
    await act(vi.runOnlyPendingTimersAsync)

    const note = screen.getByLabelText('note-editable')
    expect(getCaretEditable()).toBe(note)

    // The browser's own copy event fires after Copy Cursor, since Copy Cursor permits the default, so what it writes is
    // what ends up on the clipboard.
    const clipboard: Record<string, string> = {}
    fireEvent.copy(note, {
      clipboardData: {
        setData: (type: string, value: string) => (clipboard[type] = value),
        getData: (type: string) => clipboard[type] ?? '',
      },
    })

    expect(clipboard['text/plain']).toBe(`- a
  - =note
    - n
  - b`)
  })

  // https://github.com/cybersemics/em/issues/5491
  test('pasting several lines into a note keeps them in the note, joined on one line', async () => {
    await dispatch([importText({ text: '- a' }), setCursor(['a'])])
    await dispatch(toggleNote())
    await act(vi.runOnlyPendingTimersAsync)

    const note = screen.getByLabelText('note-editable')
    const clipboard: Record<string, string> = { 'text/plain': 'first line\nsecond line' }
    fireEvent.paste(note, { clipboardData: { getData: (type: string) => clipboard[type] ?? '' } })
    await act(vi.runOnlyPendingTimersAsync)

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a
    - =note
      - first line second line`)
  })

  describe('multicursor', () => {
    // https://github.com/cybersemics/em/issues/5491
    test('the Note command puts the caret in the note of the last selected thought in document order', async () => {
      await dispatch([
        importText({ text: '- a\n- b\n- c' }),
        // select c before a to ensure the caret follows document order rather than selection order
        setCursor(['c']),
        addMulticursor(['c']),
        addMulticursor(['a']),
      ])
      await act(vi.runOnlyPendingTimersAsync)

      await act(async () => {
        executeCommandWithMulticursor(noteCommand, { store })
      })
      await act(vi.runOnlyPendingTimersAsync)

      // a and c each have a note, so the note that follows c is c's note
      const notes = screen.getAllByLabelText('note-editable')
      expect(notes).toHaveLength(2)
      const caretEditable = getCaretEditable()
      expect(notes).toContain(caretEditable)
      expect((await findThoughtByText('c'))!.compareDocumentPosition(caretEditable!)).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      )
    })

    // https://github.com/cybersemics/em/issues/5491
    test('the Note command on a single selected thought puts the caret in its new note', async () => {
      await dispatch([importText({ text: '- a\n- b' }), setCursor(['a']), addMulticursor(['a'])])
      await act(vi.runOnlyPendingTimersAsync)

      await act(async () => {
        executeCommandWithMulticursor(noteCommand, { store })
      })
      await act(vi.runOnlyPendingTimersAsync)

      const note = screen.getByLabelText('note-editable')
      expect(getCaretEditable()).toBe(note)
      expect((await findThoughtByText('a'))!.compareDocumentPosition(note)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
      expect(note.compareDocumentPosition((await findThoughtByText('b'))!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    })
  })
})

describe('=note/=path', () => {
  // https://github.com/cybersemics/em/issues/5084
  // A path note trims whitespace within formatting when it blurs, which a temporary blur must leave alone.
  test.each(['suppressBlurSync', 'suppressChange'] as const)(
    'leaves temporary blur untouched while %s is active',
    async flag => {
      await dispatch([
        importText({ text: '- a\n  - =note\n    - =path\n      - b\n  - b\n    - seed' }),
        setCursor(['a']),
        toggleNote(),
      ])
      await act(vi.runOnlyPendingTimersAsync)
      const noteEditor = screen.getByLabelText('note-editable')
      await act(async () => {
        fireEvent.input(noteEditor, { target: { innerHTML: '<b>  hello  </b>' } })
        editableSyncStore.update({ [flag]: true })
        fireEvent.focusOut(noteEditor)
        await vi.runOnlyPendingTimersAsync()
      })
      expect(noteEditor.innerHTML).toBe('<b>  hello  </b>')

      await act(async () => {
        editableSyncStore.update({ [flag]: false })
        fireEvent.focusOut(noteEditor)
        await vi.runOnlyPendingTimersAsync()
      })
      expect(noteEditor.innerHTML).toBe('<b>hello</b>')
      expect(exportContext(store.getState(), ['a'], 'text/plain')).toContain('**hello**')
    },
  )

  // https://github.com/cybersemics/em/issues/5491
  test('a click inside a path note that has the caret records where it put the caret', async () => {
    await dispatch([
      importText({ text: '- a\n  - =note\n    - =path\n      - b\n  - b\n    - seed' }),
      setCursor(['a']),
      toggleNote(),
    ])
    await act(vi.runOnlyPendingTimersAsync)
    const noteEditor = screen.getByLabelText('note-editable')

    await act(async () => {
      selectRange(noteEditor, 2, 2)
      fireEvent.click(noteEditor)
      await vi.runOnlyPendingTimersAsync()
    })

    expect(store.getState().cursorOffset).toBe(2)
  })

  // https://github.com/cybersemics/em/issues/5491
  test.each([
    ['an existing target', '- Names\n    - Bind Thought\n    - Canonize', 'Bind Thought, Canonize'],
    ['an existing formatted target', '- *Names*\n    - Bind Thought\n    - Canonize', 'Bind Thought, Canonize'],
    ['an existing empty target', '- Names', ''],
  ])('the Note command puts the caret in a path note to %s', async (_description, target, expected) => {
    await dispatch([
      importText({ text: `- Reify\n  - =note\n    - =path\n      - names\n  ${target}` }),
      setCursor(['Reify']),
    ])
    await act(vi.runOnlyPendingTimersAsync)

    await act(async () => {
      executeCommandWithMulticursor(noteCommand, { store })
    })
    await act(vi.runOnlyPendingTimersAsync)

    const note = screen.getByLabelText('note-editable')
    expect(note.textContent).toBe(expected)
    expect(getCaretEditable()).toBe(note)
  })

  // https://github.com/cybersemics/em/issues/5084
  test('trims each referenced value on blur without losing its descendants', async () => {
    await dispatch([
      importText({
        text: '- a\n  - =note\n    - =path\n      - b\n  - b\n    - c\n      - child of c\n    - d\n      - child of d',
      }),
      setCursor(['a']),
      toggleNote(),
    ])
    await act(vi.runOnlyPendingTimersAsync)
    const noteEditor = screen.getByLabelText('note-editable')
    await act(async () => {
      fireEvent.input(noteEditor, { target: { innerHTML: '<b> c </b>,  d  ' } })
    })
    expect(noteEditor.innerHTML).toBe('<b> c </b>,  d  ')
    await act(async () => {
      fireEvent.focusOut(noteEditor)
      await vi.runOnlyPendingTimersAsync()
    })
    expect(noteEditor.innerHTML).toBe('<b>c</b>, d')
    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a
    - =note
      - =path
        - b
    - b
      - **c**
        - child of c
      - d
        - child of d`)
  })

  test('preserves both referenced subtrees when trimming creates duplicate values', async () => {
    await dispatch([
      importText({
        text: `
        - a
          - =note
            - =path
              - b
          - b
            - **c**
              - first subtree
            - **c**
              - second subtree`,
      }),
      setCursor(['a']),
      toggleNote(),
    ])
    await act(vi.runOnlyPendingTimersAsync)
    const noteEditor = screen.getByLabelText('note-editable')
    // Input and blur are separate events in the browser, each rendered on its own. In one act, the trim returns the
    // note to the value it started with, so nothing renders and the typed spaces stay in the DOM.
    await act(async () => {
      fireEvent.input(noteEditor, { target: { innerHTML: '<b> c </b>, <b>c</b>' } })
    })
    await act(async () => {
      fireEvent.focusOut(noteEditor)
      await vi.runOnlyPendingTimersAsync()
    })
    expect(noteEditor.innerHTML).toBe('<b>c</b>, <b>c</b>')
    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a
    - =note
      - =path
        - b
    - b
      - **c**
        - first subtree
      - **c**
        - second subtree`)
  })

  // https://github.com/cybersemics/em/issues/4845
  test('renders all path target children as comma-delimited note text', async () => {
    await dispatch([
      importText({
        text: `
        - a
          - =note
            - =path
              - b
          - b
            - =sort
              - Alphabetical
            - c
            - d
            - e`,
      }),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    expect(screen.getByLabelText('note-editable').innerHTML).toBe('c, d, e')
  })

  test('edits the corresponding target children while alphabetical sorting changes', async () => {
    await dispatch([
      importText({
        text: `
        - a
          - =note
            - =path
              - b
          - b
            - =sort
              - Alphabetical
            - c
              - child of c
            - d
              - child of d
            - e`,
      }),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    const noteEditor = screen.getByLabelText('note-editable')
    await act(async () => {
      fireEvent.focus(noteEditor)
      fireEvent.input(noteEditor, { target: { innerHTML: 'z, d, e' } })
      fireEvent.input(noteEditor, { target: { innerHTML: 'zz, d, e' } })
    })
    await act(vi.runOnlyPendingTimersAsync)

    expect(noteEditor.innerHTML).toBe('zz, d, e')

    const state = store.getState()
    const targetId = contextToThoughtId(state, ['a', 'b'])!
    const children = getChildrenSorted(state, targetId)
    const zz = children.find(child => child.value === 'zz')!
    const d = children.find(child => child.value === 'd')!

    expect(children.map(child => child.value)).toEqual(['d', 'e', 'zz'])
    expect(getChildrenSorted(state, zz.id).map(child => child.value)).toEqual(['child of c'])
    expect(getChildrenSorted(state, d.id).map(child => child.value)).toEqual(['child of d'])

    await act(vi.runAllTimersAsync)
  })

  test('preserves child identity when duplicate values are edited', async () => {
    await dispatch([
      importText({
        text: `
        - a
          - =note
            - =path
              - b
          - b
            - c
              - child of first c
            - c
              - child of second c
            - d`,
      }),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    const noteEditor = screen.getByLabelText('note-editable')
    await act(async () => {
      fireEvent.focus(noteEditor)
      fireEvent.input(noteEditor, { target: { innerHTML: 'x, c, d' } })
    })
    await act(vi.runOnlyPendingTimersAsync)

    const state = store.getState()
    const targetId = contextToThoughtId(state, ['a', 'b'])!
    const children = getChildrenSorted(state, targetId)
    const x = children.find(child => child.value === 'x')!
    const c = children.find(child => child.value === 'c')!

    expect(getChildrenSorted(state, x.id).map(child => child.value)).toEqual(['child of first c'])
    expect(getChildrenSorted(state, c.id).map(child => child.value)).toEqual(['child of second c'])

    await act(vi.runAllTimersAsync)
  })

  test('safely adds and removes target children when commas change', async () => {
    await dispatch([
      importText({
        text: `
        - a
          - =note
            - =path
              - b
          - b
            - c
            - d
            - e`,
      }),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    const noteEditor = screen.getByLabelText('note-editable')
    await act(async () => {
      fireEvent.focus(noteEditor)
      fireEvent.input(noteEditor, { target: { innerHTML: 'c, d, e, f' } })
    })
    await act(vi.runOnlyPendingTimersAsync)

    let state = store.getState()
    const targetId = contextToThoughtId(state, ['a', 'b'])!
    expect(getChildrenSorted(state, targetId).map(child => child.value)).toEqual(['c', 'd', 'e', 'f'])

    await act(async () => {
      fireEvent.input(noteEditor, { target: { innerHTML: 'c, de' } })
    })
    await act(vi.runOnlyPendingTimersAsync)

    state = store.getState()
    expect(noteEditor.innerHTML).toBe('c, de')
    expect(getChildrenSorted(state, targetId).map(child => child.value)).toEqual(['c', 'de'])

    await act(vi.runAllTimersAsync)
  })

  test('undoes and redoes a multi-child path note edit atomically', async () => {
    await dispatch([
      importText({
        text: `
        - a
          - =note
            - =path
              - b
          - b
            - c
            - d
            - e`,
      }),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    const noteEditor = screen.getByLabelText('note-editable')
    await act(async () => {
      fireEvent.focus(noteEditor)
      fireEvent.input(noteEditor, { target: { innerHTML: 'cc, dd, ee' } })
    })
    await act(vi.runOnlyPendingTimersAsync)

    const targetId = contextToThoughtId(store.getState(), ['a', 'b'])!
    expect(getChildrenSorted(store.getState(), targetId).map(child => child.value)).toEqual(['cc', 'dd', 'ee'])

    await act(async () => {
      store.dispatch(undo())
      await vi.runOnlyPendingTimersAsync()
    })
    expect(getChildrenSorted(store.getState(), targetId).map(child => child.value)).toEqual(['c', 'd', 'e'])

    await act(async () => {
      store.dispatch(redo())
      await vi.runOnlyPendingTimersAsync()
    })
    expect(getChildrenSorted(store.getState(), targetId).map(child => child.value)).toEqual(['cc', 'dd', 'ee'])

    await act(vi.runAllTimersAsync)
  })

  test('renders a path-based note with correct content', async () => {
    await dispatch([
      importText({
        text: `
        - x
          - =note
            - =path
              - a
          - a
            - Test`,
      }),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    // Verify note is rendered
    const noteElement = screen.queryByLabelText('note')
    expect(noteElement)

    // The content should appear twice: once in the original thought and once in the note
    const contentInstances = screen.getAllByText('Test')

    // We expect two instances: one from the original thought and one from the note
    expect(contentInstances).toHaveLength(2)
  })

  test('updates target thought when path-based note is edited', async () => {
    await dispatch([
      importText({
        text: `
        - x
          - =note
            - =path
              - a
          - a
            - Test`,
      }),
      // Focus the note for editing
      setCursor(['x']),
      toggleNote(),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    // Find the note elements - we expect two instances of the text
    const noteElements = screen.getAllByText('Test')

    // Target the first note element, even though both share the same text as it is the one that is part of the note
    const noteElement = noteElements[0]

    // Simulate editing the note
    await act(async () => {
      // Focus the element first
      fireEvent.focus(noteElement)

      // Clear the content and type new text
      fireEvent.input(noteElement, { target: { innerHTML: 'Updated Test via ui note' } })
    })

    await act(vi.runOnlyPendingTimersAsync)

    // Verify both the note and original thought now show the updated text
    const updatedElements = screen.getAllByText('Updated Test via ui note')
    expect(updatedElements).toHaveLength(2)

    // Verify the original text is no longer present
    expect(screen.queryByText('Test')).toBeNull()
  })

  test('creates missing thought if it does not exist when toggling note', async () => {
    await dispatch([
      importText({
        text: `
        - x
          - =note
            - =path
              - a`,
      }),
      setCursor(['x']),
      toggleNote(),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    // Verify the note editor is visible
    const noteEditor = screen.queryByLabelText('note-editable')
    expect(noteEditor)

    // Verify the 'a' thought was created and is visible in the DOM
    expect(screen.getByText('a'))

    // Verify that the note is empty (since 'a' was just created)
    expect(noteEditor?.innerHTML).toBe('')

    // Test that editing the note updates the newly created thought
    await act(async () => {
      fireEvent.focus(noteEditor!)
      fireEvent.input(noteEditor!, { target: { innerHTML: 'New content' } })
    })

    await act(vi.runOnlyPendingTimersAsync)

    // Verify the content appears in both places: in the note and in the actual thought
    const contentElements = screen.getAllByText('New content')
    expect(contentElements).toHaveLength(2)
  })

  test('archives both note and target when archiving a note via user interaction', async () => {
    await dispatch([
      importText({
        text: `
            - x
              - =note
                - =path
                  - a
              - a
                - Hello`,
      }),
      // Focus the note for editing
      setCursor(['x']),
      toggleNote(),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    expect(screen.getAllByText('Hello')).toHaveLength(2)

    const noteElement = screen.getAllByText('Hello')[0]

    // Simulate keyboard shortcut for archive/delete
    await act(async () => {
      // Focus the element first
      fireEvent.focus(noteElement)

      fireEvent.keyDown(noteElement, {
        key: 'Backspace',
        shiftKey: true,
        metaKey: true,
      })
    })

    await act(vi.runAllTimersAsync)

    // Verify original note content is no longer visible
    expect(screen.queryByText('Hello')).toBeNull()

    // Verify the target thought is archived
    expect(screen.queryByText('a')).toBeNull()
  })
})

describe('=children/=note', () => {
  test('=children/=note should allow a note to be defined for all children', async () => {
    await dispatch([
      importText({
        text: `
        - x
          - =children
            - =note
              - hello
          - a
          - b
          - c`,
      }),
    ])

    // Wait for all timers and async operations to complete
    await act(vi.runOnlyPendingTimersAsync)

    // Should render one note for child 'a'
    const noteElements = screen.queryAllByLabelText('note')
    expect(noteElements).toHaveLength(3)

    // Verify the note content is correct
    const noteContent = screen.getAllByText('hello')
    expect(noteContent).toHaveLength(3)
  })
})

describe('=children/=note/=path', () => {
  // https://github.com/cybersemics/em/issues/5303
  test('renders and edits an inherited path note on the existing formatted target', async () => {
    await dispatch([
      importText({
        text: `
          - Group
            - =children
              - =note
                - =path
                  - names
            - Reify
              - *Names*
                - Bind Thought
                - Canonize`,
      }),
      setCursor(['Group', 'Reify']),
    ])
    await act(vi.runAllTimersAsync)

    expect(screen.queryByLabelText('note-editable')?.textContent).toBe('Bind Thought, Canonize')

    const noteEditor = screen.getByLabelText('note-editable')
    await act(async () => {
      fireEvent.focus(noteEditor)
      fireEvent.input(noteEditor, { target: { innerHTML: 'Updated, Canonize' } })
      fireEvent.blur(noteEditor)
      await vi.runAllTimersAsync()
    })

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Group
    - =children
      - =note
        - =path
          - names
    - Reify
      - *Names*
        - Updated
        - Canonize`)
  })

  test('renders inherited path notes regardless of target case', async () => {
    await dispatch([
      importText({
        text: `
        - x
          - =children
            - =note
              - =path
                - Year
          - a
            - Year
              - 2009
          - b
           - Year
              - 2010
          - c
           - year
              - 2011`,
      }),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    // All three targets match, including lowercase 'year'.
    const noteElements = screen.queryAllByLabelText('note')
    expect(noteElements).toHaveLength(3)

    // Verify the note content
    const year1 = screen.getAllByText('2009')
    const year2 = screen.getAllByText('2010')
    const year3 = screen.getAllByText('2011')

    // We expect each year to be rendered in the note once: as a note value
    expect(year1).toHaveLength(1)
    expect(year2).toHaveLength(1)
    expect(year3).toHaveLength(1)
  })

  test('update the target thought when the note is edited and vice versa', async () => {
    await dispatch([
      importText({
        text: `
        - x
          - =children
            - =note
              - =path
                - Year
          - a
            - Year
              - 2009
          - b
           - Year
              - 2010
          - c
           - Year
              - 2011`,
      }),
      // Focus the note for editing
      setCursor(['x', 'a']),
      toggleNote(),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    // Find the note elements - we expect two instances of the text
    const noteElements = screen.getAllByText('2009')

    // Target the first note element, even though both share the same text as it is the one that is part of the note
    const noteElement = noteElements[0]

    // Simulate editing the note
    await act(async () => {
      // Focus the element first
      fireEvent.focus(noteElement)

      // Clear the content and type new text
      fireEvent.input(noteElement, { target: { innerHTML: '2025' } })
    })

    await act(vi.runOnlyPendingTimersAsync)

    // Verify both the note and original thought now show the updated text
    const updatedElements = screen.getAllByText('2025')
    expect(updatedElements).toHaveLength(2)

    // Verify the original year is no longer present
    expect(screen.queryByText('2009')).toBeNull()
  })

  test('render only existing notes (empty notes are not rendered)', async () => {
    await dispatch([
      importText({
        text: `
        - x
          - =children
            - =note
              - =path
                - Year
          - a
            - Year
              - 2009
          - b
          - c
           - Years
              - 2011`,
      }),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    // Should render only one note (for child 'a' which has Year/2009)
    const noteElements = screen.queryAllByLabelText('note')
    expect(noteElements).toHaveLength(1)

    // Verify the note contains the expected content
    const noteWithContent = screen.queryByText('2009')
    expect(noteWithContent)

    // Child 'b' has no Year subthought, so no note should be rendered for it
    // Child 'c' has plural 'Years' which doesn't match 'Year', so no note either.
    const year2011 = screen.queryByText('2011')
    expect(year2011).toBeNull()
  })

  test('allow adding a missing note via =children/=note/=path', async () => {
    await dispatch([
      importText({
        text: `
        - x
          - =children
            - =note
              - =path
                - Year
          - a
          - b
          - c`,
      }),
      // Focus any child which doesn't have a Year subthought
      setCursor(['x', 'b']),
      toggleNote(),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    // Verify the note editor is visible for child 'b'
    const noteEditor = screen.queryByLabelText('note-editable')
    expect(noteEditor)

    // Verify Year thought is created and is visible in the DOM
    expect(screen.getByText('Year'))

    // Verify that the note is empty (since 'Year' was just created)
    expect(noteEditor?.innerHTML).toBe('')

    // Add content to the note, which should create the missing Year subthought
    await act(async () => {
      fireEvent.focus(noteEditor!)
      fireEvent.input(noteEditor!, { target: { innerHTML: '2010' } })
    })

    await act(vi.runOnlyPendingTimersAsync)

    // Verify the Year subthought was created under 'b' and contains the note content
    const year2010Elements = screen.getAllByText('2010')
    expect(year2010Elements).toHaveLength(2) // One in the note, one in the actual thought
  })

  test('allow deleting a note via =children/=note/=path', async () => {
    await dispatch([
      importText({
        text: `
        - x
          - =children
            - =note
              - =path
                - Year
          - a
            - Year
              - 2009
          - b
           - Year
              - 2010
          - c
           - Year
              - 2011`,
      }),
      // Focus child 'b' to edit its note
      setCursor(['x', 'b']),
      toggleNote(),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    const noteElement = screen.getAllByText('2010')[0]

    // Simulate keyboard shortcut for archive/delete
    await act(async () => {
      // Focus the element first
      fireEvent.focus(noteElement)

      fireEvent.keyDown(noteElement, {
        key: 'Backspace',
        shiftKey: true,
        metaKey: true,
      })
    })

    await act(vi.runAllTimersAsync)

    // Verify the note content is no longer visible
    expect(screen.queryByText('2010')).toBeNull()

    // Verify other notes are still present
    expect(screen.getByText('2009'))
    expect(screen.getByText('2011'))
  })
})

describe('cursor bullet', () => {
  it('is shown on the thought while the caret is in its literal note', async () => {
    await dispatch([importText({ text: '- a\n  - =note\n    - Note\n- c' }), setCursor(['a', '=note', 'Note'])])
    await act(vi.runOnlyPendingTimersAsync)
    expect(screen.queryByTestId('bullet-cursor-overlay')).toBeInTheDocument()
  })

  it('is shown on the thought while the caret is in its path-based note', async () => {
    await dispatch([
      importText({ text: '- a\n  - =note\n    - =path\n      - b\n  - b\n    - Note\n- c' }),
      setCursor(['a', '=note']),
    ])
    await act(vi.runOnlyPendingTimersAsync)
    expect(screen.queryByTestId('bullet-cursor-overlay')).toBeInTheDocument()
  })
})
