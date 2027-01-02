import { cleanup, render, screen } from '@testing-library/react'
import { act, createElement } from 'react'
import { Provider } from 'react-redux'
import { alertActionCreator as alert } from '../../actions/alert'
import { AlertType } from '../../constants'
import store from '../../stores/app'
import dispatch from '../../test-helpers/dispatch'
import initStore from '../../test-helpers/initStore'
import durations from '../../util/durations'
import Alert from '../Notifications/Alert'

beforeEach(initStore)
afterEach(cleanup)

// https://github.com/cybersemics/em/issues/3962
it('fades out the multicursor alert before the alert that replaces it is shown', async () => {
  await dispatch(
    alert('2 thoughts selected', { alertType: AlertType.MulticursorActive, clearDelay: null, userCanDismiss: false }),
  )
  render(createElement(Provider, { store, children: createElement(Alert) }))

  await act(() => dispatch(alert('Added 2 thoughts to favorites.')))
  expect(screen.getByTestId('alert-content').textContent).toBe('2 thoughts selected')

  await act(() => vi.advanceTimersByTimeAsync(durations.get('fast')))
  expect(screen.getByTestId('alert-content').textContent).toBe('Added 2 thoughts to favorites.')
})

it('updates the number of selected thoughts without a fade', async () => {
  await dispatch(
    alert('1 thought selected', { alertType: AlertType.MulticursorActive, clearDelay: null, userCanDismiss: false }),
  )
  render(createElement(Provider, { store, children: createElement(Alert) }))

  await act(() =>
    dispatch(
      alert('2 thoughts selected', { alertType: AlertType.MulticursorActive, clearDelay: null, userCanDismiss: false }),
    ),
  )
  expect(screen.getByTestId('alert-content').textContent).toBe('2 thoughts selected')
})
