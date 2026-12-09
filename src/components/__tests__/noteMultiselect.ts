import { fireEvent } from '@testing-library/react'
import { act } from 'react'
import { importTextActionCreator as importText } from '../../actions/importText'
import hasMulticursor from '../../selectors/hasMulticursor'
import store from '../../stores/app'
import { addMulticursorAtFirstMatchActionCreator as addMulticursor } from '../../test-helpers/addMulticursorAtFirstMatch'
import createTestApp, { cleanupTestApp } from '../../test-helpers/createTestApp'
import dispatch from '../../test-helpers/dispatch'
import multicursorValues from '../../test-helpers/multicursorValues'
import findThoughtByText from '../../test-helpers/queries/findThoughtByText'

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

  // A note on main is a contenteditable of its own, which the browser focuses on mousedown before the click.
  const note = (await findThoughtByText('Note C'))!
  let mouseDownAllowed = false
  await act(async () => {
    mouseDownAllowed = fireEvent.mouseDown(note)
    if (mouseDownAllowed) note.focus()
    fireEvent.click(note)
  })
  await act(vi.runOnlyPendingTimersAsync)

  expect(mouseDownAllowed).toBe(true)
  expect(document.activeElement?.getAttribute('aria-label')).toBe('note-editable')
  expect(store.getState().isKeyboardOpen).toBe(true)
  expect(hasMulticursor(store.getState())).toBe(false)
})

describe('a multiselect click on a note acts on the thought it belongs to', () => {
  beforeEach(async () => {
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
    ])
    await act(vi.runOnlyPendingTimersAsync)
  })

  // https://github.com/cybersemics/em/issues/6501
  it('Ctrl + click on a note adds the thought it belongs to to the multiselection', async () => {
    await dispatch(addMulticursor(['b']))

    const note = (await findThoughtByText('Note C'))!
    await act(async () => {
      fireEvent.mouseDown(note, { ctrlKey: true })
      fireEvent.click(note, { ctrlKey: true })
    })
    await act(vi.runOnlyPendingTimersAsync)

    expect(multicursorValues()).toEqual(['b', 'c'])
  })

  it('Shift + click on a note selects the thoughts up to the thought it belongs to', async () => {
    await dispatch(addMulticursor(['a']))

    const note = (await findThoughtByText('Note C'))!
    await act(async () => {
      fireEvent.mouseDown(note, { shiftKey: true })
      fireEvent.click(note, { shiftKey: true })
    })
    await act(vi.runOnlyPendingTimersAsync)

    expect(multicursorValues()).toEqual(['a', 'b', 'c'])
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
  /** Returns the editable of the note of c. */
  const noteOfC = () => {
    const notes = [...document.querySelectorAll<HTMLElement>('[aria-label="note-editable"]')]
    const note = notes.find(
      note => note.closest('[aria-label="child"]')?.querySelector('[data-editable]')?.textContent === 'c',
    )
    if (!note) throw new Error('The note of c is not rendered.')
    return note
  }

  beforeEach(async () => {
    await dispatch([importText({ text }), addMulticursor([...context, 'b'])])
    await act(vi.runOnlyPendingTimersAsync)
  })

  // https://github.com/cybersemics/em/issues/6501
  it('Ctrl + click adds the thought to the multiselection', async () => {
    const note = noteOfC()
    await act(async () => {
      if (fireEvent.mouseDown(note, { ctrlKey: true })) note.focus()
      fireEvent.click(note, { ctrlKey: true })
    })
    await act(vi.runOnlyPendingTimersAsync)

    expect(multicursorValues()).toEqual(['b', 'c'])
  })

  it('Shift + click selects the thoughts up to the thought', async () => {
    const note = noteOfC()
    await act(async () => {
      if (fireEvent.mouseDown(note, { shiftKey: true })) note.focus()
      fireEvent.click(note, { shiftKey: true })
    })
    await act(vi.runOnlyPendingTimersAsync)

    expect(multicursorValues()).toEqual(['b', 'c'])
  })
})
