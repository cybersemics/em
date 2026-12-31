import { importTextActionCreator as importText } from '../../actions/importText'
import { redoActionCreator as redo } from '../../actions/redo'
import { undoActionCreator as undo } from '../../actions/undo'
import { executeCommandWithMulticursor } from '../../commands'
import { HOME_TOKEN } from '../../constants'
import exportContext from '../../selectors/exportContext'
import store from '../../stores/app'
import { addMulticursorAtFirstMatchActionCreator as addMulticursor } from '../../test-helpers/addMulticursorAtFirstMatch'
import expectPathToEqual from '../../test-helpers/expectPathToEqual'
import initStore from '../../test-helpers/initStore'
import multicursorValues from '../../test-helpers/multicursorValues'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import noteCommand from '../note'

beforeEach(initStore)

describe('note', () => {
  it('creates an empty note on the cursor thought', () => {
    store.dispatch([
      importText({
        text: `
          - a
        `,
      }),
      setCursor(['a']),
    ])

    executeCommandWithMulticursor(noteCommand, { store })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')

    expect(exported).toEqual(`- ${HOME_TOKEN}
  - a
    - =note
      - `)
  })

  // A =note under the parent's =children no longer gives the thought a note (#6719), so the Note command creates one of its own.
  it('creates a note on a thought whose parent has a =children/=note', () => {
    store.dispatch([
      importText({
        text: `
          - Group
            - =children
              - =note
            - Reify`,
      }),
      setCursor(['Group', 'Reify']),
    ])

    executeCommandWithMulticursor(noteCommand, { store })

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Group
    - =children
      - =note
    - Reify
      - =note
        - `)
  })

  it('removes an empty note when the note is focused', () => {
    store.dispatch([
      importText({
        text: `
          - a
        `,
      }),
      setCursor(['a']),
    ])

    // the first execution creates an empty note and focuses it; the second deletes the still-empty note
    executeCommandWithMulticursor(noteCommand, { store })
    executeCommandWithMulticursor(noteCommand, { store })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')

    expect(exported).toEqual(`- ${HOME_TOKEN}
  - a`)
  })

  it('undoes and redoes creating a note and moving the caret into it as one step', () => {
    store.dispatch([importText({ text: '- a' }), setCursor(['a'])])

    executeCommandWithMulticursor(noteCommand, { store })
    expectPathToEqual(store.getState(), store.getState().cursor, ['a', '=note', ''])

    store.dispatch(undo())
    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a`)
    expectPathToEqual(store.getState(), store.getState().cursor, ['a'])

    store.dispatch(redo())
    expectPathToEqual(store.getState(), store.getState().cursor, ['a', '=note', ''])
  })

  // https://github.com/cybersemics/em/issues/6574
  // https://github.com/cybersemics/em/issues/6574
  // The setCursor that moves the caret into the new note ends the Add Note step, so moving the caret back to the thought
  // starts a new undo step rather than merging into it (#6588).
  it('redoes creating a note with the caret in it after the caret moved back to the thought', () => {
    store.dispatch([importText({ text: '- a' }), setCursor(['a'])])

    executeCommandWithMulticursor(noteCommand, { store })
    expectPathToEqual(store.getState(), store.getState().cursor, ['a', '=note', ''])

    store.dispatch(setCursor(['a']))

    store.dispatch(undo())
    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a`)
    expectPathToEqual(store.getState(), store.getState().cursor, ['a'])

    store.dispatch(redo())
    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a
    - =note
      - `)
    expectPathToEqual(store.getState(), store.getState().cursor, ['a', '=note', ''])
  })

  describe('multicursor', () => {
    it('creates a note on each selected thought', () => {
      store.dispatch([
        importText({
          text: `
            - a
            - b
            - c
          `,
        }),
        setCursor(['a']),
        addMulticursor(['a']),
        addMulticursor(['b']),
        addMulticursor(['c']),
      ])

      executeCommandWithMulticursor(noteCommand, { store })

      const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')

      expect(exported).toEqual(`- ${HOME_TOKEN}
  - a
    - =note
      - 
  - b
    - =note
      - 
  - c
    - =note
      - `)
    })

    it('creates notes only on the thoughts without notes on a mixed selection', () => {
      store.dispatch([
        importText({
          text: `
            - a
            - b
              - =note
                - hello
            - c
          `,
        }),
        setCursor(['a']),
        addMulticursor(['a']),
        addMulticursor(['b']),
        addMulticursor(['c']),
      ])

      executeCommandWithMulticursor(noteCommand, { store })

      // a and c gain empty notes, while b keeps its existing note untouched
      const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')

      expect(exported).toEqual(`- ${HOME_TOKEN}
  - a
    - =note
      - 
  - b
    - =note
      - hello
  - c
    - =note
      - `)
    })

    // The caret placement is covered by the multicursor tests in components/__tests__/Note.ts.
    it('keeps the selection after creating notes on thoughts selected out of document order', () => {
      store.dispatch([
        importText({
          text: `
            - a
            - b
            - c
          `,
        }),
        // select c before a to ensure the final cursor follows document order rather than selection order
        setCursor(['c']),
        addMulticursor(['c']),
        addMulticursor(['a']),
      ])

      executeCommandWithMulticursor(noteCommand, { store })

      expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toEqual(`- ${HOME_TOKEN}
  - a
    - =note
      - 
  - b
  - c
    - =note
      - `)
      expect(multicursorValues()).toEqual(['a', 'c'])
    })

    it('creates a note on a single selected thought like direct execution', () => {
      store.dispatch([
        importText({
          text: `
            - a
            - b
          `,
        }),
        setCursor(['a']),
        addMulticursor(['a']),
      ])

      executeCommandWithMulticursor(noteCommand, { store })

      const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')

      expect(exported).toEqual(`- ${HOME_TOKEN}
  - a
    - =note
      - 
  - b`)

      expect(multicursorValues()).toEqual(['a'])
    })

    it('reverts every created note on a single undo', () => {
      store.dispatch([
        importText({
          text: `
            - a
            - b
            - c
          `,
        }),
        setCursor(['a']),
        addMulticursor(['a']),
        addMulticursor(['b']),
        addMulticursor(['c']),
      ])

      executeCommandWithMulticursor(noteCommand, { store })

      // Precondition: all three notes were created, otherwise the undo below would have nothing to revert.
      expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toEqual(`- ${HOME_TOKEN}
  - a
    - =note
      - 
  - b
    - =note
      - 
  - c
    - =note
      - `)

      store.dispatch(undo())

      const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')

      expect(exported).toEqual(`- ${HOME_TOKEN}
  - a
  - b
  - c`)
    })
  })
})
