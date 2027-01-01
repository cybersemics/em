import importText from '../../actions/importText'
import contextToPathOrThrow from '../../test-helpers/contextToPathOrThrow'
import initialState from '../../util/initialState'
import noteValue from '../noteValue'

it("returns the text of the thought's own note", () => {
  const state = importText(initialState(), {
    text: `
      - Reify
        - =note
          - Bind thoughts
        - Names`,
  })

  const path = contextToPathOrThrow(state, ['Reify'], 'noteValue')
  expect(noteValue(state, path)).toBe('Bind thoughts')
})

it('does not interpret a formatted attribute name as a literal note', () => {
  const state = importText(initialState(), {
    text: `
      - Reify
        - <b>=note</b>
          - Unrelated`,
  })

  const path = contextToPathOrThrow(state, ['Reify'], 'noteValue')
  expect(noteValue(state, path)).toBeNull()
})
