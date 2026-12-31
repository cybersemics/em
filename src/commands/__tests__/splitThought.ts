import { screen } from '@testing-library/dom'
import userEvent from '@testing-library/user-event'
import { act } from 'react'
import { importTextActionCreator as importText } from '../../actions/importText'
import { newThoughtActionCreator as newThought } from '../../actions/newThought'
import { commandEmitter } from '../../commands'
import { HOME_TOKEN } from '../../constants'
import exportContext from '../../selectors/exportContext'
import store from '../../stores/app'
import createTestApp, { cleanupTestApp } from '../../test-helpers/createTestApp'
import dispatch from '../../test-helpers/dispatch'
import findThoughtByText from '../../test-helpers/queries/findThoughtByText'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'

beforeEach(createTestApp)
afterEach(cleanupTestApp)

it('split thought after non-word character', async () => {
  act(() =>
    store.dispatch([
      newThought({
        value: '*test',
      }),
      {
        type: 'splitThought',
        splitResult: {
          left: '*',
          right: 'test',
        },
      },
    ]),
  )

  await act(vi.runOnlyPendingTimersAsync)

  // ensure that the Lexeme is not duplicated since it is the same as the source thought
  expect(() => screen.getByText('2')).toThrow('Unable to find an element')
})

// https://github.com/cybersemics/em/issues/6626
it.each([
  { attribute: '=readonly', message: '"ab" is read-only and cannot be split.' },
  { attribute: '=uneditable', message: '"ab" is uneditable and cannot be split.' },
])('alerts instead of splitting a $attribute thought', async ({ attribute, message }) => {
  await dispatch([
    importText({
      text: `
        - ab
          - ${attribute}
      `,
    }),
    setCursor(['ab']),
  ])
  await act(vi.runAllTimersAsync)
  const trigger = vi.spyOn(commandEmitter, 'trigger')

  const editable = (await findThoughtByText('ab'))!
  const user = userEvent.setup({ delay: null })
  await user.click(editable)
  await user.keyboard('{Home}{ArrowRight}{Enter}')
  await act(vi.runAllTimersAsync)

  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - ab
    - ${attribute}`)
  expect(screen.getByTestId('alert-content')).toHaveTextContent(message)
  // a blocked split must not earn a practice rep
  expect(trigger).not.toHaveBeenCalledWith('commandSucceeded', expect.anything())
})
