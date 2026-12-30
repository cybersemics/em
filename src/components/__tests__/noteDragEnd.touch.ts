import { render } from '@testing-library/react'
import { act, createElement } from 'react'
import { Provider } from 'react-redux'
import { importTextActionCreator as importText } from '../../actions/importText'
import { keyboardOpenActionCreator as keyboardOpen } from '../../actions/keyboardOpen'
import { longPressActionCreator as longPress } from '../../actions/longPress'
import { toggleNoteActionCreator as toggleNote } from '../../actions/toggleNote'
import { LongPressState } from '../../constants'
import contextToPath from '../../selectors/contextToPath'
import store from '../../stores/app'
import dispatch from '../../test-helpers/dispatch'
import initStore from '../../test-helpers/initStore'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import DragAndDropContext from '../DragAndDropContext'
import LayoutTree from '../LayoutTree'

// The whole app cannot be mounted with isTouch true, since TraceGesture renders a signature pad onto a canvas that
// jsdom does not implement, so only the thoughts are rendered.
vi.mock('../../browser', async importOriginal => {
  const actual = await importOriginal<typeof import('../../browser')>()
  return { ...actual, isTouch: true, isSafari: () => true }
})

beforeEach(initStore)

// https://github.com/cybersemics/em/issues/5491
// A drag does not leave a note, so the caret returns to it when the drag ends. On touch, placing the caret opens the
// keyboard, so as useEditMode does for a thought, it returns only if the keyboard is open.
test.each([
  ['does not return', 'closed', false, null],
  ['returns', 'open', true, 'note-editable'],
])(
  '%s the caret to a note when a drag ends with the keyboard %s',
  async (_returns, _keyboard, isKeyboardOpen, expected) => {
    await dispatch([
      importText({
        text: `
          - a
            - =note
              - =path
                - c
            - c
              - Note
          - b
        `,
      }),
    ])
    render(
      createElement(Provider, { store, children: createElement(DragAndDropContext, null, createElement(LayoutTree)) }),
    )
    await act(vi.runOnlyPendingTimersAsync)

    await dispatch([setCursor(['a']), toggleNote(), keyboardOpen({ value: isKeyboardOpen })])
    await act(vi.runOnlyPendingTimersAsync)
    // Clear the caret, as Done does when it closes the keyboard by blurring the note, so that a caret in the note after
    // the drag can only have been put back when the drag ended.
    await act(async () => window.getSelection()?.removeAllRanges())

    const state = store.getState()
    await dispatch([
      longPress({
        value: LongPressState.DragInProgress,
        draggingThoughts: [contextToPath(state, ['b'])!],
        hoveringPath: contextToPath(state, ['a'])!,
      }),
    ])
    await act(vi.runOnlyPendingTimersAsync)
    await dispatch([longPress({ value: LongPressState.Inactive })])
    await act(vi.runOnlyPendingTimersAsync)

    // The editable that holds the caret, by its label, or null if there is no caret.
    const focusNode = window.getSelection()?.focusNode
    const focusElement = focusNode instanceof Element ? focusNode : focusNode?.parentElement
    expect(focusElement?.closest('[contenteditable="true"]')?.getAttribute('aria-label') ?? null).toBe(expected)
  },
)
