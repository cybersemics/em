import State from '../../@types/State'
import importText from '../../actions/importText'
import contextToPathOrThrow from '../../test-helpers/contextToPathOrThrow'
import head from '../../util/head'
import initialState from '../../util/initialState'
import noteCursorPath from '../noteCursorPath'

/** Returns the state with the thought at the given context marked as pending, as if its children had not been pulled yet. */
const markPending = (state: State, context: string[]): State => {
  const id = head(contextToPathOrThrow(state, context, 'markPending'))
  return {
    ...state,
    thoughts: {
      ...state.thoughts,
      thoughtIndex: { ...state.thoughts.thoughtIndex, [id]: { ...state.thoughts.thoughtIndex[id], pending: true } },
    },
  }
}

describe('noteCursorPath', () => {
  it('returns the note text for a literal note', () => {
    const state = importText(initialState(), {
      text: `
        - a
          - =note
            - Note
      `,
    })
    expect(noteCursorPath(state, contextToPathOrThrow(state, ['a'], 'noteCursorPath'))).toEqual(
      contextToPathOrThrow(state, ['a', '=note', 'Note'], 'noteCursorPath'),
    )
  })

  it("returns the =note for a note that reads another thought's children through =path", () => {
    const state = importText(initialState(), {
      text: `
        - a
          - =note
            - =path
              - b
          - b
            - Note
      `,
    })
    expect(noteCursorPath(state, contextToPathOrThrow(state, ['a'], 'noteCursorPath'))).toEqual(
      contextToPathOrThrow(state, ['a', '=note'], 'noteCursorPath'),
    )
  })

  it('returns null for a =note with no text', () => {
    const state = importText(initialState(), {
      text: `
        - a
          - =note
      `,
    })
    expect(noteCursorPath(state, contextToPathOrThrow(state, ['a'], 'noteCursorPath'))).toBeNull()
  })

  it('returns null for a thought without a note', () => {
    const state = importText(initialState(), {
      text: `
        - a
          - b
      `,
    })
    expect(noteCursorPath(state, contextToPathOrThrow(state, ['a'], 'noteCursorPath'))).toBeNull()
  })

  // Until a =note's children have been pulled, it cannot be told whether it holds text or a =path, so it is treated as
  // no note at all, as resolveNoteKey treats it. The note is shown once the pull queue loads it.
  it('returns null while the =note is pending, even if its text has already been loaded', () => {
    const state = importText(initialState(), {
      text: `
        - a
          - =note
            - Note
      `,
    })
    const statePending = markPending(state, ['a', '=note'])
    expect(noteCursorPath(statePending, contextToPathOrThrow(statePending, ['a'], 'noteCursorPath'))).toBeNull()
  })
})
