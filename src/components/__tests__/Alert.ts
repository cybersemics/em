import { render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { Provider } from 'react-redux'
import { alertActionCreator as alert } from '../../actions/alert'
import store from '../../stores/app'
import viewportStore from '../../stores/viewportStore'
import dispatch from '../../test-helpers/dispatch'
import initStore from '../../test-helpers/initStore'
import alertMessage from '../../util/alertMessage'
import getAlertCharLimit from '../../util/getAlertCharLimit'
import Alert from '../Alert'

const parent = 'Plan for the family reunion weekend at the lake house in late August'
const child = 'Book a larger table at the seafood restaurant near the marina for Saturday dinner'

beforeEach(() => {
  viewportStore.update({ innerWidth: window.innerWidth })
  return initStore()
})

/** Renders the alert for a message whose two thoughts are the long parent and child above. */
const renderTwoThoughtAlert = async () => {
  await dispatch(
    alert(alertMessage`"${{ thought: parent }}" is read-only so "${{ thought: child }}" may not be indented.`),
  )
  render(createElement(Provider, { store, children: createElement(Alert) }))
}

it('shows a short thought in full', async () => {
  await dispatch(alert(alertMessage`Removed "${{ thought: 'a' }}" from favorites`))
  render(createElement(Provider, { store, children: createElement(Alert) }))

  expect(screen.getByTestId('alert-content').textContent).toBe('Removed "a" from favorites')
})

it('renders a message with no thought as its text', async () => {
  await dispatch(alert(alertMessage`Copied ${'12 thoughts'} to the clipboard`))
  render(createElement(Provider, { store, children: createElement(Alert) }))

  expect(screen.getByTestId('alert-content').textContent).toBe('Copied 12 thoughts to the clipboard')
})

it('cuts long thoughts to the ellipsize default on a phone', async () => {
  viewportStore.update({ innerWidth: 375 })
  await renderTwoThoughtAlert()

  expect(screen.getByTestId('alert-content').textContent).toBe(
    '"Plan for the f..." is read-only so "Book a larger ..." may not be indented.',
  )
})

it('cuts every long thought to the same longer budget on a wide screen', async () => {
  viewportStore.update({ innerWidth: 1280 })
  await renderTwoThoughtAlert()

  const charLimit = getAlertCharLimit({ innerWidth: 1280, fontSize: store.getState().fontSize })
  const thoughts = screen.getAllByTestId('alert-thought').map(thought => thought.textContent)
  expect(charLimit).toBeGreaterThan(16)
  expect(thoughts).toEqual([parent.slice(0, charLimit - 2) + '...', child.slice(0, charLimit - 2) + '...'])
})
