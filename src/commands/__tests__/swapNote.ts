import { importTextActionCreator as importText } from '../../actions/importText'
import { toggleNoteActionCreator as toggleNote } from '../../actions/toggleNote'
import { executeCommand, executeCommandWithMulticursor } from '../../commands'
import { HOME_TOKEN } from '../../constants'
import exportContext from '../../selectors/exportContext'
import store from '../../stores/app'
import { addMulticursorAtFirstMatchActionCreator as addMulticursor } from '../../test-helpers/addMulticursorAtFirstMatch'
import initStore from '../../test-helpers/initStore'
import multicursorValues from '../../test-helpers/multicursorValues'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import headValue from '../../util/headValue'
import swapNoteCommand from '../swapNote'

beforeEach(initStore)

describe('swapNote', () => {
  it('converts a thought to a note', () => {
    store.dispatch([
      importText({
        text: `
          - a
            - b
        `,
      }),
      setCursor(['a', 'b']),
    ])

    executeCommand(swapNoteCommand, { store })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toBe(`- ${HOME_TOKEN}
  - a
    - =note
      - b`)
  })

  it('converts a note back to a thought', () => {
    store.dispatch([
      importText({
        text: `
          - a
            - =note
              - b
          - c
        `,
      }),
      setCursor(['a']),
    ])

    executeCommand(swapNoteCommand, { store })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toBe(`- ${HOME_TOKEN}
  - a
    - b
  - c`)
  })

  // https://github.com/cybersemics/em/issues/5491
  it('converts a note back to a thought when executed with the caret in the note', () => {
    store.dispatch([
      importText({
        text: `
          - a
            - =note
              - b
          - c
        `,
      }),
      setCursor(['a']),
      toggleNote(),
    ])

    executeCommand(swapNoteCommand, { store })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toBe(`- ${HOME_TOKEN}
  - a
    - b
  - c`)
  })

  describe('multicursor', () => {
    it('converts multiple thoughts to notes', async () => {
      store.dispatch([
        importText({
          text: `
            - a
              - b
            - c
              - d
            - e
              - f
          `,
        }),
        setCursor(['a', 'b']),
        addMulticursor(['a', 'b']),
        addMulticursor(['e', 'f']),
      ])

      executeCommandWithMulticursor(swapNoteCommand, { store })

      const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
      expect(exported).toBe(`- ${HOME_TOKEN}
  - a
    - =note
      - b
  - c
    - d
  - e
    - =note
      - f`)
    })

    // https://github.com/cybersemics/em/issues/5874
    it('does not convert selected siblings to notes', () => {
      store.dispatch([
        importText({
          text: `
            - p
              - a
              - b
          `,
        }),
        setCursor(['p', 'a']),
        addMulticursor(['p', 'a']),
        addMulticursor(['p', 'b']),
      ])

      executeCommandWithMulticursor(swapNoteCommand, { store })

      const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
      expect(exported).toBe(`- ${HOME_TOKEN}
  - p
    - a
    - b`)
    })

    it('moves the multiselect and cursor to the non-attribute parents when thoughts are converted to notes', () => {
      store.dispatch([
        importText({
          text: `
            - a
              - =view
                - Table
              - b
                - c
              - d
                - e
          `,
        }),
        setCursor(['a', 'd', 'e']),
        addMulticursor(['a', 'b', 'c']),
        addMulticursor(['a', 'd', 'e']),
      ])

      executeCommandWithMulticursor(swapNoteCommand, { store })

      // c and e have been moved into their parents' =note attribute, so the
      // multiselect and cursor should move up to the nearest non-attribute ancestors.
      expect(multicursorValues()).toEqual(['b', 'd'])
      expect(headValue(store.getState(), store.getState().cursor!)).toBe('d')
    })
  })
})
