import State from '../../@types/State'
import TreeThought from '../../@types/TreeThought'
import { importText } from '../../actions'
import setCursorReducer from '../../actions/setCursor'
import { HOME_PATH } from '../../constants'
import contextToPathOrThrow from '../../test-helpers/contextToPathOrThrow'
import setCursor from '../../test-helpers/setCursorFirstMatch'
import appendToPath from '../../util/appendToPath'
import head from '../../util/head'
import initialState from '../../util/initialState'
import reducerFlow from '../../util/reducerFlow'
import * as getChildren from '../getChildren'
import getThoughtById from '../getThoughtById'
import linearizeTree from '../linearizeTree'

afterEach(vi.restoreAllMocks)

it('reads cursor children once to calculate autofocus for a traversal', () => {
  const state = reducerFlow([importText({ text: '- a\n  - b\n  - c' }), setCursor(['a'])])(initialState())
  const path = contextToPathOrThrow(state, ['a'], 'linearizeTree')
  const hasChildren = vi.spyOn(getChildren, 'hasChildren')

  const tree = linearizeTree(state, { basePath: path, depth: 0, indexDescendant: 0 })

  expect(tree.map(node => node.autofocus)).toEqual(['show', 'show'])
  expect(hasChildren.mock.calls.filter(([, id]) => id === path[0])).toHaveLength(1)
})

describe('cursor in a note', () => {
  /** Returns the values of the thoughts in the tree that are the cursor, and of those below the cursor. */
  const cursorNodes = (text: string, setCursorReducer: (state: State) => State) => {
    const state = reducerFlow([importText({ text }), setCursorReducer])(initialState())
    const tree = linearizeTree(state, { basePath: HOME_PATH, depth: 0, indexDescendant: 0 })
    /** Returns the value of a node's thought. */
    const value = (node: TreeThought) => getThoughtById(state, node.thoughtId)?.value
    return {
      cursor: tree.filter(node => node.isCursor).map(value),
      belowCursor: tree.filter(node => node.belowCursor && !node.isCursor).map(value),
    }
  }

  it('is the note row for a literal note', () => {
    const { cursor, belowCursor } = cursorNodes(
      `
      - a
        - =note
          - Note
      - c
    `,
      setCursor(['a', '=note', 'Note']),
    )
    expect(cursor).toEqual(['Note'])
    expect(belowCursor).toEqual(['c'])
  })

  // A path-based note is rendered by the Note component within its thought's row, so that row is the cursor.
  it('is the row of the thought for a path-based note', () => {
    const { cursor, belowCursor } = cursorNodes(
      `
      - a
        - =note
          - =path
            - b
        - b
          - Note
      - c
    `,
      setCursor(['a', '=note']),
    )
    expect(cursor).toEqual(['a'])
    expect(belowCursor).toContain('c')
  })

  // An inherited note is rendered by the Note component within each child's row, so the child's row is the cursor.
  it('is the row of the thought for a note inherited from =children/=note', () => {
    const { cursor, belowCursor } = cursorNodes(
      `
      - p
        - =children
          - =note
            - Shared
        - a
        - d
    `,
      state => {
        const noteId = head(contextToPathOrThrow(state, ['p', '=children', '=note'], 'linearizeTree'))
        const path = appendToPath(contextToPathOrThrow(state, ['p', 'a'], 'linearizeTree'), noteId)
        return setCursorReducer(state, { path })
      },
    )
    expect(cursor).toEqual(['a'])
    expect(belowCursor).toEqual(['d'])
  })
})

// https://github.com/cybersemics/em/issues/5491
it('gives the note row a key of its own when the text of the note is also shown as a thought', () => {
  // With the cursor in a descendant of a note, =note and its text are rendered as thoughts, as well as the note row.
  const state = reducerFlow([
    importText({
      text: `
      - a
        - =note
          - Note
            - b
    `,
    }),
    setCursor(['a', '=note', 'Note', 'b']),
  ])(initialState())
  const tree = linearizeTree(state, { basePath: HOME_PATH, depth: 0, indexDescendant: 0 })

  expect(tree.map(node => getThoughtById(state, node.thoughtId)?.value)).toEqual(['a', 'Note', '=note', 'Note', 'b'])
  expect(new Set(tree.map(node => node.key)).size).toBe(tree.length)
})
