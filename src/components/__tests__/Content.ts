import { act } from 'react'
import { importTextActionCreator as importText } from '../../actions/importText'
import { newThoughtActionCreator as newThought } from '../../actions/newThought'
import { toggleAbsoluteContextActionCreator as toggleAbsoluteContext } from '../../actions/toggleAbsoluteContext'
import { undoActionCreator as undo } from '../../actions/undo'
import { executeCommandWithMulticursor } from '../../commands'
import redoCommand from '../../commands/redo'
import * as selection from '../../device/selection'
import store from '../../stores/app'
import click from '../../test-helpers/click'
import createTestApp, { cleanupTestApp } from '../../test-helpers/createTestApp'
import dispatch from '../../test-helpers/dispatch'
import queryThoughtByText from '../../test-helpers/queries/queryThoughtByText'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'

beforeEach(createTestApp)
afterEach(cleanupTestApp)

it('render EmptyThoughtspace when there are no thoughts in the root context', async () => {
  expect(document.querySelector('[aria-label="empty-thoughtspace"]')).toBeTruthy()
})

it('do not render EmptyThoughtspace when there are thoughts in the root context', async () => {
  await dispatch(
    importText({
      text: `
      - a
      - b
      - =test
    `,
    }),
  )

  await act(vi.runOnlyPendingTimersAsync)

  expect(document.querySelector('[aria-label="empty-thoughtspace"]')).toBeNull()
})

it('render EmptyThoughtspace when there are only invisible thoughts in the root context', async () => {
  await dispatch(
    importText({
      text: `
      - =test
    `,
    }),
  )

  await act(vi.runOnlyPendingTimersAsync)

  expect(document.querySelector('[aria-label="empty-thoughtspace"]')).toBeTruthy()
})

// https://github.com/cybersemics/em/issues/5193
it('render the thoughts of the absolute context in place of the thoughts of the home context', async () => {
  await dispatch([
    newThought({ value: 'a' }),
    toggleAbsoluteContext(),
    newThought({ value: 'x' }),
    newThought({ value: 'y' }),
  ])

  await act(vi.runOnlyPendingTimersAsync)

  expect(await queryThoughtByText('x')).toBeTruthy()
  expect(await queryThoughtByText('y')).toBeTruthy()
  expect(await queryThoughtByText('a')).toBeNull()
})

// The text selector and its context menu must be dismissed along with the keyboard. Covered here rather than in the
// puppeteer suite because that browser collapses a touch selection on blur, so the test passes there with or without
// the fix. See cursor-and-caret.md → Testing.
// https://github.com/cybersemics/em/issues/4833
it('clicking empty space collapses the text selection without blurring the thought', async () => {
  await dispatch([importText({ text: '- Cybersemics Institute' }), setCursor(['Cybersemics Institute'])])

  await act(vi.runOnlyPendingTimersAsync)

  // select a word in the thought, as double tapping it does on mobile
  const editable = document.querySelector('[data-editable]') as HTMLElement
  act(() => {
    editable.focus()
  })
  act(() => {
    selection.setRange(editable, { start: 0, end: 'Cybersemics'.length })
  })
  expect(selection.text()).toBe('Cybersemics')

  await click('#content-wrapper')

  // the range is gone, so the context menu has nothing left to display
  expect(selection.isCollapsed()).toBe(true)
  // the thought keeps the caret, so the keyboard is not torn down in the same beat as the context menu
  expect(document.activeElement).toBe(editable)
})

it('clicking empty space closes the Redo chooser, as it closes the Command Center', async () => {
  await dispatch([
    importText({ text: '- a' }),
    setCursor(['a']),
    newThought({ value: 'b', insertNewSubthought: true }),
    undo(),
    newThought({ value: 'c', insertNewSubthought: true }),
    undo(),
  ])
  act(() => executeCommandWithMulticursor(redoCommand, { store, type: 'gesture' }))
  await act(vi.runOnlyPendingTimersAsync)
  expect(store.getState().showRedoChooser).toBe(true)

  await click('#content-wrapper')

  expect(store.getState().showRedoChooser).toBe(false)
})
