import { fireEvent, screen } from '@testing-library/dom'
import { render, renderHook } from '@testing-library/react'
import { PropsWithChildren, act, createElement } from 'react'
import { Provider } from 'react-redux'
import DragThoughtItem from '../../@types/DragThoughtItem'
import DragThoughtZone from '../../@types/DragThoughtZone'
import DropThoughtZone from '../../@types/DropThoughtZone'
import SimplePath from '../../@types/SimplePath'
import { importTextActionCreator as importText } from '../../actions/importText'
import { longPressActionCreator as longPress } from '../../actions/longPress'
import Editable from '../../components/Editable'
import Alert from '../../components/Notifications/Alert'
import { LongPressState } from '../../constants'
import contextToPath from '../../selectors/contextToPath'
import store from '../../stores/app'
import dispatch from '../../test-helpers/dispatch'
import initStore from '../../test-helpers/initStore'
import { moveThoughtAtFirstMatchActionCreator as moveThought } from '../../test-helpers/moveThoughtAtFirstMatch'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import useDragAndDropThought from '../useDragAndDropThought'

const dragEndCallbacks = vi.hoisted(() => [] as (() => void)[])
const dropCallbacks = vi.hoisted(() => [] as ((item: unknown, monitor: unknown) => void)[])
const canDragCallbacks = vi.hoisted(() => [] as (() => boolean)[])
const canDropCallbacks = vi.hoisted(() => [] as ((item: unknown, monitor: unknown) => boolean)[])

vi.mock('react-dnd', async importOriginal => {
  const actual = await importOriginal<typeof import('react-dnd')>()

  return {
    ...actual,
    useDrag: ({ canDrag, end }: { canDrag?: () => boolean; end?: () => void }) => {
      if (canDrag) canDragCallbacks.push(canDrag)
      if (end) dragEndCallbacks.push(end)
      return [{ isDragging: false }, vi.fn(), vi.fn()]
    },
    useDrop: ({
      canDrop,
      drop,
    }: {
      canDrop?: (item: unknown, monitor: unknown) => boolean
      drop?: (item: unknown, monitor: unknown) => void
    }) => {
      if (canDrop) canDropCallbacks.push(canDrop)
      if (drop) dropCallbacks.push(drop)
      return [{ canDropThought: false, isDeepHovering: false, isHovering: false }, vi.fn()]
    },
  }
})

vi.mock('../../browser', async importOriginal => {
  const actual = await importOriginal<typeof import('../../browser')>()
  return { ...actual, isTouch: true }
})

/** Provides the Redux store to hooks and components under test. */
const wrapper = ({ children }: PropsWithChildren) => createElement(Provider, { store, children })

beforeEach(async () => {
  await initStore()
  dragEndCallbacks.length = 0
  dropCallbacks.length = 0
  canDragCallbacks.length = 0
  canDropCallbacks.length = 0
})

// https://github.com/cybersemics/em/issues/4839
it('preserves an unrelated cursor when a trailing click fires after drag cleanup', async () => {
  await dispatch([
    importText({
      text: `
        - a
          - b
          - c
      `,
    }),
    setCursor(['a']),
  ])

  const pathB = contextToPath(store.getState(), ['a', 'b']) as SimplePath
  const { container } = render(
    createElement(Provider, {
      store,
      children: createElement(Editable, {
        isEditing: false,
        isVisible: true,
        path: pathB,
        rank: 0,
        simplePath: pathB,
      }),
    }),
  )
  const editableB = container.querySelector('[data-editable]')!

  renderHook(
    () =>
      useDragAndDropThought({
        hoverZone: DropThoughtZone.ThoughtDrop,
        isCursorParent: false,
        isVisible: true,
        path: pathB,
        simplePath: pathB,
      }),
    { wrapper },
  )

  await dispatch([
    longPress({ value: LongPressState.DragInProgress, draggingThoughts: [pathB] }),
    moveThought({ from: ['a', 'b'], to: ['a', 'b'], newRank: 2 }),
  ])

  await act(async () => dragEndCallbacks[0]())
  expect(store.getState().longPress).toBe(LongPressState.Inactive)

  await act(async () => {
    fireEvent.click(editableB)
  })

  expect(store.getState().cursor).toEqual(contextToPath(store.getState(), ['a']))
})

it('renders home as the destination in the move alert when a thought is dropped at the root', async () => {
  await dispatch(
    importText({
      text: `
        - a
          - b
        - c
      `,
    }),
  )

  const state = store.getState()
  const pathB = contextToPath(state, ['a', 'b']) as SimplePath
  const pathC = contextToPath(state, ['c']) as SimplePath

  render(createElement(Provider, { store, children: createElement(Alert) }))

  // wire the drop target onto c, the root-level thought that b is dropped at
  renderHook(
    () =>
      useDragAndDropThought({
        hoverZone: DropThoughtZone.ThoughtDrop,
        isCursorParent: false,
        isVisible: true,
        path: pathC,
        simplePath: pathC,
      }),
    { wrapper },
  )

  const item: DragThoughtItem[] = [{ path: pathB, simplePath: pathB, zone: DragThoughtZone.Thoughts }]
  const monitor = { didDrop: () => false, isOver: () => true, getItem: () => item }

  await act(async () => {
    dropCallbacks[0](item, monitor)
    // the alert is dispatched on a 100ms timeout so that MultiGesture has cleared the error first
    await vi.advanceTimersByTimeAsync(100)
  })

  expect(screen.getByTestId('alert-content').textContent).toBe('"b" moved to home.')
})

// A note is drawn as a row of its own, but on main it could not be dragged, so it cannot here either. A drop on it is a drop
// on the thought it belongs to, whose path Thought passes for a note's row (see the drag-and-drop Puppeteer tests).
// Parity with main for the first #5491 PR. Remove when notes become draggable, droppable and selectable (#5491).
describe('note row', () => {
  /** Wires up the drag source and drop target of the row at the given path, and returns whether it can be dragged and whether x can be dropped on it. */
  const dragAndDrop = (context: string[], { isNote }: { isNote: boolean }) => {
    const path = contextToPath(store.getState(), context) as SimplePath
    renderHook(
      () =>
        useDragAndDropThought({
          hoverZone: DropThoughtZone.ThoughtDrop,
          isCursorParent: false,
          isNote,
          isVisible: true,
          path,
          simplePath: path,
        }),
      { wrapper },
    )
    const pathX = contextToPath(store.getState(), ['x']) as SimplePath
    const item: DragThoughtItem[] = [{ path: pathX, simplePath: pathX, zone: DragThoughtZone.Thoughts }]
    const monitor = { getItem: () => item }
    return { canDrag: canDragCallbacks[0](), canDrop: canDropCallbacks[0](item, monitor) }
  }

  beforeEach(async () => {
    await dispatch([
      importText({
        text: `
          - a
            - =note
              - Note
          - x
        `,
      }),
      longPress({ value: LongPressState.DragInProgress }),
    ])
  })

  it('cannot be dragged', () => {
    expect(dragAndDrop(['a', '=note', 'Note'], { isNote: true }).canDrag).toBe(false)
  })

  it('leaves the thought it belongs to draggable and droppable', () => {
    expect(dragAndDrop(['a'], { isNote: false })).toEqual({ canDrag: true, canDrop: true })
  })
})
