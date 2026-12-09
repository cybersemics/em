import { act } from 'react'
import { importTextActionCreator as importText } from '../../actions/importText'
import { toggleNoteActionCreator as toggleNote } from '../../actions/toggleNote'
import { HOME_TOKEN } from '../../constants'
import exportContext from '../../selectors/exportContext'
import store from '../../stores/app'
import click from '../../test-helpers/click'
import createTestApp, { cleanupTestApp } from '../../test-helpers/createTestApp'
import dispatch from '../../test-helpers/dispatch'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'

beforeEach(createTestApp)
afterEach(cleanupTestApp)

// https://github.com/cybersemics/em/issues/5491
it('sets the bullet style of the list of the thought whose note has the caret', async () => {
  await dispatch([
    importText({
      text: `
        - p
          - a
            - =note
              - Note
          - b
      `,
    }),
    setCursor(['p', 'a']),
    toggleNote(),
  ])
  await act(vi.runOnlyPendingTimersAsync)

  await click('[data-testid="toolbar-icon"][aria-label="Bullet Style"]')
  await click('[aria-label="bullet style options"] [aria-label="Numbers"]')
  await act(vi.runAllTimersAsync)

  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - p
    - =children
      - =bullet
        - Ordered
    - a
      - =note
        - Note
    - b`)
})
