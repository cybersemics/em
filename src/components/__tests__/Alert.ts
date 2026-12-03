import { render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { Provider } from 'react-redux'
import { alertActionCreator as alert } from '../../actions/alert'
import store from '../../stores/app'
import dispatch from '../../test-helpers/dispatch'
import initStore from '../../test-helpers/initStore'
import alertMessage from '../../util/alertMessage'
import Alert from '../Alert'

beforeEach(initStore)

it('renders a message with a thought on a single line that can shrink the thought', async () => {
  await dispatch(alert(alertMessage`Removed "${{ thought: 'a' }}" from favorites`))
  render(createElement(Provider, { store, children: createElement(Alert) }))

  const content = screen.getByTestId('alert-content')
  expect(content.textContent).toBe('Removed "a" from favorites')
  expect(content.querySelector('[data-alert-line]')).not.toBeNull()
})

it('renders a message with no thought as plain text, so it can wrap', async () => {
  await dispatch(alert(alertMessage`Copied ${'12 thoughts'} to the clipboard`))
  render(createElement(Provider, { store, children: createElement(Alert) }))

  const content = screen.getByTestId('alert-content')
  expect(content.textContent).toBe('Copied 12 thoughts to the clipboard')
  expect(content.querySelector('[data-alert-line]')).toBeNull()
})
