import { cleanup, render, screen } from '@testing-library/react'
import { motionValue } from 'motion/react'
import { act, createElement } from 'react'
import { Provider } from 'react-redux'
import { alertActionCreator as alert } from '../../actions/alert'
import store from '../../stores/app'
import dispatch from '../../test-helpers/dispatch'
import initStore from '../../test-helpers/initStore'
import Alert from '../Notifications/Alert'
import SheetFalloff from '../SheetFalloff'

beforeEach(initStore)
afterEach(cleanup)

// The Favorite command closes the Redo chooser and shows its alert at once, so the alert appears over a glow that is
// still fading out. See https://github.com/cybersemics/em/issues/6587.
it('draws the backdrop of an alert beneath the glow of a closing sheet until the glow has gone', async () => {
  const opacity = motionValue(1)
  render(
    createElement(Provider, {
      store,
      children: [
        createElement(Alert, { key: 'alert' }),
        createElement(SheetFalloff, { key: 'falloff', height: motionValue(300), opacity }),
      ],
    }),
  )

  // the sheet is already sliding away when the alert appears
  await act(async () => opacity.set(0.8))
  await act(() => dispatch(alert('Added "a" to favorites')))
  expect(screen.queryByTestId('notification-backdrop-behind-glow')).not.toBeNull()

  await act(async () => opacity.set(0.1))
  expect(screen.queryByTestId('notification-backdrop-behind-glow')).not.toBeNull()

  await act(async () => opacity.set(0))
  expect(screen.getByTestId('alert-content').textContent).toBe('Added "a" to favorites')
  expect(screen.queryByTestId('notification-backdrop-behind-glow')).toBeNull()
})
