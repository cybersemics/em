import { alertActionCreator as alert } from '../../actions/alert'
import { clearActionCreator as clear } from '../../actions/clear'
import { importTextActionCreator as importText } from '../../actions/importText'
import { pullActionCreator as pull } from '../../actions/pull'
import { setCursorActionCreator as setCursorByPath } from '../../actions/setCursor'
import { toggleHiddenThoughtsActionCreator as toggleHiddenThoughts } from '../../actions/toggleHiddenThoughts'
import { toggleUserSettingActionCreator as toggleUserSetting } from '../../actions/toggleUserSetting'
import { executeCommand, executeCommandWithMulticursor } from '../../commands'
import { HOME_TOKEN, Settings } from '../../constants'
import exportContext from '../../selectors/exportContext'
import noteCursorPath from '../../selectors/noteCursorPath'
import store from '../../stores/app'
import { addMulticursorAtFirstMatchActionCreator as addMulticursor } from '../../test-helpers/addMulticursorAtFirstMatch'
import contextToPathOrThrow from '../../test-helpers/contextToPathOrThrow'
import initStore from '../../test-helpers/initStore'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import waitForThoughtspaceIdle from '../../test-helpers/waitForThoughtspaceIdle'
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
    ])('does not archive %s of a read-only thought', (_description, text, context) => {
      // Import the outline without its root, which is kept in the expected export.
      archiveFromNote(text.split('\n').slice(1).join('\n'), context)

      expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toEqual(text)
      expect(store.getState().alert?.value).toBe('"a" is read-only and cannot be archived.')
    })
  })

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

      expect(store.getState().alert?.value).toBe('Archived "Empty thought" and 1 subthought.')
    })

    it('says that an empty thought without subthoughts was deleted', () => {
      store.dispatch([
        importText({
          text: `
            - a
            - ${'' /* prevent trim_trailing_whitespace */}
          `,
        }),
        setCursor(['']),
      ])

      executeCommandWithMulticursor(archiveCommand, { store, type: 'toolbar' })

      expect(store.getState().alert?.value).toBe('Deleted empty thought')
    })

    it('says that an empty thought was deleted when it is the only selected thought', () => {
      store.dispatch([
        importText({
          text: `
            - a
            - ${'' /* prevent trim_trailing_whitespace */}
          `,
        }),
        setCursor(['']),
        addMulticursor(['']),
      ])

      executeCommandWithMulticursor(archiveCommand, { store, type: 'commandCenter' })

      expect(store.getState().alert?.value).toBe('Deleted empty thought')
    })

    it('does not alert when an empty thought is deleted and training mode is off', () => {
      store.dispatch([
        importText({
          text: `
            - a
            - ${'' /* prevent trim_trailing_whitespace */}
          `,
        }),
        // initStore does not clear the alert of the previous test
        alert(null),
        toggleUserSetting({ key: Settings.experienceMode, value: true }),
        setCursor(['']),
      ])

      executeCommandWithMulticursor(archiveCommand, { store, type: 'toolbar' })

      expect(store.getState().alert).toBeNull()
    })

    it('says that an empty thought was deleted when the other selected thought is read-only', () => {
      store.dispatch([
        importText({
          text: `
            - ${'' /* prevent trim_trailing_whitespace */}
            - n
              - =readonly
          `,
        }),
        setCursor(['']),
        addMulticursor(['']),
        addMulticursor(['n']),
      ])

      executeCommandWithMulticursor(archiveCommand, { store, type: 'commandCenter' })

      expect(store.getState().alert?.value).toBe('Deleted empty thought. "n" is read-only and cannot be archived.')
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

    it('counts subthoughts at all levels, leaving out hidden attributes', () => {
      store.dispatch([
        importText({
          text: `
            - a
              - =note
                - hello
              - b
                - c
          `,
        }),
        setCursor(['a']),
      ])

      executeCommandWithMulticursor(archiveCommand, { store })

      expect(store.getState().alert?.value).toBe('Archived "a" and 2 subthoughts.')
    })

    it('counts hidden attributes when hidden thoughts are shown', () => {
      store.dispatch([
        importText({
          text: `
            - a
              - =pin
                - true
              - b
          `,
        }),
        toggleHiddenThoughts(),
        setCursor(['a']),
      ])

      executeCommandWithMulticursor(archiveCommand, { store })

      expect(store.getState().alert?.value).toBe('Archived "a" and 3 subthoughts.')
    })

    it('counts the subthoughts of several selected thoughts', () => {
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
        setCursor(['a']),
        addMulticursor(['a']),
        addMulticursor(['d']),
      ])

      executeCommandWithMulticursor(archiveCommand, { store })

      expect(store.getState().alert?.value).toBe('Archived 2 thoughts and 3 subthoughts.')
    })

    it('omits the count when some subthoughts are still in storage', async () => {
      store.dispatch(importText({ text: '- Keep\n- Project\n  - Phase\n    - Task\n      - Item' }))
      await waitForThoughtspaceIdle()
      store.dispatch(clear())
      await store.dispatch(pull([HOME_TOKEN], { maxDepth: 1 }))
      store.dispatch(setCursor(['Project']))

      executeCommand(archiveCommand, { store })

      expect(store.getState().alert?.value).toBe('Archived "Project" and its subthoughts.')
    })

    it('omits the combined count when one selected branch is partially loaded', async () => {
      store.dispatch(importText({ text: '- Keep\n- Project\n  - Phase\n    - Task\n      - Item\n- More' }))
      await waitForThoughtspaceIdle()
      store.dispatch(clear())
      await store.dispatch(pull([HOME_TOKEN], { maxDepth: 1 }))
      store.dispatch([setCursor(['Keep']), addMulticursor(['Project']), addMulticursor(['More'])])

      executeCommandWithMulticursor(archiveCommand, { store, type: 'commandCenter' })

      expect(store.getState().alert?.value).toBe('Archived 2 thoughts and their subthoughts.')
    })

    it('leaves out the subthoughts of a read-only thought when one thought is archived', () => {
      store.dispatch([
        importText({
          text: `
            - n
              - =readonly
              - x
            - o
              - p
          `,
        }),
        setCursor(['n']),
        addMulticursor(['n']),
        addMulticursor(['o']),
      ])

      executeCommandWithMulticursor(archiveCommand, { store })

      expect(store.getState().alert?.value).toBe(
        'Archived "o" and 1 subthought. "n" is read-only and cannot be archived.',
      )
    })

    it('leaves out the subthoughts of a read-only thought when several thoughts are archived', () => {
      store.dispatch([
        importText({
          text: `
            - n
              - =readonly
              - x
            - o
              - p
            - q
          `,
        }),
        setCursor(['n']),
        addMulticursor(['n']),
        addMulticursor(['o']),
        addMulticursor(['q']),
      ])

      executeCommandWithMulticursor(archiveCommand, { store })

      expect(store.getState().alert?.value).toBe(
        'Archived 2 thoughts and 1 subthought. "n" is read-only and cannot be archived.',
      )
    })

    it('counts the subthoughts of thoughts that are permanently deleted', () => {
      store.dispatch([
        importText({
          text: `
            - a
            - =archive
              - x
                - x1
              - y
          `,
        }),
        setCursor(['=archive', 'x']),
        addMulticursor(['=archive', 'x']),
        addMulticursor(['=archive', 'y']),
      ])

      executeCommandWithMulticursor(archiveCommand, { store })

      expect(store.getState().alert?.value).toBe('Deleted 2 thoughts and 1 subthought.')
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

    it.each([
      { position: 'below', text: '- Plan\n  - Draft\n- =archive\n  - Old\n    - Kid\n- Keep' },
      { position: 'above', text: '- =archive\n  - Old\n    - Kid\n- Plan\n  - Draft\n- Keep' },
    ])('keeps the newly archived thought when the selected =archive is $position it', ({ text }) => {
      store.dispatch([
        importText({ text }),
        toggleHiddenThoughts(),
        setCursor(['Plan']),
        addMulticursor(['Plan']),
        addMulticursor(['=archive']),
      ])

      executeCommandWithMulticursor(archiveCommand, { store })

      expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - =archive
    - Plan
      - Draft
  - Keep`)
      expect(store.getState().alert?.value).toBe(
        'Archived 1 thought and 1 subthought and deleted 1 thought and 2 subthoughts.',
      )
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
      expect(store.getState().alert?.value).toBe('Archived "Plan" and 1 subthought.')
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

    it('alerts rather than raising an error when the thought is read-only', () => {
      store.dispatch([
        importText({
          text: `
            - n
              - =readonly
          `,
        }),
        setCursor(['n']),
      ])

      executeCommandWithMulticursor(archiveCommand, { store })

      expect(store.getState().alert?.value).toBe('"n" is read-only and cannot be archived.')
      expect(store.getState().error).toBeNull()
    })

    it('names both thoughts when one is archived and the other is read-only', () => {
      store.dispatch([
        importText({
          text: `
            - n
              - =readonly
            - o
          `,
        }),
        setCursor(['n']),
        addMulticursor(['n']),
        addMulticursor(['o']),
      ])

      executeCommandWithMulticursor(archiveCommand, { store })

      expect(store.getState().alert?.value).toBe('Archived "o". "n" is read-only and cannot be archived.')
      expect(store.getState().error).toBeNull()
    })

    it('counts only the archived thoughts when another selected thought is read-only', () => {
      store.dispatch([
        importText({
          text: `
            - n
              - =readonly
            - o
            - p
          `,
        }),
        setCursor(['n']),
        addMulticursor(['n']),
        addMulticursor(['o']),
        addMulticursor(['p']),
      ])

      executeCommandWithMulticursor(archiveCommand, { store })

      expect(store.getState().alert?.value).toBe('Archived 2 thoughts. "n" is read-only and cannot be archived.')
    })

    it('counts the read-only thoughts when all selected thoughts are read-only', () => {
      store.dispatch([
        importText({
          text: `
            - n
              - =readonly
            - o
              - =readonly
          `,
        }),
        setCursor(['n']),
        addMulticursor(['n']),
        addMulticursor(['o']),
      ])

      executeCommandWithMulticursor(archiveCommand, { store })

      expect(store.getState().alert?.value).toBe('2 thoughts are read-only and cannot be archived.')
      expect(store.getState().error).toBeNull()
    })

    it('does not say archived when the only thought that is not read-only is permanently deleted', () => {
      store.dispatch([
        importText({
          text: `
            - n
              - =readonly
            - =archive
              - x
          `,
        }),
        setCursor(['n']),
        addMulticursor(['n']),
        addMulticursor(['=archive', 'x']),
      ])

      executeCommandWithMulticursor(archiveCommand, { store })

      expect(store.getState().alert?.value).toBe('Deleted 1 thought. "n" is read-only and cannot be archived.')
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
