import { renderHook } from '@testing-library/react'
import { PropsWithChildren, createElement } from 'react'
import { Provider } from 'react-redux'
import DragThoughtItem from '../../@types/DragThoughtItem'
import DragThoughtZone from '../../@types/DragThoughtZone'
import Path from '../../@types/Path'
import SimplePath from '../../@types/SimplePath'
import { importTextActionCreator as importText } from '../../actions/importText'
import { longPressActionCreator as longPress } from '../../actions/longPress'
import { LongPressState } from '../../constants'
import contextToPath from '../../selectors/contextToPath'
import store from '../../stores/app'
import dispatch from '../../test-helpers/dispatch'
import initStore from '../../test-helpers/initStore'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import useDragAndDropSubThought from '../useDragAndDropSubThought'

type CanDrop = (item: unknown, monitor: unknown) => boolean

const canDropCallbacks = vi.hoisted(() => [] as CanDrop[])

vi.mock('react-dnd', async importOriginal => {
  const actual = await importOriginal<typeof import('react-dnd')>()

  return {
    ...actual,
    useDrop: ({ canDrop }: { canDrop: CanDrop }) => {
      canDropCallbacks.push(canDrop)
      return [{ canDropThought: false, isDeepHovering: false, isHovering: false, isOver: false }, vi.fn()]
    },
  }
})

/** Provides the Redux store to the hook under test. */
const wrapper = ({ children }: PropsWithChildren) => createElement(Provider, { store, children })

/** Returns true if x can be dropped at the end of the given context's subthoughts. */
const canDropInto = (context: string[]): boolean => {
  canDropCallbacks.length = 0
  const path = contextToPath(store.getState(), context) as Path
  renderHook(() => useDragAndDropSubThought({ path }), { wrapper })

  const pathX = contextToPath(store.getState(), ['x']) as SimplePath
  const item: DragThoughtItem = { path: pathX, simplePath: pathX, zone: DragThoughtZone.Thoughts }
  const monitor = { getItem: () => [item] }
  return canDropCallbacks[canDropCallbacks.length - 1](item, monitor)
}

beforeEach(async () => {
  await initStore()
  await dispatch([
    importText({
      text: `
        - x
        - a
          - b
            - c
              - d
                - =note
                  - Note
                - e
      `,
    }),
  ])
})

// With the cursor on d, which has children, autofocus shows c and hides b and above. A drop into c is a drop into a
// visible context, and a drop into b is a drop into the closest hidden parent, both of which are allowed.
describe.each([
  ['the cursor is on the thought', ['a', 'b', 'c', 'd']],
  ['the caret is in its note', ['a', 'b', 'c', 'd', '=note', 'Note']],
])('when %s', (_description, cursor) => {
  beforeEach(async () => {
    await dispatch([setCursor(cursor), longPress({ value: LongPressState.DragInProgress })])
  })

  it('allows a drop into a visible context', () => {
    expect(canDropInto(['a', 'b', 'c'])).toBe(true)
  })

  it('allows a drop into the closest hidden parent', () => {
    expect(canDropInto(['a', 'b'])).toBe(true)
  })

  it('does not allow a drop into a context hidden further up', () => {
    expect(canDropInto(['a'])).toBe(false)
  })
})
