import { render, screen } from '@testing-library/react'
import { act, createElement } from 'react'
import { Provider } from 'react-redux'
import { importTextActionCreator as importText } from '../../actions/importText'
import { keyboardOpenActionCreator as keyboardOpen } from '../../actions/keyboardOpen'
import { longPressActionCreator as longPress } from '../../actions/longPress'
import { setCursorActionCreator as setCursor } from '../../actions/setCursor'
import { LongPressState } from '../../constants'
import contextToPath from '../../selectors/contextToPath'
import store from '../../stores/app'
import dispatch from '../../test-helpers/dispatch'
import initStore from '../../test-helpers/initStore'
import DragAndDropContext from '../DragAndDropContext'
import LayoutTree from '../LayoutTree'

// The whole app cannot be mounted with isTouch true, since TraceGesture renders a signature pad onto a canvas that
// jsdom does not implement, so only the thoughts are rendered.
vi.mock('../../browser', async importOriginal => {
  const actual = await importOriginal<typeof import('../../browser')>()
  return { ...actual, isTouch: true, isSafari: () => true }
})

beforeEach(initStore)

/** Sets the cursor in the path note of a with the keyboard open or closed, then drags b and drops it. Returns whether the note has the caret afterwards. */
const dragWithCursorInNote = async ({ isKeyboardOpen }: { isKeyboardOpen: boolean }) => {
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

  const state = store.getState()
  await dispatch([
    setCursor({ path: contextToPath(state, ['a', '=note'])!, offset: 2, isKeyboardOpen: true }),
    keyboardOpen({ value: isKeyboardOpen }),
  ])
  await act(vi.runOnlyPendingTimersAsync)
  // Done closes the keyboard by blurring the note, which leaves no caret.
  await act(async () => window.getSelection()?.removeAllRanges())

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

  const focusNode = window.getSelection()?.focusNode ?? null
  return !!focusNode && screen.getByLabelText('note-editable').contains(focusNode)
}

// A drag does not leave a note, so the caret returns to it when the drag ends. On touch, placing the caret opens the
// keyboard, so as useEditMode does for a thought, it returns only if the keyboard is open.
it('does not return the caret to a note when a drag ends with the keyboard closed', async () => {
  expect(await dragWithCursorInNote({ isKeyboardOpen: false })).toBe(false)
})

it('returns the caret to a note when a drag ends with the keyboard open', async () => {
  expect(await dragWithCursorInNote({ isKeyboardOpen: true })).toBe(true)
})
