import userEvent from '@testing-library/user-event'
import { act } from 'react'
import { importTextActionCreator as importText } from '../../actions/importText'
import { addMulticursorAtFirstMatchActionCreator as addMulticursor } from '../../test-helpers/addMulticursorAtFirstMatch'
import createTestApp, { cleanupTestApp } from '../../test-helpers/createTestApp'
import dispatch from '../../test-helpers/dispatch'
import getBulletByContext from '../../test-helpers/queries/getBulletByContext'
import getNoteByContext from '../../test-helpers/queries/getNoteByContext'

beforeEach(createTestApp)
afterEach(cleanupTestApp)

// Parity with main for the first #5491 PR. Remove when notes become draggable, droppable and selectable (#5491).
it('a click on a note during a multiselection edits the note and ends the multiselection', async () => {
  await dispatch([
    importText({
      text: `
        - a
        - b
        - c
          - =note
            - Note C
        - d
      `,
    }),
    addMulticursor(['a']),
    addMulticursor(['b']),
    addMulticursor(['d']),
  ])
  await act(vi.runOnlyPendingTimersAsync)
  expect(getBulletByContext(['a'])).toHaveAttribute('data-highlighted', 'true')
  expect(getBulletByContext(['b'])).toHaveAttribute('data-highlighted', 'true')
  expect(getBulletByContext(['d'])).toHaveAttribute('data-highlighted', 'true')

  const user = userEvent.setup({ delay: null })
  await user.click(getNoteByContext(['c']))
  await act(vi.runOnlyPendingTimersAsync)

  expect(document.activeElement?.getAttribute('aria-label')).toBe('note-editable')
  expect(getBulletByContext(['a'])).toHaveAttribute('data-highlighted', 'false')
  expect(getBulletByContext(['b'])).toHaveAttribute('data-highlighted', 'false')
  expect(getBulletByContext(['d'])).toHaveAttribute('data-highlighted', 'false')
})

describe('a multiselect click on a note acts on the thought it belongs to', () => {
  // https://github.com/cybersemics/em/issues/6501
  it('Ctrl + click on a note adds the thought it belongs to to the multiselection', async () => {
    await dispatch([
      importText({
        text: `
          - a
          - b
          - c
            - =note
              - Note C
        `,
      }),
      addMulticursor(['b']),
    ])
    await act(vi.runOnlyPendingTimersAsync)

    const user = userEvent.setup({ delay: null })
    await user.keyboard('{Control>}')
    await user.click(getNoteByContext(['c']))
    await user.keyboard('{/Control}')
    await act(vi.runOnlyPendingTimersAsync)

    expect(getBulletByContext(['a'])).toHaveAttribute('data-highlighted', 'false')
    expect(getBulletByContext(['b'])).toHaveAttribute('data-highlighted', 'true')
    expect(getBulletByContext(['c'])).toHaveAttribute('data-highlighted', 'true')
  })

  it('Shift + click on a note selects the thoughts up to the thought it belongs to', async () => {
    await dispatch([
      importText({
        text: `
          - a
          - b
          - c
            - =note
              - Note C
        `,
      }),
      addMulticursor(['a']),
    ])
    await act(vi.runOnlyPendingTimersAsync)

    const user = userEvent.setup({ delay: null })
    await user.keyboard('{Shift>}')
    await user.click(getNoteByContext(['c']))
    await user.keyboard('{/Shift}')
    await act(vi.runOnlyPendingTimersAsync)

    expect(getBulletByContext(['a'])).toHaveAttribute('data-highlighted', 'true')
    expect(getBulletByContext(['b'])).toHaveAttribute('data-highlighted', 'true')
    expect(getBulletByContext(['c'])).toHaveAttribute('data-highlighted', 'true')
  })
})

// Path-based and inherited notes are rendered by the Note component, within the row of the thought they belong to.
describe.each([
  [
    'a path-based note',
    `
      - b
      - c
        - =note
          - =path
            - x
        - x
          - Note C
    `,
    [] as string[],
  ],
  [
    'an inherited note',
    `
      - p
        - =children
          - =note
            - Note C
        - b
        - c
    `,
    ['p'],
  ],
])('a multiselect click on %s acts on the thought it belongs to', (_description, text, context) => {
  // https://github.com/cybersemics/em/issues/6501
  it('Ctrl + click adds the thought to the multiselection', async () => {
    await dispatch([importText({ text }), addMulticursor([...context, 'b'])])
    await act(vi.runOnlyPendingTimersAsync)

    const user = userEvent.setup({ delay: null })
    await user.keyboard('{Control>}')
    await user.click(getNoteByContext([...context, 'c']))
    await user.keyboard('{/Control}')
    await act(vi.runOnlyPendingTimersAsync)

    expect(getBulletByContext([...context, 'b'])).toHaveAttribute('data-highlighted', 'true')
    expect(getBulletByContext([...context, 'c'])).toHaveAttribute('data-highlighted', 'true')
  })

  it('Shift + click selects the thoughts up to the thought', async () => {
    await dispatch([importText({ text }), addMulticursor([...context, 'b'])])
    await act(vi.runOnlyPendingTimersAsync)

    const user = userEvent.setup({ delay: null })
    await user.keyboard('{Shift>}')
    await user.click(getNoteByContext([...context, 'c']))
    await user.keyboard('{/Shift}')
    await act(vi.runOnlyPendingTimersAsync)

    expect(getBulletByContext([...context, 'b'])).toHaveAttribute('data-highlighted', 'true')
    expect(getBulletByContext([...context, 'c'])).toHaveAttribute('data-highlighted', 'true')
  })
})
