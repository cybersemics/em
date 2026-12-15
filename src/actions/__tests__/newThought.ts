import State from '../../@types/State'
import { importText, toggleContextView } from '../../actions'
import { ABSOLUTE_TOKEN, HOME_TOKEN } from '../../constants'
import createTreecrdtThoughtspace from '../../data-providers/treecrdt/runtime'
import contextToThoughtId from '../../selectors/contextToThoughtId'
import exportContext from '../../selectors/exportContext'
import findDescendant from '../../selectors/findDescendant'
import { getLexeme } from '../../selectors/getLexeme'
import getThoughtById from '../../selectors/getThoughtById'
import expectPathToEqual from '../../test-helpers/expectPathToEqual'
import newThoughtAtFirstMatch from '../../test-helpers/newThoughtAtFirstMatch'
import setCursor from '../../test-helpers/setCursorFirstMatch'
import head from '../../util/head'
import initialState from '../../util/initialState'
import reducerFlow from '../../util/reducerFlow'
import newThought from '../newThought'

describe('normal view', () => {
  it('new thought in root', () => {
    const stateNew = newThought(initialState(), { value: 'a' })
    const exported = exportContext(stateNew, [HOME_TOKEN], 'text/plain')

    expect(exported).toBe(`- ${HOME_TOKEN}
  - a`)
  })

  it('new thought after', () => {
    const steps = [newThought('a'), newThought('b')]

    const stateNew = reducerFlow(steps)(initialState())
    const exported = exportContext(stateNew, [HOME_TOKEN], 'text/plain')

    expect(exported).toBe(`- ${HOME_TOKEN}
  - a
  - b`)
  })

  it('new thought before', () => {
    const steps = [newThought('a'), newThought({ value: 'b', insertBefore: true })]

    const stateNew = reducerFlow(steps)(initialState())
    const exported = exportContext(stateNew, [HOME_TOKEN], 'text/plain')

    expect(exported).toBe(`- ${HOME_TOKEN}
  - b
  - a`)
  })

  it('new subthought', () => {
    const steps = [newThought('a'), newThought({ value: 'b', insertNewSubthought: true })]

    const stateNew = reducerFlow(steps)(initialState())
    const exported = exportContext(stateNew, [HOME_TOKEN], 'text/plain')

    expect(exported).toBe(`- ${HOME_TOKEN}
  - a
    - b`)
  })

  it('new subthought top', () => {
    const steps = [
      newThought('a'),
      newThought({ value: 'b', insertNewSubthought: true }),
      newThought('c'),
      newThoughtAtFirstMatch({
        value: 'd',
        at: ['a'],
        insertNewSubthought: true,
        insertBefore: true,
      }),
    ]

    const stateNew = reducerFlow(steps)(initialState())
    const exported = exportContext(stateNew, [HOME_TOKEN], 'text/plain')

    expect(exported).toBe(`- ${HOME_TOKEN}
  - a
    - d
    - b
    - c`)
  })

  it('new thought to top of home context', () => {
    const steps = [newThought('a'), setCursor(null), newThought({ value: 'b', insertBefore: true })]

    const stateNew = reducerFlow(steps)(initialState())
    const exported = exportContext(stateNew, [HOME_TOKEN], 'text/plain')

    expect(exported).toBe(`- ${HOME_TOKEN}
  - b
  - a`)
  })

  it('update cursor to first new thought', () => {
    const stateNew = newThought(initialState(), { value: 'a' })

    expect(stateNew.cursor).toMatchObject([contextToThoughtId(stateNew, ['a'])!])
  })

  it('update cursor to new thought', () => {
    const steps = [newThought('a'), newThought('b')]

    const stateNew = reducerFlow(steps)(initialState())

    expect(stateNew.cursor).toMatchObject([contextToThoughtId(stateNew, ['b'])!])
  })

  describe('sorted', () => {
    it('sort new thought in sorted root', () => {
      const text = `
    - =sort
      - Alphabetical
    - a
    - b
    - c
  `
      const steps = [importText({ text }), setCursor(['c']), newThought({ value: 'e' }), newThought({ value: 'd' })]

      const stateNew = reducerFlow(steps)(initialState())

      const exportedRoot = exportContext(stateNew, [HOME_TOKEN], 'text/plain')
      expect(exportedRoot).toBe(`- ${HOME_TOKEN}
  - =sort
    - Alphabetical
  - a
  - b
  - c
  - d
  - e`)
    })

    it('new subthought at beginning of sorted context', () => {
      const text = `
        - a
          - =sort
            - Alphabetical
          - b
          - d
      `
      const steps = [importText({ text }), setCursor(['a']), newThought({ insertNewSubthought: true, value: '=pin' })]

      const stateNew = reducerFlow(steps)(initialState())

      const exportedRoot = exportContext(stateNew, [HOME_TOKEN], 'text/plain')
      expect(exportedRoot).toBe(`- ${HOME_TOKEN}
  - a
    - =pin
    - =sort
      - Alphabetical
    - b
    - d`)
    })

    it('new subthought in the middle of a sorted context', () => {
      const text = `
        - a
          - =sort
            - Alphabetical
          - b
          - d
      `
      const steps = [importText({ text }), setCursor(['a']), newThought({ insertNewSubthought: true, value: 'c' })]

      const stateNew = reducerFlow(steps)(initialState())

      const exportedRoot = exportContext(stateNew, [HOME_TOKEN], 'text/plain')
      expect(exportedRoot).toBe(`- ${HOME_TOKEN}
  - a
    - =sort
      - Alphabetical
    - b
    - c
    - d`)
    })

    it('new subthought at the end of a sorted context', () => {
      const text = `
        - a
          - =sort
            - Alphabetical
          - b
          - d
      `
      const steps = [importText({ text }), setCursor(['a']), newThought({ insertNewSubthought: true, value: 'e' })]

      const stateNew = reducerFlow(steps)(initialState())

      const exportedRoot = exportContext(stateNew, [HOME_TOKEN], 'text/plain')
      expect(exportedRoot).toBe(`- ${HOME_TOKEN}
  - a
    - =sort
      - Alphabetical
    - b
    - d
    - e`)
    })

    it('do not sort empty subthought', () => {
      const text = `
        - a
          - =sort
            - Alphabetical
          - b
          - c
      `
      const steps = [importText({ text }), setCursor(['a']), newThought({ insertNewSubthought: true, value: '' })]

      const stateNew = reducerFlow(steps)(initialState())

      const exportedRoot = exportContext(stateNew, [HOME_TOKEN], 'text/plain')
      expect(exportedRoot).toBe(`- ${HOME_TOKEN}
  - a
    - =sort
      - Alphabetical
    - b
    - c
    - ${''}`)
    })

    it('do not sort empty subthought inserted at beginning', () => {
      const text = `
        - a
          - =sort
            - Alphabetical
          - b
          - c
      `

      const steps = [
        importText({ text }),
        setCursor(['a']),
        newThought({ insertBefore: true, insertNewSubthought: true, value: '' }),
      ]

      const stateNew = reducerFlow(steps)(initialState())

      const exportedRoot = exportContext(stateNew, [HOME_TOKEN], 'text/plain')
      expect(exportedRoot).toBe(`- ${HOME_TOKEN}
  - a
    - =sort
      - Alphabetical
    - ${''}
    - b
    - c`)
    })

    it('do not sort empty subthought inserted after a sibling', () => {
      const text = `
        - a
          - =sort
            - Alphabetical
          - b
          - c
      `

      const steps = [importText({ text }), setCursor(['a', 'b']), newThought({ value: '' })]

      const stateNew = reducerFlow(steps)(initialState())

      const exportedRoot = exportContext(stateNew, [HOME_TOKEN], 'text/plain')
      expect(exportedRoot).toBe(`- ${HOME_TOKEN}
  - a
    - =sort
      - Alphabetical
    - b
    - ${''}
    - c`)
    })

    it('do not sort empty subthought inserted before a sibling', () => {
      const text = `
        - a
          - =sort
            - Alphabetical
          - b
          - c
      `

      const steps = [importText({ text }), setCursor(['a', 'c']), newThought({ value: '', insertBefore: true })]

      const stateNew = reducerFlow(steps)(initialState())

      const exportedRoot = exportContext(stateNew, [HOME_TOKEN], 'text/plain')
      expect(exportedRoot).toBe(`- ${HOME_TOKEN}
  - a
    - =sort
      - Alphabetical
    - b
    - ${''}
    - c`)
    })
  })
})

