import { screen } from '@testing-library/dom'
import { act } from 'react'
import SimplePath from '../../@types/SimplePath'
import { clearActionCreator as clear } from '../../actions/clear'
import importData from '../../actions/importData'
import { importTextActionCreator as importText } from '../../actions/importText'
import { newThoughtActionCreator as newThought } from '../../actions/newThought'
import { pullActionCreator as pull } from '../../actions/pull'
import { toggleContextViewActionCreator as toggleContextView } from '../../actions/toggleContextView'
import { toggleHiddenThoughtsActionCreator as toggleHiddenThoughts } from '../../actions/toggleHiddenThoughts'
import { toggleNoteActionCreator as toggleNote } from '../../actions/toggleNote'
import { executeCommand, executeCommandWithMulticursor } from '../../commands'
import { HOME_TOKEN } from '../../constants'
import exportContext from '../../selectors/exportContext'
import store from '../../stores/app'
import { addMulticursorAtFirstMatchActionCreator as addMulticursor } from '../../test-helpers/addMulticursorAtFirstMatch'
import createTestApp, { cleanupTestApp } from '../../test-helpers/createTestApp'
import initStore from '../../test-helpers/initStore'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import waitForThoughtspaceIdle from '../../test-helpers/waitForThoughtspaceIdle'
import deleteCommand from '../delete'

beforeEach(initStore)

