import { fireEvent, screen } from '@testing-library/react'
import { act } from 'react'
import { importTextActionCreator as importText } from '../../actions/importText'
import { showFindBarActionCreator as showFindBar } from '../../actions/showFindBar'
import createTestApp, { cleanupTestApp } from '../../test-helpers/createTestApp'
import dispatch from '../../test-helpers/dispatch'

beforeEach(createTestApp)
afterEach(cleanupTestApp)

// A note on main is not an editable thought, so the find bar does not search it.
// Parity with main for the first #5491 PR. Remove when notes become first-class in search (#5491).
it('does not match the text of a note', async () => {
  await dispatch([
    importText({
      text: `
        - a
          - =note
            - banana bread
        - banana split
      `,
    }),
    showFindBar({ value: true }),
  ])
  await act(vi.runOnlyPendingTimersAsync)

  await act(async () => {
    fireEvent.change(screen.getByRole('textbox', { name: 'Find' }), { target: { value: 'banana' } })
  })
  await act(vi.runOnlyPendingTimersAsync)

  expect(screen.getByRole('status').textContent).toBe('1 of 1')
})
