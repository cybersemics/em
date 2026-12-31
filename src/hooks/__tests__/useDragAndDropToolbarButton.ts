import { renderHook } from '@testing-library/react'
import CommandId from '../../@types/CommandId'
import Path from '../../@types/Path'
import { importTextActionCreator as importText } from '../../actions/importText'
import { redoActionCreator as redo } from '../../actions/redo'
import { undoActionCreator as undo } from '../../actions/undo'
import { commandById } from '../../commands'
import { EM_TOKEN } from '../../constants'
import findDescendant from '../../selectors/findDescendant'
import store from '../../stores/app'
import initStore from '../../test-helpers/initStore'
import useDragAndDropToolbarButton from '../useDragAndDropToolbarButton'

const dropCallbacks = vi.hoisted(() => [] as ((item: unknown, monitor: unknown) => void)[])

vi.mock('react-dnd', async importOriginal => {
  const actual = await importOriginal<typeof import('react-dnd')>()

  return {
    ...actual,
    useDrag: () => [{ isDragging: false }, vi.fn(), vi.fn()],
    useDrop: ({ drop }: { drop: (item: unknown, monitor: unknown) => void }) => {
      dropCallbacks.push(drop)
      return [{ isHovering: false }, vi.fn()]
    },
  }
})

beforeEach(async () => {
  await initStore()
  dropCallbacks.length = 0
})

// https://github.com/cybersemics/em/issues/4609
it.each<[string, CommandId]>([
  ['adding', 'splitSentences'],
  ['moving', 'redo'],
])('names %s a button in the undo and redo alerts', (_, commandId) => {
  store.dispatch(
    importText({
      path: [EM_TOKEN, findDescendant(store.getState(), EM_TOKEN, ['Settings'])!] as Path,
      text: `
        - Toolbar
          - undo
          - redo
          - indent
      `,
      preventSetCursor: true,
    }),
  )
  renderHook(() => useDragAndDropToolbarButton({ commandId: 'undo', customize: true }))

  const item = { command: commandById(commandId) }
  dropCallbacks[0](item, { didDrop: () => false, isOver: () => true, getItem: () => item })

  store.dispatch(undo())
  expect(store.getState().alert?.value).toBe('Undo: Customize Toolbar')

  store.dispatch(redo())
  expect(store.getState().alert?.value).toBe('Redo: Customize Toolbar')
})
