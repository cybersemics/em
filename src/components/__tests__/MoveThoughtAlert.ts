import { render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { Provider } from 'react-redux'
import { alertActionCreator as alert } from '../../actions/alert'
import { importTextActionCreator as importText } from '../../actions/importText'
import store from '../../stores/app'
import viewportStore from '../../stores/viewportStore'
import contextToPathOrThrow from '../../test-helpers/contextToPathOrThrow'
import dispatch from '../../test-helpers/dispatch'
import initStore from '../../test-helpers/initStore'
import MoveThoughtAlert from '../MoveThoughtAlert'
import Alert from '../Notifications/Alert'

beforeEach(() => {
  viewportStore.update({ innerWidth: window.innerWidth })
  return initStore()
})

it('keeps both thoughts whole when they fit the budget, with the destination as a link', async () => {
  viewportStore.update({ innerWidth: 1920 })
  await dispatch(
    importText({
      text: `
        - a destination far longer than sixteen characters
      `,
    }),
  )
  const toPath = contextToPathOrThrow(
    store.getState(),
    ['a destination far longer than sixteen characters'],
    'MoveThoughtAlert test',
  )

  await dispatch(
    alert(() =>
      createElement(MoveThoughtAlert, { from: 'a moved thought far longer than sixteen characters', toPath }),
    ),
  )
  render(createElement(Provider, { store, children: createElement(Alert) }))

  const content = screen.getByTestId('alert-content')
  expect(content.textContent).toBe(
    '"a moved thought far longer than sixteen characters" moved to "a destination far longer than sixteen characters".',
  )
  expect(content.querySelector('[data-thought-link]')?.textContent).toBe(
    'a destination far longer than sixteen characters',
  )
})
