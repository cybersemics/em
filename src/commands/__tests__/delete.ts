import { screen } from '@testing-library/dom'
import { act } from 'react'
import { importTextActionCreator as importText } from '../../actions/importText'
import { newThoughtActionCreator as newThought } from '../../actions/newThought'
import { executeCommand, executeCommandWithMulticursor } from '../../commands'
import { HOME_TOKEN } from '../../constants'
import exportContext from '../../selectors/exportContext'
import store from '../../stores/app'
import { addMulticursorAtFirstMatchActionCreator as addMulticursor } from '../../test-helpers/addMulticursorAtFirstMatch'
import createTestApp, { cleanupTestApp } from '../../test-helpers/createTestApp'
import initStore from '../../test-helpers/initStore'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import composeAlert from '../../util/composeAlert'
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

  // https://github.com/cybersemics/em/issues/5856
  it('names an empty thought as empty thought in the alert', () => {
    store.dispatch(newThought({ value: '' }))

    executeCommand(deleteCommand, { store })

    expect(store.getState().alert?.value).toEqual(composeAlert`Permanently deleted empty thought`)
  })

  it('keeps the thought whole in the alert', () => {
    store.dispatch([
      importText({
        text: `
          - a thought far longer than sixteen characters
        `,
      }),
      setCursor(['a thought far longer than sixteen characters']),
    ])

    executeCommand(deleteCommand, { store })

    expect(store.getState().alert?.value).toEqual(
      composeAlert`Permanently deleted ${{ thought: 'a thought far longer than sixteen characters' }}`,
    )
  })

  it('names a note by its first child in the alert', () => {
    store.dispatch([
      importText({
        text: `
          - a
            - =note
              - a note far longer than sixteen characters
        `,
      }),
      setCursor(['a', '=note']),
    ])

    executeCommand(deleteCommand, { store })

    expect(store.getState().alert?.value).toEqual(
      composeAlert`Permanently deleted note ${{ thought: 'a note far longer than sixteen characters' }}`,
    )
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