describe('context view', () => {
  it('new subthought on a context view adds the thought to a new context in the absolute context', () => {
    const text = `
      - a
        - m
          - x
      - b
        - m
          - y
    `
    const steps = [
      importText({ text }),
      setCursor(['a', 'm']),
      toggleContextView,
      newThought({ insertNewSubthought: true }),
    ]

    const stateNew = reducerFlow(steps)(initialState())

    // Lexeme should be properly updated
    const lexeme = getLexeme(stateNew, 'm')
    expect(lexeme?.contexts).toHaveLength(3)

    // root export will not contain the new thought created in the absolute context
    const exportedRoot = exportContext(stateNew, [HOME_TOKEN], 'text/plain')
    expect(exportedRoot).toBe(`- ${HOME_TOKEN}
  - a
    - m
      - x
  - b
    - m
      - y`)

    // absolute context should contain the new thought with m as a child
    const exportedAbs = exportContext(stateNew, [ABSOLUTE_TOKEN], 'text/plain')
    expect(exportedAbs).toBe(`- ${ABSOLUTE_TOKEN}
  - ${''}
    - m`)

    // cursor should be on the new context
    expectPathToEqual(stateNew, stateNew.cursor, ['a', 'm', ''])

    // the new context is keyed by its id in the new thought's childrenMap, which findDescendant, repairThought, and cursorForward read by key
    const newThoughtId = head(stateNew.cursor!)
    const contextId = findDescendant(stateNew, newThoughtId, 'm')
    expect(getThoughtById(stateNew, newThoughtId)?.childrenMap).toEqual({ [contextId!]: contextId })
  })

  // https://github.com/cybersemics/em/issues/5445
  it.skip('new subthought on a context view does not warn about a missing sibling', () => {
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    const text = `
      - a
        - m
          - x
      - b
        - m
          - y
    `
    const steps = [
      importText({ text }),
      setCursor(['a', 'm']),
      toggleContextView,
      newThought({ insertNewSubthought: true }),
    ]

    const stateNew = reducerFlow(steps)(initialState())

    // restore before asserting so a failure cannot leave console.warn mocked for the rest of the file
    const warnings = [...consoleWarn.mock.calls]
    consoleWarn.mockRestore()

    // createThought's missing-children sweep must not report the context that newThought is in the middle of creating
    expect(warnings).toEqual([])

    // the new context must still be created, otherwise the absence of a warning proves nothing
    const exportedAbs = exportContext(stateNew, [ABSOLUTE_TOKEN], 'text/plain')
    expect(exportedAbs).toBe(`- ${ABSOLUTE_TOKEN}
  - ${''}
    - m`)
  })

  it('new thought on a context adds a a new sibling context in the absolute context', () => {
    const text = `
      - a
        - m
          - x
      - b
        - m
          - y
    `
    const steps = [
      importText({ text }),
      setCursor(['a', 'm']),
      toggleContextView,
      setCursor(['a', 'm', 'a']),
      newThought({}),
    ]

    const stateNew = reducerFlow(steps)(initialState())

    // Lexeme should be properly updated
    const lexeme = getLexeme(stateNew, 'm')
    expect(lexeme?.contexts).toHaveLength(3)

    // root export will not contain the new thought created in the absolute context
    const exportedRoot = exportContext(stateNew, [HOME_TOKEN], 'text/plain')
    expect(exportedRoot).toBe(`- ${HOME_TOKEN}
  - a
    - m
      - x
  - b
    - m
      - y`)

    // absolute context should contain the new thought with m as a child
    const exportedAbs = exportContext(stateNew, [ABSOLUTE_TOKEN], 'text/plain')
    expect(exportedAbs).toBe(`- ${ABSOLUTE_TOKEN}
  - ${''}
    - m`)

    // cursor should be on the new context
    expectPathToEqual(stateNew, stateNew.cursor, ['a', 'm', ''])

    // the new context is keyed by its id in the new thought's childrenMap, which findDescendant, repairThought, and cursorForward read by key
    const newThoughtId = head(stateNew.cursor!)
    const contextId = findDescendant(stateNew, newThoughtId, 'm')
    expect(getThoughtById(stateNew, newThoughtId)?.childrenMap).toEqual({ [contextId!]: contextId })
  })

  it('new subthought of context', () => {
    const text = `
      - a
        - m
          - x
      - b
        - m
          - y
    `
    const steps = [
      importText({ text }),
      setCursor(['a', 'm']),
      toggleContextView,
      setCursor(['a', 'm', 'a']),
      newThought({ insertNewSubthought: true }),
    ]

    const stateNew = reducerFlow(steps)(initialState())

    const exportedRoot = exportContext(stateNew, [HOME_TOKEN], 'text/plain')
    expect(exportedRoot).toBe(`- ${HOME_TOKEN}
  - a
    - m
      - x
      - ${''}
  - b
    - m
      - y`)

    // cursor should be on the new context
    expectPathToEqual(stateNew, stateNew.cursor, ['a', 'm', 'a', ''])
  })
})

