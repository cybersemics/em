import { importTextActionCreator as importText } from '../../actions/importText'
import { executeCommand, executeCommandWithMulticursor } from '../../commands'
import { HOME_TOKEN } from '../../constants'
import exportContext from '../../selectors/exportContext'
import store from '../../stores/app'
import { addMulticursorAtFirstMatchActionCreator as addMulticursor } from '../../test-helpers/addMulticursorAtFirstMatch'
import initStore from '../../test-helpers/initStore'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import archiveCommand from '../archive'

beforeEach(initStore)

describe('archive', () => {
  // https://github.com/cybersemics/em/issues/6390
  describe('alert', () => {
    it('names the archived thought', () => {
      store.dispatch([
        importText({
          text: `
            - a
            - b
          `,
        }),
        setCursor(['a']),
      ])

      executeCommand(archiveCommand, { store })

      expect(store.getState().alert?.value).toBe('Archived "a"')
    })

    it('names an empty thought as "Empty thought"', () => {
      store.dispatch([
        importText({
          text: `
            - ${'' /* prevent trim_trailing_whitespace */}
              - a
          `,
        }),
        setCursor(['']),
      ])

      executeCommand(archiveCommand, { store })

      expect(store.getState().alert?.value).toBe('Archived "Empty thought"')
    })

    it('quotes only the text of an archived note', () => {
      store.dispatch([
        importText({
          text: `
            - a
              - =note
                - hello
          `,
        }),
        setCursor(['a', '=note']),
      ])

      executeCommand(archiveCommand, { store })

      expect(store.getState().alert?.value).toBe('Archived note "hello"')
    })

    it('names the thought when a single thought is selected', () => {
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

      executeCommandWithMulticursor(archiveCommand, { store, type: 'commandCenter' })

      expect(store.getState().alert?.value).toBe('Archived "a"')
    })

    it('counts the thoughts when several thoughts are selected', () => {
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
      ])

      executeCommandWithMulticursor(archiveCommand, { store })

      expect(store.getState().alert?.value).toBe('Archived 2 thoughts')
    })

    it('counts archived thoughts and permanently deleted dividers separately', () => {
      store.dispatch([
        importText({ text: '- Plan\n- ---\n- Keep' }),
        setCursor(['Plan']),
        addMulticursor(['Plan']),
        addMulticursor(['---']),
      ])

      executeCommandWithMulticursor(archiveCommand, { store })

      expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - =archive
    - Plan
  - Keep`)
      expect(store.getState().alert?.value).toBe('Archived 1 thought and deleted 1 thought.')
    })

    it('names a selected thought merged into an existing archive entry', () => {
      store.dispatch([
        importText({ text: '- Plan\n  - new\n- Keep\n- =archive\n  - Plan\n    - old' }),
        setCursor(['Plan']),
        addMulticursor(['Plan']),
      ])

      executeCommandWithMulticursor(archiveCommand, { store })

      expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Keep
  - =archive
    - Plan
      - old
      - new`)
      expect(store.getState().alert?.value).toBe('Archived "Plan"')
    })

    it('does not say archived when the selected thoughts were already archived and are permanently deleted', () => {
      store.dispatch([
        importText({
          text: `
            - a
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

      expect(store.getState().alert?.value).toBe('Deleted 2 thoughts.')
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
