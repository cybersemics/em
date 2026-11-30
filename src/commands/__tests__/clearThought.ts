import { screen } from '@testing-library/dom'
import userEvent from '@testing-library/user-event'
import { act } from 'react'
import { formatSelectionActionCreator as formatSelection } from '../../actions/formatSelection'
import { importTextActionCreator as importText } from '../../actions/importText'
import { toggleNoteActionCreator as toggleNote } from '../../actions/toggleNote'
import { executeCommand, executeCommandWithMulticursor } from '../../commands'
import getThoughtById from '../../selectors/getThoughtById'
import store from '../../stores/app'
import { addMulticursorAtFirstMatchActionCreator as addMulticursor } from '../../test-helpers/addMulticursorAtFirstMatch'
import createTestApp, { cleanupTestApp } from '../../test-helpers/createTestApp'
import initStore from '../../test-helpers/initStore'
import findThoughtByText from '../../test-helpers/queries/findThoughtByText'
import { setCursorFirstMatchActionCreator } from '../../test-helpers/setCursorFirstMatch'
import head from '../../util/head'
import headValue from '../../util/headValue'
import clearThoughtCommand from '../clearThought'
import cursorBackCommand from '../cursorBack'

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

beforeEach(initStore)

/**
 * This has been moved to the top because the rest of the tests aren't getting cleaned up.
 * This should be properly fixed at some point.
 */
describe('clearThought', () => {
  beforeEach(createTestApp)
  afterEach(cleanupTestApp)

  it('clears the thought and moves the caret out of the note when executed from the note', async () => {
    await act(async () => {
      store.dispatch([
        importText({
          text: `
            - a
              - =note
                - b
          `,
        }),
        setCursorFirstMatchActionCreator(['a']),
        toggleNote(),
      ])
    })

    await act(vi.runOnlyPendingTimersAsync)

    // This ensures that the caret is in the note initially.
    expect(getCaretEditable()).toBe(screen.getByLabelText('note-editable'))

    await act(async () => {
      executeCommand(clearThoughtCommand)
    })

    await act(vi.runOnlyPendingTimersAsync)

    // The thought is cleared, showing its value as the placeholder, and the caret is in it rather than in the note.
    const thought = screen.getByPlaceholderText('a')
    expect(thought.textContent).toBe('')
    expect(getCaretEditable()).toBe(thought)
  })

  // https://github.com/cybersemics/em/issues/4830
  it('cancels clear thought mode on Escape and keeps the cursor', async () => {
    await act(async () => {
      store.dispatch([
        importText({
          text: `
            - hello
          `,
        }),
        setCursorFirstMatchActionCreator(['hello']),
      ])
    })

    await act(async () => {
      executeCommand(clearThoughtCommand)
    })

    await act(vi.runOnlyPendingTimersAsync)

    expect(store.getState().cursorCleared).toBe(true)

    await act(async () => {
      cursorBackCommand.exec(store.dispatch, store.getState, {} as KeyboardEvent, { type: 'keyboard' })
    })

    await act(vi.runOnlyPendingTimersAsync)

    const state = store.getState()
    expect(state.cursorCleared).toBe(false)
    expect(state.cursor && headValue(state, state.cursor)).toBe('hello')
  })

  // The browser focuses the editing host implicitly when the browser selection is set on it, but only while
  // nothing else holds the focus. asyncFocus() parks the focus on a hidden input, so after a drag-and-drop —
  // which clears the selection — the editable was left unfocused when Clear Thought placed the caret on it,
  // and the caret, the faux carets on the other selected thoughts, and the keyboard never appeared.
  // https://github.com/cybersemics/em/pull/4520
  it('focuses the editable that receives the caret when clearing a multiselection', async () => {
    await act(async () => {
      store.dispatch([
        importText({
          text: `
            - a
            - b
            - c
          `,
        }),
        setCursorFirstMatchActionCreator(['a']),
        addMulticursor(['a']),
        addMulticursor(['b']),
        addMulticursor(['c']),
      ])
    })

    // capture the editable before it is cleared, when it still renders its value
    const editable = await findThoughtByText('a')

    await act(async () => {
      executeCommandWithMulticursor(clearThoughtCommand, { store })
    })

    await act(vi.runOnlyPendingTimersAsync)

    expect(document.activeElement).toBe(editable)
  })

  // Typing into a cleared thought re-applies the formatting of the original value. Every mark must be transferred, not
  // just the outermost one.
  // https://github.com/cybersemics/em/issues/4629
  it('re-applies every formatting mark of the cleared thought to the newly typed text', async () => {
    await act(async () => {
      store.dispatch([importText({ text: '- aaa' }), setCursorFirstMatchActionCreator(['aaa'])])
    })

    await act(async () => {
      store.dispatch([
        formatSelection('bold'),
        formatSelection('underline'),
        formatSelection('strikethrough'),
        formatSelection('foreColor', 'red'),
      ])
    })

    await act(vi.runOnlyPendingTimersAsync)

    const state = store.getState()
    expect(getThoughtById(state, head(state.cursor!))!.value).toBe(
      '<font color="#ff573d"><strike><u><b>aaa</b></u></strike></font>',
    )

    await act(async () => {
      executeCommand(clearThoughtCommand)
    })

    await act(vi.runOnlyPendingTimersAsync)

    // type into the cleared thought, which renders as empty
    const editable = (await findThoughtByText(''))!
    const user = userEvent.setup({ delay: null })
    await user.type(editable, 'b')

    await act(vi.runAllTimersAsync)

    const stateAfter = store.getState()
    expect(getThoughtById(stateAfter, head(stateAfter.cursor!))!.value).toBe(
      '<font color="#ff573d"><strike><u><b>b</b></u></strike></font>',
    )
  })

  // #3910: Clear Thought on a thought that is already empty must not discard the color it is holding. The cleared
  // branch re-applies the cleared thought's own tags, and an empty thought has none, so it contributes nothing here
  // and the held color has to be applied instead. Reachable because clearThought only requires a cursor, and a
  // multiselect clear sets the flag for every selected thought.
  // https://github.com/cybersemics/em/issues/3910
  it('applies the color of an empty thought to the text typed after Clear Thought (#3910)', async () => {
    await act(async () => {
      store.dispatch([importText({ text: '- ' })])
    })

    await act(vi.runOnlyPendingTimersAsync)

    await act(async () => {
      store.dispatch(formatSelection('foreColor', 'green'))
    })

    await act(vi.runOnlyPendingTimersAsync)

    await act(async () => {
      executeCommand(clearThoughtCommand)
    })

    await act(vi.runOnlyPendingTimersAsync)

    const editable = (await findThoughtByText(''))!
    const user = userEvent.setup({ delay: null })
    await user.type(editable, 'H')

    await act(vi.runAllTimersAsync)

    const state = store.getState()
    expect(getThoughtById(state, head(state.cursor!))!.value).toBe('<font color="#00d688">H</font>')
  })
})
