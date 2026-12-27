import { fireEvent, render, screen } from '@testing-library/react'
import { FC, act, createElement } from 'react'
import { DndProvider, useDrag } from 'react-dnd'
import { HTML5Backend } from 'react-dnd-html5-backend'
import { Provider } from 'react-redux'
import Context from '../../@types/Context'
import DragAndDropType from '../../@types/DragAndDropType'
import DragThoughtItem from '../../@types/DragThoughtItem'
import DragThoughtZone from '../../@types/DragThoughtZone'
import { importTextActionCreator as importText } from '../../actions/importText'
import { longPressActionCreator as longPress } from '../../actions/longPress'
import { redoActionCreator as redo } from '../../actions/redo'
import { undoActionCreator as undo } from '../../actions/undo'
import { HOME_TOKEN, LongPressState } from '../../constants'
import contextToPath from '../../selectors/contextToPath'
import exportContext from '../../selectors/exportContext'
import simplifyPath from '../../selectors/simplifyPath'
import store from '../../stores/app'
import dispatch from '../../test-helpers/dispatch'
import initStore from '../../test-helpers/initStore'
import dndRef from '../../util/dndRef'
import DropGutter from '../DropGutter'

beforeEach(initStore)

/** A drag source that carries the given thoughts, standing in for the dragged thought in the outline. */
const DragSource: FC<{ items: DragThoughtItem[] }> = ({ items }) => {
  const [, dragSource] = useDrag({ type: DragAndDropType.Thought, item: () => items })
  return createElement('div', { ref: dndRef(dragSource), 'data-testid': 'drag-source' })
}

/** Drags the thoughts in the given contexts over the DropGutter without releasing. */
const dragToDropGutter = async (contexts: Context[], zone: DragThoughtZone = DragThoughtZone.Thoughts) => {
  const state = store.getState()
  const items = contexts.map((context): DragThoughtItem => {
    const path = contextToPath(state, context)
    if (!path) throw new Error(`Expected ${context.join('/')} to exist.`)
    return { path, simplePath: simplifyPath(state, path), zone }
  })
  await dispatch(
    longPress({
      value: LongPressState.DragInProgress,
      draggingThoughts: items.map(({ simplePath }) => simplePath),
      sourceZone: zone,
    }),
  )
  render(
    createElement(
      DndProvider,
      { backend: HTML5Backend },
      createElement(Provider, {
        store,
        children: [createElement(DragSource, { key: 'source', items }), createElement(DropGutter, { key: 'gutter' })],
      }),
    ),
  )
  fireEvent.dragStart(screen.getByTestId('drag-source'))
  await act(vi.runOnlyPendingTimersAsync)
  fireEvent.dragEnter(screen.getByTestId('drop-gutter'))
  fireEvent.dragOver(screen.getByTestId('drop-gutter'))
  await act(vi.runOnlyPendingTimersAsync)
}

/** Releases the dragged thoughts on the DropGutter. */
const drop = () => {
  fireEvent.drop(screen.getByTestId('drop-gutter'))
}

// https://github.com/cybersemics/em/issues/6390
describe('alert', () => {
  it('says that a single thought will be archived, then that it was archived', async () => {
    await dispatch(importText({ text: '- a\n- b' }))

    await dragToDropGutter([['a']])
    expect(store.getState().alert?.value).toBe('Drop to archive "a"')

    drop()
    expect(store.getState().alert?.value).toBe('Archived "a"')
  })

  it('counts several thoughts, and undo names the same action', async () => {
    await dispatch(importText({ text: '- a\n- b\n- c' }))

    await dragToDropGutter([['a'], ['b']])
    expect(store.getState().alert?.value).toBe('Drop to archive 2 thoughts')

    drop()
    expect(store.getState().alert?.value).toBe('Archived 2 thoughts')

    await dispatch(undo())
    expect(store.getState().alert?.value).toBe('Undo: Archived 2 Thoughts')
  })

  it('names an empty thought as "Empty thought"', async () => {
    await dispatch(importText({ text: `- ${''}\n  - a\n- b` }))

    await dragToDropGutter([['']])
    expect(store.getState().alert?.value).toBe('Drop to archive "Empty thought"')

    drop()
    expect(store.getState().alert?.value).toBe('Archived "Empty thought"')
  })

  it('does not say archived when an already archived thought is permanently deleted', async () => {
    await dispatch(importText({ text: '- a\n- =archive\n  - x' }))

    await dragToDropGutter([['=archive', 'x']])
    expect(store.getState().alert?.value).toBe('Drop to delete "x"')

    drop()
    expect(store.getState().alert?.value).toBe('Deleted 1 thought.')
  })

  it('describes permanent deletion when redoing a drop of archived thoughts', async () => {
    await dispatch(importText({ text: '- =archive\n  - Plan\n  - Draft\n- Keep' }))

    await dragToDropGutter([
      ['=archive', 'Plan'],
      ['=archive', 'Draft'],
    ])
    drop()
    expect(store.getState().alert?.value).toBe('Deleted 2 thoughts.')

    await dispatch(undo())
    await dispatch(redo())
    expect(store.getState().alert?.value).toBe('Redo: Deleted 2 Thoughts')
  })

  it('names a dropped thought merged into an existing archive entry', async () => {
    await dispatch(importText({ text: '- Plan\n  - new\n- Keep\n- =archive\n  - Plan\n    - old' }))

    await dragToDropGutter([['Plan']])
    drop()

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Keep
  - =archive
    - Plan
      - old
      - new`)
    expect(store.getState().alert?.value).toBe('Archived "Plan"')
  })

  it('still says removed when thoughts are dragged from favorites', async () => {
    await dispatch(importText({ text: '- a\n  - =favorite\n    - true\n- b' }))

    await dragToDropGutter([['a']], DragThoughtZone.Favorites)
    expect(store.getState().alert?.value).toBe('Drop to remove a from favorites')

    drop()
    expect(store.getState().alert?.value).toBe('Removed 1 thought from favorites')
  })
})
