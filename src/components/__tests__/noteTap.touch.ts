import { fireEvent, render } from '@testing-library/react'
import { act, createElement } from 'react'
import { Provider } from 'react-redux'
import { importTextActionCreator as importText } from '../../actions/importText'
import store from '../../stores/app'
import { addMulticursorAtFirstMatchActionCreator as addMulticursor } from '../../test-helpers/addMulticursorAtFirstMatch'
import dispatch from '../../test-helpers/dispatch'
import initStore from '../../test-helpers/initStore'
import findCursor from '../../test-helpers/queries/findCursor'
import findThoughtByText from '../../test-helpers/queries/findThoughtByText'
import getBulletByContext from '../../test-helpers/queries/getBulletByContext'
import getNoteByContext from '../../test-helpers/queries/getNoteByContext'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import DragAndDropContext from '../DragAndDropContext'
import LayoutTree from '../LayoutTree'

// The whole app cannot be mounted with isTouch true, since TraceGesture renders a signature pad onto a canvas that
// jsdom does not implement, so only the thoughts are rendered. iOS Safari is simulated, where the bug was found.
vi.mock('../../browser', async importOriginal => {
  const actual = await importOriginal<typeof import('../../browser')>()
  return { ...actual, isTouch: true, isSafari: () => true }
})

// These tests check the app's half of a tap with the keyboard closed: which of the events iOS delivers for a tap it
// prevents, and what it changes itself. Whether iOS then focuses the editable and opens the keyboard is the browser's
// half, which the iOS tests check on a device (see a caret scrubbed in a note, and a tap on a note during a
// multiselection, in src/e2e/iOS/__tests__/caret.ts).

beforeEach(initStore)

beforeEach(async () => {
  render(
    createElement(Provider, { store, children: createElement(DragAndDropContext, null, createElement(LayoutTree)) }),
  )
  await act(vi.runOnlyPendingTimersAsync)
})

it('a tap on a thought moves the cursor to it and keeps the browser from editing it', async () => {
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
  await act(vi.runOnlyPendingTimersAsync)

  const thought = (await findThoughtByText('a'))!
  const touch = { clientX: 0, clientY: 0, target: thought }
  let touchEndAllowed = true
  await act(async () => {
    fireEvent.touchStart(thought, { touches: [touch], targetTouches: [touch], changedTouches: [touch] })
    touchEndAllowed = fireEvent.touchEnd(thought, { touches: [], targetTouches: [], changedTouches: [touch] })
  })
  await act(vi.runOnlyPendingTimersAsync)

  // A prevented touchend keeps iOS from focusing the thought, so the keyboard stays closed.
  expect(touchEndAllowed).toBe(false)
  expect(await findCursor()).toHaveTextContent('a')
})

// A note on main is a contenteditable of its own, which the browser focuses on the first tap, so it is edited at once (#5491).
it('leaves a tap on a note to the browser', async () => {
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
  await act(vi.runOnlyPendingTimersAsync)

  const note = getNoteByContext(['a'])
  const touch = { clientX: 0, clientY: 0, target: note }
  let touchEndAllowed = false
  let mouseDownAllowed = false
  await act(async () => {
    fireEvent.touchStart(note, { touches: [touch], targetTouches: [touch], changedTouches: [touch] })
    touchEndAllowed = fireEvent.touchEnd(note, { touches: [], targetTouches: [], changedTouches: [touch] })
    // the mousedown iOS synthesizes after a touchend it was allowed to handle, on which it focuses the note
    mouseDownAllowed = fireEvent.mouseDown(note)
  })
  await act(vi.runOnlyPendingTimersAsync)

  expect(touchEndAllowed).toBe(true)
  expect(mouseDownAllowed).toBe(true)
})

// Parity with main for the first #5491 PR. Remove when notes become draggable, droppable and selectable (#5491).
it('a tap on a note during a multiselection ends the multiselection and is left to the browser', async () => {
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
  await act(vi.runOnlyPendingTimersAsync)
  expect(getBulletByContext(['b'])).toHaveAttribute('data-highlighted', 'true')
  expect(getBulletByContext(['c'])).toHaveAttribute('data-highlighted', 'true')

  const note = getNoteByContext(['a'])
  const touch = { clientX: 0, clientY: 0, target: note }
  let touchEndAllowed = false
  let mouseDownAllowed = false
  await act(async () => {
    fireEvent.touchStart(note, { touches: [touch], targetTouches: [touch], changedTouches: [touch] })
    touchEndAllowed = fireEvent.touchEnd(note, { touches: [], targetTouches: [], changedTouches: [touch] })
    // the mousedown iOS synthesizes after a touchend it was allowed to handle, on which it focuses the note
    mouseDownAllowed = fireEvent.mouseDown(note)
  })
  await act(vi.runOnlyPendingTimersAsync)

  expect(touchEndAllowed).toBe(true)
  expect(mouseDownAllowed).toBe(true)
  expect(getBulletByContext(['b'])).toHaveAttribute('data-highlighted', 'false')
  expect(getBulletByContext(['c'])).toHaveAttribute('data-highlighted', 'false')
})