// https://github.com/cybersemics/em/issues/5471
describe('stored order', () => {
  const thoughtspace = createTreecrdtThoughtspace()

  afterEach(() => thoughtspace.drop())

  /** Saves every queued batch of a state to TreeCRDT, as the pushQueue enhancer does, and returns the values of the thoughts in the home context in the order they are stored. */
  const storedOrder = async (state: State): Promise<string[]> => {
    await thoughtspace.init({ storage: 'memory' })
    for (const { thoughtIndexUpdates, lexemeIndexUpdates, movePlacements } of state.pushQueue) {
      await thoughtspace.db.updateThoughts({ thoughtIndexUpdates, lexemeIndexUpdates, movePlacements })
    }
    const home = await thoughtspace.db.getThoughtById(HOME_TOKEN)
    const children = await thoughtspace.db.getThoughtsByIds(Object.values(home!.childrenMap))
    return children.map(child => child!.value)
  }

  it('consecutive new thoughts are stored in the order they are inserted', async () => {
    const state = reducerFlow([
      newThought('a'),
      newThought('b'),
      setCursor(['a']),
      newThought('x'),
      newThought('y'),
      newThought('z'),
    ])(initialState())

    expect(await storedOrder(state)).toEqual(['a', 'x', 'y', 'z', 'b'])
  })

  it('a new thought is stored after the cursor when a thought was inserted above it', async () => {
    const state = reducerFlow([
      newThought('a'),
      newThought('b'),
      setCursor(['a']),
      newThought({ value: 'x', insertBefore: true }),
      setCursor(['a']),
      newThought('y'),
    ])(initialState())

    expect(await storedOrder(state)).toEqual(['x', 'a', 'y', 'b'])
  })
})
