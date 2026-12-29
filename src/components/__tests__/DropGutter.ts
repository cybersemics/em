import { render, screen } from '@testing-library/react'
import { Fragment, createElement } from 'react'
import { Provider } from 'react-redux'
import DragThoughtZone from '../../@types/DragThoughtZone'
import SimplePath from '../../@types/SimplePath'
import { importTextActionCreator as importText } from '../../actions/importText'
import { longPressActionCreator as longPress } from '../../actions/longPress'
import { LongPressState } from '../../constants'
import contextToPath from '../../selectors/contextToPath'
import store from '../../stores/app'
import viewportStore from '../../stores/viewportStore'
import dispatch from '../../test-helpers/dispatch'
import initStore from '../../test-helpers/initStore'
import DropGutter from '../DropGutter'
import Alert from '../Notifications/Alert'

// jsdom cannot drive react-dnd's hover detection, so useDrop reports a hover over the DropGutter from a favorite.
vi.mock('react-dnd', async importOriginal => {
  const actual = await importOriginal<typeof import('react-dnd')>()
  return {
    ...actual,
    useDrop: () => [{ isDragInProgress: true, zone: 'Favorites', isHovering: true }, vi.fn()],
  }
})

beforeEach(() => {
  viewportStore.update({ innerWidth: window.innerWidth })
  return initStore()
})

it('shows the whole dragged thought in the hover alert on a wide screen, with its markup stripped', async () => {
  viewportStore.update({ innerWidth: 1920 })
  // Longer than the ellipsize default, but the message fits the 28rem alert beside the toolbar.
  const value = '<b>Longer</b> than sixteen'
  await dispatch(importText({ text: `- ${value}` }))
  const simplePath = contextToPath(store.getState(), [value]) as SimplePath
  await dispatch(
    longPress({
      value: LongPressState.DragInProgress,
      draggingThoughts: [simplePath],
      sourceZone: DragThoughtZone.Favorites,
    }),
  )

  render(
    createElement(Provider, {
      store,
      children: createElement(Fragment, null, createElement(DropGutter), createElement(Alert)),
    }),
  )

  expect(screen.getByTestId('alert-content').textContent).toBe('Drop to remove Longer than sixteen from favorites')
})
