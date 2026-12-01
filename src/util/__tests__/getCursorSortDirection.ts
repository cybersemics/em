import { importTextActionCreator as importText } from '../../actions/importText'
import store from '../../stores/app'
import createTestApp, { cleanupTestApp } from '../../test-helpers/createTestApp'
import dispatch from '../../test-helpers/dispatch'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import getCursorSortDirection from '../getCursorSortDirection'

beforeEach(createTestApp)
afterEach(cleanupTestApp)

describe('getCursorSortDirection', () => {
  beforeEach(async () => {
    await dispatch([
      importText({
        text: `
          - a
            - =sort
              - Alphabetical
                - Desc
            - b
              - =note
                - Note
        `,
      }),
    ])
  })

  it('returns the sort direction of the context the cursor is in', async () => {
    await dispatch([setCursor(['a', 'b'])])
    expect(getCursorSortDirection(store.getState())).toBe('Desc')
  })

  it('returns the sort direction of the context of the thought whose note has the caret', async () => {
    await dispatch([setCursor(['a', 'b', '=note', 'Note'])])
    expect(getCursorSortDirection(store.getState())).toBe('Desc')
  })
})
