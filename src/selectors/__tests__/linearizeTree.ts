import { importText } from '../../actions'
import { HOME_PATH } from '../../constants'
import contextToPathOrThrow from '../../test-helpers/contextToPathOrThrow'
import setCursor from '../../test-helpers/setCursorFirstMatch'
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
  it('is the note row for a literal note', () => {
    const state = reducerFlow([
      importText({
        text: `
        - a
          - =note
            - Note
        - c
      `,
      }),
      setCursor(['a', '=note', 'Note']),
    ])(initialState())
    const tree = linearizeTree(state, { basePath: HOME_PATH, depth: 0, indexDescendant: 0 })

    expect(tree.filter(node => node.isCursor).map(node => getThoughtById(state, node.thoughtId)?.value)).toEqual([
      'Note',
    ])
    expect(
      tree.filter(node => node.belowCursor && !node.isCursor).map(node => getThoughtById(state, node.thoughtId)?.value),
    ).toEqual(['c'])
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

// https://github.com/cybersemics/em/issues/5491
it("lays out a note's row as its thought's row, and identifies it by the note's text", () => {
  const state = reducerFlow([
    importText({
      text: `
      - a
        - =children
          - =style
            - color
              - red
        - b
          - =note
            - Note
    `,
    }),
    setCursor(['a']),
  ])(initialState())
  const tree = linearizeTree(state, { basePath: HOME_PATH, depth: 0, indexDescendant: 0 })
  const thoughtRow = tree.find(node => getThoughtById(state, node.thoughtId)?.value === 'b')!
  const noteRow = tree.find(node => node.isNote)!

  // a note follows its thought for the layout and context it inherits
  expect(noteRow.depth).toBe(thoughtRow.depth)
  expect(noteRow.autofocus).toBe(thoughtRow.autofocus)
  // a's =children/=style reaches b, and b's note with it
  expect(thoughtRow.style?.color).toBeTruthy()
  expect(noteRow.style).toEqual(thoughtRow.style)

  // a note is identified by its own text
  expect(noteRow.path).toEqual(contextToPathOrThrow(state, ['a', 'b', '=note', 'Note'], 'linearizeTree'))
  expect(getThoughtById(state, noteRow.thoughtId)?.value).toBe('Note')
  expect(noteRow.key).not.toBe(thoughtRow.key)
})

// https://github.com/cybersemics/em/issues/6742
it("renders a row for each of a thought's notes, in order, before its children", () => {
  const state = reducerFlow([
    importText({
      text: `
      - a
        - =note
          - x
          - y
        - b
    `,
    }),
    setCursor(['a']),
  ])(initialState())
  const tree = linearizeTree(state, { basePath: HOME_PATH, depth: 0, indexDescendant: 0 })

  expect(tree.map(node => `${getThoughtById(state, node.thoughtId)?.value}${node.isNote ? ' (note)' : ''}`)).toEqual([
    'a',
    'x (note)',
    'y (note)',
    'b',
  ])
  expect(tree.map(node => node.indexDescendant)).toEqual([0, 1, 2, 3])
})
