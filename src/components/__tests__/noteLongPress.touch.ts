import { fireEvent, render } from '@testing-library/react'
import { act, createElement } from 'react'
import { Provider } from 'react-redux'
import { importTextActionCreator as importText } from '../../actions/importText'
import { TIMEOUT_LONG_PRESS_THOUGHT } from '../../constants'
import hasMulticursor from '../../selectors/hasMulticursor'
import store from '../../stores/app'
import dispatch from '../../test-helpers/dispatch'
import initStore from '../../test-helpers/initStore'
import findThoughtByText from '../../test-helpers/queries/findThoughtByText'
import DragAndDropContext from '../DragAndDropContext'
import LayoutTree from '../LayoutTree'

// The whole app cannot be mounted with isTouch true, since TraceGesture renders a signature pad onto a canvas that
// jsdom does not implement, so only the thoughts are rendered, with the touch drag-and-drop backend.
vi.mock('../../browser', async importOriginal => {
  const actual = await importOriginal<typeof import('../../browser')>()
  return { ...actual, isTouch: true }
})

beforeEach(initStore)

/** Holds a finger on the element until the long press begins, and lifts it. */
const longPress = async (el: Element) => {
  const touch = { clientX: 0, clientY: 0, target: el }
  await act(async () => {
    fireEvent.touchStart(el, { touches: [touch], targetTouches: [touch], changedTouches: [touch] })
  })
  await act(() => vi.advanceTimersByTimeAsync(TIMEOUT_LONG_PRESS_THOUGHT + 100))
  await act(async () => {
    fireEvent.touchEnd(el, { touches: [], targetTouches: [], changedTouches: [touch] })
  })
  await act(vi.runAllTimersAsync)
}

describe('long press', () => {
  beforeEach(async () => {
    await dispatch(
      importText({
        text: `
          - a
            - =note
              - Note
        `,
      }),
    )
    render(
      createElement(Provider, { store, children: createElement(DragAndDropContext, null, createElement(LayoutTree)) }),
    )
    await act(vi.runOnlyPendingTimersAsync)
  })

  it('selects a thought', async () => {
    await longPress((await findThoughtByText('a'))!)

    expect(hasMulticursor(store.getState())).toBe(true)
  })

  // A note on main is drawn by the Note component, which has no long press, so a long press on a note row is left to the browser.
  // Parity with main for the first #5491 PR. Remove when notes become draggable, droppable and selectable (#5491).
  it('does not select a note', async () => {
    await longPress((await findThoughtByText('Note'))!)

    expect(hasMulticursor(store.getState())).toBe(false)
  })
})
