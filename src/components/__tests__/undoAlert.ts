import { fireEvent, screen } from '@testing-library/dom'
import { act } from 'react'
import { importTextActionCreator as importText } from '../../actions/importText'
import * as selection from '../../device/selection'
import click from '../../test-helpers/click'
import createTestApp, { cleanupTestApp } from '../../test-helpers/createTestApp'
import dispatch from '../../test-helpers/dispatch'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'

beforeEach(createTestApp)
afterEach(cleanupTestApp)

/** Presses the undo or redo keyboard shortcut. */
const pressUndo = async ({ shiftKey }: { shiftKey?: boolean } = {}) => {
  await act(async () => {
    fireEvent.keyDown(document, { key: 'z', metaKey: true, shiftKey })
  })
}

// https://github.com/cybersemics/em/issues/6624
it.each([
  ['Letter Case', 'letter case swatches', 'UpperCase'],
  ['Text Color', 'text color swatches', 'blue'],
  ['Bullet Style', 'bullet style options', 'Numbers'],
])('names the %s picker in the undo and redo alerts', async (label, options, option) => {
  await dispatch([importText({ text: '- a\n- b' }), setCursor(['b'])])
  await act(vi.runOnlyPendingTimersAsync)

  await click(`[data-testid="toolbar-icon"][aria-label="${label}"]`)
  await click(`[aria-label="${options}"] [aria-label="${option}"]`)
  await act(vi.runOnlyPendingTimersAsync)

  await pressUndo()
  expect(screen.getByTestId('alert-content').textContent).toBe(`Undo: ${label}`)

  await pressUndo({ shiftKey: true })
  expect(screen.getByTestId('alert-content').textContent).toBe(`Redo: ${label}`)
})

// https://github.com/cybersemics/em/issues/6624
it('names splitting a thought with Enter in the undo and redo alerts', async () => {
  await dispatch([importText({ text: '- ab' }), setCursor(['ab'])])
  await act(vi.runOnlyPendingTimersAsync)

  const editable = screen.getByLabelText(/^editable-/)
  await act(async () => editable.focus())
  // Placed after the focus has rendered, since focusing the thought sets the caret.
  selection.set(editable, { offset: 1 })
  await act(async () => {
    fireEvent.keyDown(editable, { key: 'Enter' })
    await vi.runOnlyPendingTimersAsync()
  })
  expect(screen.getAllByLabelText(/^editable-/).map(el => el.textContent)).toEqual(['a', 'b'])

  await pressUndo()
  expect(screen.getByTestId('alert-content').textContent).toBe('Undo: Split Thought')

  await pressUndo({ shiftKey: true })
  expect(screen.getByTestId('alert-content').textContent).toBe('Redo: Split Thought')
})
