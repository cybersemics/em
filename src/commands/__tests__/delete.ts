import { screen } from '@testing-library/dom'
import { act } from 'react'
import SimplePath from '../../@types/SimplePath'
import importData from '../../actions/importData'
import { importTextActionCreator as importText } from '../../actions/importText'
import { newThoughtActionCreator as newThought } from '../../actions/newThought'
import { toggleNoteActionCreator as toggleNote } from '../../actions/toggleNote'
import { executeCommand, executeCommandWithMulticursor } from '../../commands'
import { HOME_TOKEN } from '../../constants'
import exportContext from '../../selectors/exportContext'
import store from '../../stores/app'
import { addMulticursorAtFirstMatchActionCreator as addMulticursor } from '../../test-helpers/addMulticursorAtFirstMatch'
import createTestApp, { cleanupTestApp } from '../../test-helpers/createTestApp'
import initStore from '../../test-helpers/initStore'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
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
      expect(popupValue.textContent).toBe('Permanently deleted test')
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
    expect(store.getState().alert?.value).toBe('Permanently deleted a')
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
    expect(store.getState().error).toBe('"a" is read-only and cannot be deleted.')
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

    expect(store.getState().alert?.value).toBe('Permanently deleted empty thought')
  })

  describe('multicursor', () => {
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
