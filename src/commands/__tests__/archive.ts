import { importTextActionCreator as importText } from '../../actions/importText'
import { setCursorActionCreator as setCursorByPath } from '../../actions/setCursor'
import { executeCommandWithMulticursor } from '../../commands'
import { HOME_TOKEN } from '../../constants'
import exportContext from '../../selectors/exportContext'
import noteCursorPath from '../../selectors/noteCursorPath'
import store from '../../stores/app'
import { addMulticursorAtFirstMatchActionCreator as addMulticursor } from '../../test-helpers/addMulticursorAtFirstMatch'
import contextToPathOrThrow from '../../test-helpers/contextToPathOrThrow'
import initStore from '../../test-helpers/initStore'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import archiveCommand from '../archive'

beforeEach(initStore)

describe('archive', () => {
  describe('caret in a note', () => {
    /** Imports the text, moves the caret into the note of the thought in the given context, and executes Archive. */
    const archiveFromNote = (text: string, context: string[]) => {
      store.dispatch(importText({ text }))
      const state = store.getState()
      store.dispatch(setCursorByPath({ path: noteCursorPath(state, contextToPathOrThrow(state, context, 'archive')) }))
      executeCommandWithMulticursor(archiveCommand, { store })
    }

    it('archives the note rather than the thought it belongs to', () => {
      archiveFromNote(
        `
          - a
            - =note
              - Note
        `,
        ['a'],
      )

      expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toEqual(`- ${HOME_TOKEN}
  - a
    - =archive
      - =note
        - Note`)
    })

    // Only what is visible is asserted, since the inherited =note is left in both =children and the archive of the thought.
    // Remove with =children/=note (#5491).
    it('does not archive the thought or its siblings when the note is inherited', () => {
      archiveFromNote(
        `
          - p
            - =children
              - =note
                - Note
            - a
            - b
        `,
        ['p', 'a'],
      )

      expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain', { excludeArchived: true, excludeMeta: true }))
        .toEqual(`- ${HOME_TOKEN}
  - p
    - a
    - b`)
      expect(store.getState().alert?.value).toBe('Deleted note Note')
    })

    it.each([
      [
        'a literal note',
        `- ${HOME_TOKEN}
  - a
    - =readonly
    - =note
      - Note`,
        ['a'],
      ],
      [
        'a path-based note',
        `- ${HOME_TOKEN}
  - a
    - =readonly
    - =note
      - =path
        - b
    - b
      - Note`,
        ['a'],
      ],
      [
        'an inherited note',
        `- ${HOME_TOKEN}
  - p
    - =children
      - =note
        - Note
    - a
      - =readonly`,
        ['p', 'a'],
      ],
    ])('does not archive %s of a read-only thought', (_description, text, context) => {
      // Import the outline without its root, which is kept in the expected export.
      archiveFromNote(text.split('\n').slice(1).join('\n'), context)

      expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toEqual(text)
      expect(store.getState().error).toBe('"a" is read-only and cannot be archived.')
    })
  })

  describe('multicursor', () => {
    it('archives multiple thoughts', async () => {
      store.dispatch([
        importText({
          text: `
            - a
            - b
            - c
            - d
          `,
        }),
        setCursor(['b']),
        addMulticursor(['b']),
        addMulticursor(['c']),
      ])

      executeCommandWithMulticursor(archiveCommand, { store })

      const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')

      const expectedOutput = `- ${HOME_TOKEN}
  - =archive
    - c
    - b
  - a
  - d`

      expect(exported).toEqual(expectedOutput)
    })

    it('archives thoughts at different levels', async () => {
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
        addMulticursor(['d', 'f']),
      ])

      executeCommandWithMulticursor(archiveCommand, { store })

      const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')

      const expectedOutput = `- ${HOME_TOKEN}
  - a
    - =archive
      - b
    - c
  - d
    - =archive
      - f
    - e`

      expect(exported).toEqual(expectedOutput)
    })

    it('does not archive read-only thoughts', async () => {
      store.dispatch([
        importText({
          text: `
            - a
              - =readonly
            - b
            - c
              - =readonly
          `,
        }),
        setCursor(['a']),
        addMulticursor(['a']),
        addMulticursor(['c']),
      ])

      executeCommandWithMulticursor(archiveCommand, { store })

      const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')

      const expectedOutput = `- ${HOME_TOKEN}
  - a
    - =readonly
  - b
  - c
    - =readonly`

      expect(exported).toEqual(expectedOutput)
    })

    it('permanently deletes thoughts that are already archived', async () => {
      store.dispatch([
        importText({
          text: `
            - a
            - b
            - =archive
              - x
              - y
          `,
        }),
        setCursor(['=archive', 'x']),
        addMulticursor(['=archive', 'x']),
        addMulticursor(['=archive', 'y']),
      ])

      executeCommandWithMulticursor(archiveCommand, { store })

      const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')

      const expectedOutput = `- ${HOME_TOKEN}
  - a
  - b
  - =archive`

      expect(exported).toEqual(expectedOutput)
    })

    it('archives empty thoughts with descendants', async () => {
      store.dispatch([
        importText({
          text: `
            - a
            - 
              - b
            - c
              - 
                - d
          `,
        }),
        setCursor(['']),
        addMulticursor(['']),
        addMulticursor(['c', '']),
      ])

      executeCommandWithMulticursor(archiveCommand, { store })

      const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')

      const expectedOutput = `- ${HOME_TOKEN}
  - =archive
    - ${'' /* prevent trim_trailing_whitespace */}
      - b
  - a
  - c
    - =archive
      - ${'' /* prevent trim_trailing_whitespace */}
        - d`

      expect(exported).toEqual(expectedOutput)
    })
  })
})