describe('delete', () => {
  describe('DOM', () => {
    beforeEach(createTestApp)
    afterEach(cleanupTestApp)

    it('strip formatting in alert', async () => {
      vi.useFakeTimers()
      await act(async () => {
        store.dispatch([
          importText({
            text: `
          - <b>test</b>
        `,
          }),
          setCursor(['<b>test</b>']),
        ])
      })

      await act(vi.runOnlyPendingTimersAsync)

      act(() => {
        executeCommand(deleteCommand, { store })
      })

      const popupValue = await screen.findByTestId('alert-content')!
      expect(popupValue.textContent).toBe('Deleted "test"')
    })
  })

  // https://github.com/cybersemics/em/issues/5491
  it('deletes the thought and its note when executed with the caret in the note', () => {
    store.dispatch([
      importText({
        text: `
          - a
            - =note
              - n
            - a1
          - b
        `,
      }),
      setCursor(['a']),
      toggleNote(),
    ])

    executeCommand(deleteCommand, { store })

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - b`)
    expect(store.getState().alert?.value).toBe('Deleted "a" and 1 subthought.')
  })

  // https://github.com/cybersemics/em/issues/5491
  it('does not delete a read-only thought when executed with the caret in its note', () => {
    store.dispatch([
      importText({
        text: `
          - a
            - =readonly
            - =note
              - n
          - b
        `,
      }),
      setCursor(['a']),
      toggleNote(),
    ])

    executeCommand(deleteCommand, { store })

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a
    - =readonly
    - =note
      - n
  - b`)
    expect(store.getState().alert?.value).toBe('"a" is read-only and cannot be deleted.')
    expect(store.getState().error).toBeNull()
  })

  // https://github.com/cybersemics/em/issues/5491
  it('deletes the thought after an import replaced the empty thought that had the cursor', async () => {
    store.dispatch([importText({ text: '- a\n- b' }), setCursor(['a']), toggleNote()])

    // A multi-line import into an empty thought deletes it and adds each line as a new thought. Delete then restores the
    // cursor from before the newThought that added the first line, which is the thought the import deleted.
    store.dispatch(importData({ path: store.getState().cursor as SimplePath, text: 'first line\nsecond line' }))
    await vi.runOnlyPendingTimersAsync()

    executeCommand(deleteCommand, { store })

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - b`)
  })

  // https://github.com/cybersemics/em/issues/5856
  it('names an empty thought as empty thought in the alert', () => {
    store.dispatch(newThought({ value: '' }))

    executeCommand(deleteCommand, { store })

    expect(store.getState().alert?.value).toBe('Deleted empty thought')
  })

  // https://github.com/cybersemics/em/issues/3533
  describe('alert', () => {
    it('names the deleted thought', () => {
      store.dispatch([
        importText({
          text: `
            - a
            - b
          `,
        }),
        setCursor(['a']),
      ])

      executeCommand(deleteCommand, { store })

      expect(store.getState().alert?.value).toBe('Deleted "a"')
    })

    it('counts all subthoughts of the deleted thought', () => {
      store.dispatch([
        importText({
          text: `
            - a
              - b
                - c
              - d
            - e
          `,
        }),
        setCursor(['a']),
      ])

      executeCommand(deleteCommand, { store })

      expect(store.getState().alert?.value).toBe('Deleted "a" and 3 subthoughts.')
    })

    it('omits the count when some subthoughts are still in storage', async () => {
      store.dispatch(importText({ text: '- Keep\n- Project\n  - Phase\n    - Task\n      - Item' }))
      await waitForThoughtspaceIdle()
      store.dispatch(clear())
      await store.dispatch(pull([HOME_TOKEN], { maxDepth: 1 }))
      store.dispatch([setCursor(['Keep']), addMulticursor(['Project'])])

      executeCommandWithMulticursor(deleteCommand, { store, type: 'commandCenter' })

      expect(store.getState().alert?.value).toBe('Deleted "Project" and its subthoughts.')
    })

    it('uses the singular for one subthought', () => {
      store.dispatch([
        importText({
          text: `
            - a
              - b
          `,
        }),
        setCursor(['a']),
      ])

      executeCommand(deleteCommand, { store })

      expect(store.getState().alert?.value).toBe('Deleted "a" and 1 subthought.')
    })

    it('does not count hidden subthoughts', () => {
      store.dispatch([
        importText({
          text: `
            - a
              - =note
                - hello
              - b
          `,
        }),
        setCursor(['a']),
      ])

      executeCommand(deleteCommand, { store })

      expect(store.getState().alert?.value).toBe('Deleted "a" and 1 subthought.')
    })

    it('counts attributes when hidden thoughts are shown', () => {
      store.dispatch([
        importText({
          text: `
            - a
              - =note
                - hello
              - b
          `,
        }),
        toggleHiddenThoughts(),
        setCursor(['a']),
      ])

      executeCommand(deleteCommand, { store })

      expect(store.getState().alert?.value).toBe('Deleted "a" and 3 subthoughts.')
    })

    it('quotes only the text of a deleted note', () => {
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

      executeCommand(deleteCommand, { store })

      expect(store.getState().alert?.value).toBe('Deleted note "hello"')
    })

    it('is the same when activated by gesture', () => {
      store.dispatch([
        importText({
          text: `
            - a
              - b
                - c
              - d
            - e
          `,
        }),
        setCursor(['a']),
      ])

      executeCommandWithMulticursor(deleteCommand, { store, type: 'gesture' })

      expect(store.getState().alert?.value).toBe('Deleted "a" and 3 subthoughts.')
    })

    it('is the same when a single thought is selected', () => {
      store.dispatch([
        importText({
          text: `
            - a
              - b
                - c
              - d
            - e
          `,
        }),
        setCursor(['a']),
        addMulticursor(['a']),
      ])

      executeCommandWithMulticursor(deleteCommand, { store, type: 'commandCenter' })

      expect(store.getState().alert?.value).toBe('Deleted "a" and 3 subthoughts.')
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

      executeCommandWithMulticursor(deleteCommand, { store, type: 'commandCenter' })

      expect(store.getState().alert?.value).toBe('Deleted 2 thoughts.')
    })

    it('counts the subthoughts of all selected thoughts', () => {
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

      executeCommandWithMulticursor(deleteCommand, { store, type: 'commandCenter' })

      expect(store.getState().alert?.value).toBe('Deleted 2 thoughts and 3 subthoughts.')
    })

    it('does not count hidden subthoughts of the selected thoughts', () => {
      store.dispatch([
        importText({
          text: `
            - a
              - =note
                - hello
            - b
              - c
            - d
          `,
        }),
        setCursor(['a']),
        addMulticursor(['a']),
        addMulticursor(['b']),
      ])

      executeCommandWithMulticursor(deleteCommand, { store, type: 'commandCenter' })

      expect(store.getState().alert?.value).toBe('Deleted 2 thoughts and 1 subthought.')
    })

    it('counts a selected subthought of a selected thought only once', () => {
      store.dispatch([
        importText({
          text: `
            - a
              - b
                - c
              - d
            - e
          `,
        }),
        setCursor(['a']),
        addMulticursor(['a']),
        addMulticursor(['a', 'b']),
      ])

      executeCommandWithMulticursor(deleteCommand, { store, type: 'commandCenter' })

      expect(store.getState().alert?.value).toBe('Deleted 2 thoughts and 2 subthoughts.')
    })

    it('does not count a selected read-only thought or its subthoughts', () => {
      store.dispatch([
        importText({
          text: `
            - a
              - =readonly
              - b
            - c
              - d
            - e
            - f
          `,
        }),
        setCursor(['a']),
        addMulticursor(['a']),
        addMulticursor(['c']),
        addMulticursor(['e']),
      ])

      executeCommandWithMulticursor(deleteCommand, { store, type: 'commandCenter' })

      expect(store.getState().alert?.value).toBe(
        'Deleted 2 thoughts and 1 subthought. "a" is read-only and cannot be deleted.',
      )
    })

    it('names both thoughts when one is deleted and the other is read-only', () => {
      store.dispatch([
        importText({
          text: `
            - a
              - =readonly
            - b
              - c
            - d
          `,
        }),
        setCursor(['a']),
        addMulticursor(['a']),
        addMulticursor(['b']),
      ])

      executeCommandWithMulticursor(deleteCommand, { store, type: 'commandCenter' })

      expect(store.getState().alert?.value).toBe(
        'Deleted "b" and 1 subthought. "a" is read-only and cannot be deleted.',
      )
    })

    it('alerts rather than raising an error when the thought is read-only', () => {
      store.dispatch([
        importText({
          text: `
            - a
              - =readonly
          `,
        }),
        setCursor(['a']),
      ])

      executeCommandWithMulticursor(deleteCommand, { store, type: 'commandCenter' })

      expect(store.getState().alert?.value).toBe('"a" is read-only and cannot be deleted.')
      expect(store.getState().error).toBeNull()
    })

    it('counts the read-only thoughts when all selected thoughts are read-only', () => {
      store.dispatch([
        importText({
          text: `
            - a
              - =readonly
            - b
              - =readonly
          `,
        }),
        setCursor(['a']),
        addMulticursor(['a']),
        addMulticursor(['b']),
      ])

      executeCommandWithMulticursor(deleteCommand, { store, type: 'commandCenter' })

      expect(store.getState().alert?.value).toBe('2 thoughts are read-only and cannot be deleted.')
      expect(store.getState().error).toBeNull()
    })

    it('ends the first sentence when the deleted thought has no subthoughts', () => {
      store.dispatch([
        importText({
          text: `
            - a
              - =readonly
            - b
          `,
        }),
        setCursor(['a']),
        addMulticursor(['a']),
        addMulticursor(['b']),
      ])

      executeCommandWithMulticursor(deleteCommand, { store, type: 'commandCenter' })

      expect(store.getState().alert?.value).toBe('Deleted "b". "a" is read-only and cannot be deleted.')
    })

    it('names a context and counts its subthoughts in the context view', () => {
      store.dispatch([
        importText({
          text: `
            - a
              - m
            - b
              - m
                - x
          `,
        }),
        setCursor(['a', 'm']),
        toggleContextView(),
        setCursor(['a', 'm', 'b']),
      ])

      executeCommand(deleteCommand, { store })

      expect(store.getState().alert?.value).toBe('Deleted "m" and 1 subthought from b.')
    })
  })

  describe('multicursor', () => {
    it('omits the combined count when one selected branch is partially loaded', async () => {
      store.dispatch(importText({ text: '- Keep\n- Project\n  - Phase\n    - Task\n      - Item\n- More' }))
      await waitForThoughtspaceIdle()
      store.dispatch(clear())
      await store.dispatch(pull([HOME_TOKEN], { maxDepth: 1 }))
      store.dispatch([setCursor(['Keep']), addMulticursor(['Project']), addMulticursor(['More'])])

      executeCommandWithMulticursor(deleteCommand, { store, type: 'commandCenter' })

      expect(store.getState().alert?.value).toBe('Deleted 2 thoughts and their subthoughts.')
    })

    it('deletes multiple thoughts', async () => {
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

      executeCommandWithMulticursor(deleteCommand, { store })

      const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')

      const expectedOutput = `- ${HOME_TOKEN}
  - a
  - d`

      expect(exported).toEqual(expectedOutput)
    })

    it('deletes thoughts at different levels', async () => {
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

      executeCommandWithMulticursor(deleteCommand, { store })

      const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')

      const expectedOutput = `- ${HOME_TOKEN}
  - a
    - c
  - d
    - e`

      expect(exported).toEqual(expectedOutput)
    })

    it('does not delete read-only thoughts', async () => {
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

      executeCommandWithMulticursor(deleteCommand, { store })

      const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')

      const expectedOutput = `- ${HOME_TOKEN}
  - a
    - =readonly
  - b
  - c
    - =readonly`

      expect(exported).toEqual(expectedOutput)
    })
  })
})
