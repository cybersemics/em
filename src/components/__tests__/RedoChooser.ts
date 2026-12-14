import { fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { act } from 'react'
import { importTextActionCreator as importText } from '../../actions/importText'
import { newThoughtActionCreator as newThought } from '../../actions/newThought'
import { undoActionCreator as undo } from '../../actions/undo'
import { isMac } from '../../browser'
import { HOME_TOKEN } from '../../constants'
import { exportContext } from '../../selectors/exportContext'
import store from '../../stores/app'
import createTestApp, { cleanupTestApp } from '../../test-helpers/createTestApp'
import dispatch from '../../test-helpers/dispatch'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'

beforeEach(createTestApp)
afterEach(cleanupTestApp)

it('Redo at a fork lists the branches newest first, and Enter redoes the highlighted one', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  await dispatch([
    importText({
      text: `
        - a`,
    }),
    setCursor(['a']),
    newThought({ value: 'b', insertNewSubthought: true }),
    undo(),
  ])
  act(() => vi.advanceTimersByTime(60_000))
  await dispatch([newThought({ value: 'c', insertNewSubthought: true }), undo()])

  act(() => {
    fireEvent.keyDown(window, { key: 'z', shiftKey: true, [isMac ? 'metaKey' : 'ctrlKey']: true })
  })

  const options = await screen.findAllByRole('option')
  expect(options.map(option => option.getAttribute('aria-label'))).toEqual(['c', 'b'])

  await user.keyboard('{ArrowDown}{Enter}')
  await act(vi.runOnlyPendingTimersAsync)

  expect(screen.queryByRole('listbox')).toBeNull()
  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a
    - b`)
})

it('Escape closes the chooser without redoing anything', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  await dispatch([
    importText({
      text: `
        - a`,
    }),
    setCursor(['a']),
    newThought({ value: 'b', insertNewSubthought: true }),
    undo(),
  ])
  act(() => vi.advanceTimersByTime(60_000))
  await dispatch([newThought({ value: 'c', insertNewSubthought: true }), undo()])

  act(() => {
    fireEvent.keyDown(window, { key: 'z', shiftKey: true, [isMac ? 'metaKey' : 'ctrlKey']: true })
  })
  await screen.findByRole('listbox')

  await user.keyboard('{Escape}')
  await act(vi.runOnlyPendingTimersAsync)

  expect(screen.queryByRole('listbox')).toBeNull()
  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a`)
  // Escape reached only the chooser: the cursor was not cleared by the app's Escape handling
  expect(store.getState().cursor).not.toBeNull()
})
