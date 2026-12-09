import State from '../../@types/State'
import importText from '../../actions/importText'
import contextToPathOrThrow from '../../test-helpers/contextToPathOrThrow'
import head from '../../util/head'
import initialState from '../../util/initialState'
import noteCursorPath from '../noteCursorPath'

/** Imports the text and returns the state along with a function that gets a thought's path by context. */
const setup = (text: string) => {
  const state = importText(initialState(), { text })
  return { state, path: (context: string[]) => contextToPathOrThrow(state, context, 'noteCursorPath') }
}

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
    const { state, path } = setup(`
      - a
        - =note
          - Note
    `)
    expect(noteCursorPath(state, path(['a']))).toEqual(path(['a', '=note', 'Note']))
  })

  it("returns the =note for a note that reads another thought's children through =path", () => {
    const { state, path } = setup(`
      - a
        - =note
          - =path
            - b
        - b
          - Note
    `)
    expect(noteCursorPath(state, path(['a']))).toEqual(path(['a', '=note']))
  })

  it("returns the parent's =children/=note, appended to the thought, for an inherited note", () => {
    const { state, path } = setup(`
      - p
        - =children
          - =note
            - Shared
        - a
    `)
    const noteId = head(path(['p', '=children', '=note']))
    expect(noteCursorPath(state, path(['p', 'a']))).toEqual([...path(['p', 'a']), noteId])
  })

  it("returns the thought's own note rather than an inherited one", () => {
    const { state, path } = setup(`
      - p
        - =children
          - =note
            - Shared
        - a
          - =note
            - Own
    `)
    expect(noteCursorPath(state, path(['p', 'a']))).toEqual(path(['p', 'a', '=note', 'Own']))
  })

  it('returns null for an own =note with no text, even when the parent has a =children/=note', () => {
    const { state, path } = setup(`
      - p
        - =children
          - =note
            - Shared
        - a
          - =note
    `)
    expect(noteCursorPath(state, path(['p', 'a']))).toBeNull()
  })

  it('returns null for a thought without a note', () => {
    const { state, path } = setup(`
      - a
        - b
    `)
    expect(noteCursorPath(state, path(['a']))).toBeNull()
  })

  // Until a =note's children have been pulled, it cannot be told whether it holds text or a =path, so it is treated as
  // no note at all, as resolveNoteKey treats it. The note is shown once the pull queue loads it.
  it('returns null while the =note is pending, even if its text has already been loaded', () => {
    const { state } = setup(`
      - a
        - =note
          - Note
    `)
    const statePending = markPending(state, ['a', '=note'])
    expect(noteCursorPath(statePending, contextToPathOrThrow(statePending, ['a'], 'noteCursorPath'))).toBeNull()
  })
})
