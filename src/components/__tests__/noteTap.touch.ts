import { fireEvent, render } from '@testing-library/react'
import { act, createElement } from 'react'
import { Provider } from 'react-redux'
import { importTextActionCreator as importText } from '../../actions/importText'
import contextToPath from '../../selectors/contextToPath'
import hasMulticursor from '../../selectors/hasMulticursor'
import store from '../../stores/app'
import { addMulticursorAtFirstMatchActionCreator as addMulticursor } from '../../test-helpers/addMulticursorAtFirstMatch'
import dispatch from '../../test-helpers/dispatch'
import initStore from '../../test-helpers/initStore'
import findThoughtByText from '../../test-helpers/queries/findThoughtByText'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import DragAndDropContext from '../DragAndDropContext'
import LayoutTree from '../LayoutTree'

// The whole app cannot be mounted with isTouch true, since TraceGesture renders a signature pad onto a canvas that
// jsdom does not implement, so only the thoughts are rendered. iOS Safari is simulated, where the bug was found.
vi.mock('../../browser', async importOriginal => {
  const actual = await importOriginal<typeof import('../../browser')>()
  return { ...actual, isTouch: true, isSafari: () => true }
})

beforeEach(initStore)

/** Taps the editable with the keyboard closed, as iOS delivers it: touchstart, touchend, then the synthesized mousedown and focus unless the touchend or mousedown was prevented. Returns whether the browser was left to focus the editable. */
const tap = async (el: HTMLElement) => {
  const touch = { clientX: 0, clientY: 0, target: el }
  let focused = false
  await act(async () => {
    fireEvent.touchStart(el, { touches: [touch], targetTouches: [touch], changedTouches: [touch] })
    const touchEndAllowed = fireEvent.touchEnd(el, { touches: [], targetTouches: [], changedTouches: [touch] })
    const mouseDownAllowed = touchEndAllowed && fireEvent.mouseDown(el)
    if (mouseDownAllowed) {
      el.focus()
      focused = true
    }
  })
  await act(vi.runOnlyPendingTimersAsync)
  return focused
}

describe('a single tap with the keyboard closed', () => {
  beforeEach(async () => {
    await dispatch([
      importText({
        text: `
          - a
            - =note
              - Note
          - b
        `,
      }),
      setCursor(['b']),
    ])
    render(
      createElement(Provider, { store, children: createElement(DragAndDropContext, null, createElement(LayoutTree)) }),
    )
    await act(vi.runOnlyPendingTimersAsync)
  })

  it('moves the cursor to a thought without editing it', async () => {
    expect(await tap((await findThoughtByText('a'))!)).toBe(false)

    expect(store.getState().cursor).toEqual(contextToPath(store.getState(), ['a']))
    expect(store.getState().isKeyboardOpen).toBeFalsy()
  })

  // A note on main is a contenteditable of its own, which the browser focuses on the first tap, so it is edited at once (#5491).
  it('edits a note', async () => {
    expect(await tap((await findThoughtByText('Note'))!)).toBe(true)

    expect(store.getState().cursor).toEqual(contextToPath(store.getState(), ['a', '=note', 'Note']))
    expect(store.getState().isKeyboardOpen).toBe(true)
  })
})

// Parity with main for the first #5491 PR. Remove when notes become draggable, droppable and selectable (#5491).
it('a tap on a note during a multiselection edits the note and ends the multiselection', async () => {
  await dispatch([
    importText({
      text: `
        - a
          - =note
            - Note
        - b
        - c
      `,
    }),
    addMulticursor(['b']),
    addMulticursor(['c']),
  ])
  render(
    createElement(Provider, { store, children: createElement(DragAndDropContext, null, createElement(LayoutTree)) }),
  )
  await act(vi.runOnlyPendingTimersAsync)

  expect(await tap((await findThoughtByText('Note'))!)).toBe(true)

  expect(store.getState().cursor).toEqual(contextToPath(store.getState(), ['a', '=note', 'Note']))
  expect(store.getState().isKeyboardOpen).toBe(true)
  expect(hasMulticursor(store.getState())).toBe(false)
})
