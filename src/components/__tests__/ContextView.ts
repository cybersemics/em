import {
  findAllByLabelText,
  findByLabelText,
  fireEvent,
  queryByLabelText,
  queryByText,
  screen,
} from '@testing-library/dom'
import userEvent from '@testing-library/user-event'
import { act } from 'react'
import { alertActionCreator as alert } from '../../actions/alert'
import { editThoughtActionCreator as editThought } from '../../actions/editThought'
import generateEmoji from '../../actions/generateEmoji'
import { importTextActionCreator as importText } from '../../actions/importText'
import { toggleContextViewActionCreator as toggleContextView } from '../../actions/toggleContextView'
import { undoActionCreator } from '../../actions/undo'
import { executeCommand } from '../../commands'
import clearThoughtCommand from '../../commands/clearThought'
import generateThoughtCommand from '../../commands/generateThought'
import { ABSOLUTE_TOKEN, HOME_TOKEN } from '../../constants'
import * as selection from '../../device/selection'
import contextToPath from '../../selectors/contextToPath'
import exportContext from '../../selectors/exportContext'
import simplifyPath from '../../selectors/simplifyPath'
import store from '../../stores/app'
import distractionFreeTypingStore from '../../stores/distractionFreeTypingStore'
import editingValueStore from '../../stores/editingValueStore'
import freeThoughtsThresholdStore from '../../stores/freeThoughtsThresholdStore'
import click from '../../test-helpers/click'
import createTestApp, { cleanupTestApp } from '../../test-helpers/createTestApp'
import dispatch from '../../test-helpers/dispatch'
import expectPathToEqual from '../../test-helpers/expectPathToEqual'
import findAllThoughtsByText from '../../test-helpers/queries/findAllThoughtsByText'
import findSubthoughts from '../../test-helpers/queries/findSubthoughts'
import findThoughtByText from '../../test-helpers/queries/findThoughtByText'
import getClosestByLabel from '../../test-helpers/queries/getClosestByLabel'
import queryThoughtByText from '../../test-helpers/queries/queryThoughtByText'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import series from '../../util/series'

beforeEach(createTestApp)
afterEach(cleanupTestApp)

it('Clicking a context moves the cursor to that context', async () => {
  await dispatch([
    importText({
      text: `
          - a1
            - a2
              - a3
                - m
                  - x
          - b1
            - b2
              - b3
                - m
                  - y
      `,
    }),
    setCursor(['a1', 'a2', 'a3', 'm']),
    toggleContextView(),
  ])

  await act(vi.runOnlyPendingTimersAsync)

  // select each context in the context view
  const contextBreadcrumbs = document.querySelectorAll('[aria-label="context-breadcrumbs"]')

  // find the context that contains b2 (ignoring context order)
  const contextLink = (
    await Promise.all(
      Array.from(contextBreadcrumbs).map(async el => queryByText(el as HTMLElement, 'b2', { exact: true })),
    )
  ).find(Boolean)!

  expect(contextLink).toBeTruthy()

  // click the context link
  const user = userEvent.setup({ delay: null })
  await user.click(contextLink)

  await act(vi.runOnlyPendingTimersAsync)

  // cursor should exist
  const cursor = store.getState().cursor!
  expect(cursor).toBeTruthy()

  // cursor should be on the context that was clicked
  const state = store.getState()
  expectPathToEqual(state, state.cursor, ['b1', 'b2'])
})

it('render home icon as breadcrumbs for each context whose parent is the home context', async () => {
  await dispatch([
    importText({
      text: `
        - a
          - m
        - b
          - m
      `,
    }),
    setCursor(['a', 'm']),
    toggleContextView(),
  ])

  await act(vi.runOnlyPendingTimersAsync)

  const tree = screen.getAllByLabelText('tree-node').map(node => {
    const breadcrumbs = queryByLabelText(node, 'context-breadcrumbs')
    return {
      value: queryByLabelText(node, 'thought')?.textContent,
      homeBreadcrumbs: !!breadcrumbs && !!queryByLabelText(breadcrumbs, 'home'),
    }
  })

  // The contexts a and b are both direct children of the home context, so each renders the home icon as its breadcrumbs.
  expect(tree).toEqual([
    { value: 'a', homeBreadcrumbs: false },
    { value: 'm', homeBreadcrumbs: false },
    { value: 'a', homeBreadcrumbs: true },
    { value: 'b', homeBreadcrumbs: true },
    { value: 'b', homeBreadcrumbs: false },
  ])
})

// https://github.com/cybersemics/em/issues/5857
it('show the no-other-contexts placeholder only while its thought is expanded', async () => {
  await dispatch([
    importText({
      text: `
        - aaa
        - aaa
      `,
    }),
  ])
  await act(vi.runOnlyPendingTimersAsync)

  const user = userEvent.setup({ delay: null })
  const [first, second] = await findAllThoughtsByText('aaa')

  // turn on the context view of the first aaa
  await user.click(first)
  await click('[data-testid="toolbar-icon"][aria-label="Open Portal"]')
  await act(vi.runOnlyPendingTimersAsync)

  // set the cursor on the second aaa and edit it to aaap, which leaves the first aaa with no other contexts
  await user.click(second)
  await user.type(second, 'p', { initialSelectionStart: 'aaa'.length })
  await act(vi.runOnlyPendingTimersAsync)

  const aaap = (await findThoughtByText('aaap'))!
  expect(screen.queryByText('This thought is not found in any other contexts', { exact: false })).toBeNull()

  // the placeholder returns when the first aaa is expanded
  await user.click(first)
  await act(vi.runOnlyPendingTimersAsync)
  expect(screen.getByText('This thought is not found in any other contexts', { exact: false })).toBeInTheDocument()

  // the placeholder disappears again when the cursor leaves the first aaa
  await user.click(aaap)
  await act(vi.runOnlyPendingTimersAsync)
  expect(screen.queryByText('This thought is not found in any other contexts', { exact: false })).toBeNull()
})

describe('freeThoughts', () => {
  // Lower freeThoughtsThreshold to 0 so freeThoughts deallocates any thought that is not explicitly preserved. Restored by createTestApp's resetStores before the next test.
  beforeEach(() => {
    freeThoughtsThresholdStore.update(0)
  })

  it('Do not deallocate tangential contexts children', async () => {
    await dispatch([
      importText({
        text: `
          - a
            - m
          - d
            - e
              - f
                - m
                  - y
                    - y1
                  - z
                    - z1
        `,
      }),
      setCursor(['a', 'm']),
      toggleContextView(),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    // Wait for freeThoughts to run before moving the cursor to a/m~/f.
    // Do not dispatch setCursor in the same batch.
    // Otherwise the new state.expanded will incidentally preserve y1 and z1, resulting in a false negative
    await dispatch([setCursor(['a', 'm', 'f'])])

    await act(vi.runOnlyPendingTimersAsync)

    // Wait for a/m~/f/y to be visible
    const y1 = await findThoughtByText('y')
    expect(y1).toBeTruthy()

    // Assert that there are no pending thoughts
    expect(document.querySelectorAll('[data-pending=true]').length).toBe(0)
  })
})

// TODO: Broke after LayoutTree
describe.skip('render', () => {
  it('activate toggleContextView', async () => {
    store.dispatch([
      importText({
        text: `
          - a
            - m
          - b
            - m
        `,
      }),
      setCursor(['a', 'm']),
      toggleContextView(),
    ])
  })

  it('show all the contexts in which a thought exists', async () => {
    store.dispatch([
      importText({
        text: `
          - a
            - m
          - b
            - m
        `,
      }),
      setCursor(['a', 'm']),
      toggleContextView(),
    ])

    const thoughtM = await findThoughtByText('m')
    const thoughtContainerM = getClosestByLabel(thoughtM, 'child')

    const thoughtsA = await findAllThoughtsByText('a', thoughtContainerM)
    expect(thoughtsA).toHaveLength(1)

    const thoughtsB = await findAllThoughtsByText('b', thoughtContainerM)
    expect(thoughtsB).toHaveLength(1)
  })

  it('do not expand contexts when cursor is on the context view', async () => {
    store.dispatch([
      importText({
        text: `
          - a
            - m
              - x
          - b
            - m
              - y
        `,
      }),
      setCursor(['a', 'm']),
      toggleContextView(),
    ])

    const thoughtM = await findThoughtByText('m')
    const thoughtContainerM = getClosestByLabel(thoughtM, 'child')

    const thoughtX = await queryThoughtByText('x', thoughtContainerM)
    expect(thoughtX).toBeNull()

    const thoughtsY = await queryThoughtByText('y', thoughtContainerM)
    expect(thoughtsY).toBeNull()
  })

  it('expand cursor on a cyclic context (the context on which the context view is activated)', async () => {
    store.dispatch([
      importText({
        text: `
          - a
            - m
              - x
          - b
            - m
              - y
        `,
      }),
      setCursor(['a']),
      setCursor(['a', 'm']),
      toggleContextView(),
      setCursor(['a', 'm', 'a']),
    ])

    const thoughtM = await findThoughtByText('m')
    const thoughtContainerM = getClosestByLabel(thoughtM, 'child')

    const thoughtX = await findThoughtByText('x', thoughtContainerM)
    expect(thoughtX).toBeTruthy()

    const thoughtsY = await queryThoughtByText('y', thoughtContainerM)
    expect(thoughtsY).toBeNull()
  })

  it('expand cursor on a tangential context (from a different part of the hierarchy)', async () => {
    store.dispatch([
      importText({
        text: `
          - a
            - m
              - x
          - b
            - m
              - y
        `,
      }),
      setCursor(['a']),
      setCursor(['a', 'm']),
      toggleContextView(),
      setCursor(['a', 'm', 'b']),
    ])

    const thoughtM = await findThoughtByText('m')
    const thoughtContainerM = getClosestByLabel(thoughtM, 'child')

    const thoughtX = await queryThoughtByText('x', thoughtContainerM)
    expect(thoughtX).toBeNull()

    const thoughtsY = await queryThoughtByText('y', thoughtContainerM)
    expect(thoughtsY).toBeTruthy()
  })

  it('show instructions when thought exists in not found in any other contexts', async () => {
    store.dispatch([
      importText({
        text: `
          - a
        `,
      }),
      setCursor(['a']),
      toggleContextView(),
    ])

    // only search for first part of text since the whole text consists of several text nodes
    const instructions = await screen.findAllByText('This thought is not found in any other contexts', { exact: false })
    expect(instructions).toHaveLength(1)
  })

  it('change bullet to no fill', async () => {
    store.dispatch([
      importText({
        text: `
          - a
        `,
      }),
      setCursor(['a']),
      toggleContextView(),
    ])

    const bulletGlyph = await screen.findByLabelText('bullet-glyph')
    expect(bulletGlyph).toHaveAttribute('fill', 'none')
  })

  it.skip('show breadcrumbs for each thought context', async () => {
    store.dispatch([
      importText({
        text: `
          - a
            - b
              - m
                - x
          - c
            - d
              - e
                - m
                  - y
        `,
      }),
      setCursor(['a', 'b', 'm']),
      toggleContextView(),
    ])

    const subthoughts = await findSubthoughts('m')

    const breadcrumbsAB = await findAllByLabelText(subthoughts[0], 'context-breadcrumbs')
    expect(breadcrumbsAB[0]).toHaveTextContent('a')

    const breadcrumbsCDE = await findAllByLabelText(subthoughts[1], 'context-breadcrumbs')
    expect(breadcrumbsCDE[0]).toHaveTextContent('c • d')
  })

  it('render home icon as thought for each thought in the home context', async () => {
    store.dispatch([
      importText({
        text: `
          - a
            - b
              - m
          - m
        `,
      }),
      setCursor(['a', 'b', 'm']),
      toggleContextView(),
    ])

    const subthoughts = await findSubthoughts('m')

    // first context should render home icon
    const thoughtB = await findByLabelText(subthoughts[0], 'thought')
    const homeIconB = await findAllByLabelText(thoughtB, 'home')
    expect(homeIconB).toHaveLength(1)

    // second context a/b should not render home icon
    const thoughtA = await findByLabelText(subthoughts[1], 'thought')
    const homeIconA = await queryByLabelText(thoughtA, 'home')
    expect(homeIconA).toBeNull()
  })

  it('render correct superscript on contexts', async () => {
    store.dispatch([
      importText({
        /*

        Superscripts:

        - m: 2
        - a: 3
        - b: 4

        */

        text: `
          - a
            - m
              - x
          - b
            - m
          - c
            - a
            - b
          - d
            - a
            - b
          - e
            - b
        `,
      }),
      setCursor(['a', 'm']),
      toggleContextView(),
    ])

    const subthoughtsM = await findSubthoughts('m')

    const superscriptA = subthoughtsM[0].querySelector('sup')
    expect(superscriptA).toHaveTextContent('3')

    const superscriptB = subthoughtsM[1].querySelector('sup')
    expect(superscriptB).toHaveTextContent('4')
  })

  it('sort contexts by ancestors (breadcrumbs)', async () => {
    store.dispatch([
      importText({
        text: `
          - b
            - b1
              - m
          - a
            - a1
              - m
        `,
      }),
      setCursor(['b', 'b1', 'm']),
      toggleContextView(),
    ])

    const subthoughts = await findSubthoughts('m')

    // get the textContent of each context's breadcrumbs in order
    const breadcrumbsText = await series(
      subthoughts.map(subthought => async () => {
        const breadcrumbs = await findByLabelText(subthought, 'context-breadcrumbs')
        return breadcrumbs.textContent
      }),
    )

    expect(breadcrumbsText).toEqual(['a', 'b'])
  })

  it('sort contexts by ancestors with different depths', async () => {
    store.dispatch([
      importText({
        text: `
          - c
            - a1
              - m
          - b
            - x
              - m
          - a
            - d
              - g
                - m
              - e
                - f
                  - m
        `,
      }),
      setCursor(['c', 'a1', 'm']),
      toggleContextView(),
    ])

    const subthoughts = await findSubthoughts('m')

    // get the textContent of each context's breadcrumbs in order
    const breadcrumbsText = await series(
      subthoughts.map(subthought => async () => {
        const breadcrumbs = await findByLabelText(subthought, 'context-breadcrumbs')
        return breadcrumbs.textContent
      }),
    )

    expect(breadcrumbsText).toEqual(['a • d', 'a • d • e', 'b', 'c'])
  })

  it('sort contexts within the same ancestor by value', async () => {
    store.dispatch([
      importText({
        text: `
          - a
            - b
              - d
                - m
              - c
                - m
        `,
      }),
      setCursor(['a', 'b', 'd', 'm']),
      toggleContextView(),
    ])

    const subthoughts = await findSubthoughts('m')

    // get the breadcrumbs and textContent of each context in order
    const breadcrumbsText = await series(
      subthoughts.map(subthought => async () => {
        const thought = await findByLabelText(subthought, 'thought')
        return thought.textContent
      }),
    )

    expect(breadcrumbsText).toEqual(['c', 'd'])
  })

  it('Expand grandchildren of contexts', async () => {
    store.dispatch([
      importText({
        text: `
          - a
            - m
              - x
                - x1
          - b
            - m
              - y
                - y1
        `,
      }),
      setCursor(['a', 'm']),
      toggleContextView(),
      setCursor(['a', 'm', 'a', 'x']),
    ])

    const contextsM = await findSubthoughts('m')
    const thoughtX1 = await findThoughtByText('x1', contextsM[0])
    expect(thoughtX1).toBeTruthy()
  })
})

// contenteditable is not supported in user-event@v13
// TODO: user-event@v14 has some peer dependency conflicts
describe.skip('editing', () => {
  it('edit a context', async () => {
    store.dispatch([
      importText({
        text: `
          - a
            - m
          - b
            - m
        `,
      }),
      setCursor(['a', 'm']),
      toggleContextView(),
    ])

    const subthoughts = await findSubthoughts('m')

    const thoughtA = await findByLabelText(subthoughts[0], 'thought')

    const user = userEvent.setup({ delay: null })
    await user.click(thoughtA)

    await user.type(thoughtA, 'z')

    await user.type(thoughtA, '{esc}')
    store.dispatch(toggleContextView())

    const thoughtA2 = await findAllThoughtsByText('a')
    expect(thoughtA2).toHaveLength(0)

    const thoughtAZ = await findAllThoughtsByText('az')
    expect(thoughtAZ).toHaveLength(1)

    const thoughtB = await findAllThoughtsByText('b')
    expect(thoughtB).toHaveLength(1)
  })
})

describe('renaming a thought with its context view open', () => {
  it('leaves the superscript and the contexts unchanged while typing, then renames every thought that shares the Lexeme when editing ends', async () => {
    await dispatch([
      importText({
        text: `
          - Animals
            - Bird
          - Zoo
            - birds
        `,
      }),
      setCursor(['Animals', 'Bird']),
      toggleContextView(),
    ])
    await act(vi.runAllTimersAsync)
    expect(screen.getAllByRole('superscript')[0].textContent).toBe('2')
    // Animals, Bird, its two contexts, and Zoo
    expect(screen.getAllByLabelText('tree-node')).toHaveLength(5)

    const editable = (await findThoughtByText('Bird'))!
    editable.innerHTML = 'Do'
    fireEvent.input(editable, { bubbles: true })
    await act(vi.runAllTimersAsync)

    expect(screen.getAllByRole('superscript')[0].textContent).toBe('2')
    expect(screen.getAllByLabelText('tree-node')).toHaveLength(5)
    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Bird
  - Zoo
    - birds`)

    editable.innerHTML = 'Dove'
    fireEvent.input(editable, { bubbles: true })
    await act(async () => fireEvent.focusOut(editable))
    await act(vi.runOnlyPendingTimersAsync)

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Dove
  - Zoo
    - doves`)
    expect(screen.getAllByRole('superscript')[0].textContent).toBe('2')
    expect(screen.getAllByLabelText('tree-node')).toHaveLength(5)
  })

  it('is a single undo step, separate from an earlier edit of the same thought', async () => {
    await dispatch([
      importText({
        text: `
          - Animals
            - Bird
          - Zoo
            - birds
        `,
      }),
      setCursor(['Animals', 'Bird']),
      toggleContextView(),
    ])

    // each value extends the previous one, which would merge the edits outside of the context view
    const editable = (await findThoughtByText('Bird'))!
    editable.innerHTML = 'Birdy'
    fireEvent.input(editable, { bubbles: true })
    await act(async () => fireEvent.focusOut(editable))
    editable.innerHTML = 'Birdy nest'
    fireEvent.input(editable, { bubbles: true })
    await act(async () => fireEvent.focusOut(editable))
    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Birdy nest
  - Zoo
    - birdy nests`)

    await dispatch(undoActionCreator())
    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Birdy
  - Zoo
    - birdies`)

    await dispatch(undoActionCreator())
    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Bird
  - Zoo
    - birds`)
  })

  it('renames when a command executes, before the command', async () => {
    await dispatch([
      importText({
        text: `
          - Animals
            - Bird
          - Zoo
            - birds
        `,
      }),
      setCursor(['Animals', 'Bird']),
      toggleContextView(),
    ])

    const editable = (await findThoughtByText('Bird'))!
    editable.innerHTML = 'Dove'
    fireEvent.input(editable, { bubbles: true })

    await click('[data-testid="toolbar-icon"][aria-label="Bold"]')
    await act(vi.runOnlyPendingTimersAsync)

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - **Dove**
  - Zoo
    - doves`)
  })

  it('does not rename on the keys that type, delete or move the caret within the thought', async () => {
    await dispatch([
      importText({
        text: `
          - Animals
            - Bird
          - Zoo
            - birds
        `,
      }),
      setCursor(['Animals', 'Bird']),
      toggleContextView(),
    ])

    const editable = (await findThoughtByText('Bird'))!
    const user = userEvent.setup({ delay: null })
    // focusing sets the cursor, which moves the caret, so place the caret afterwards
    await act(async () => editable.focus())
    selection.set(editable, { offset: 'Bird'.length })

    await user.keyboard(' of{Backspace}{ArrowLeft}')
    await act(vi.runAllTimersAsync)

    expect(editable.textContent).toBe('Bird o')
    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Bird
  - Zoo
    - birds`)

    await act(async () => fireEvent.focusOut(editable))
    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Bird o
  - Zoo
    - bird os`)
  })

  it('keeps the formatting of a cleared thought that is typed and pasted into', async () => {
    await dispatch([
      importText({
        text: `
          - Animals
            - <b>Bird</b>
          - Zoo
            - birds
        `,
      }),
      setCursor(['Animals', '<b>Bird</b>']),
      toggleContextView(),
    ])

    const editable = [...document.querySelectorAll<HTMLElement>('[data-editable]')].find(
      editable => editable.innerHTML === '<b>Bird</b>',
    )!
    await act(async () => editable.focus())
    await act(async () => executeCommand(clearThoughtCommand))
    await act(vi.runOnlyPendingTimersAsync)

    // the formatting is rendered on the first character, so the browser types the next characters inside of it
    editable.innerHTML = 'B'
    fireEvent.input(editable, { bubbles: true })
    expect(editable.innerHTML).toBe('<b>B</b>')
    editable.innerHTML = '<b>Blue</b>'
    fireEvent.input(editable, { bubbles: true })
    expect(editingValueStore.getState()).toBe('<b>Blue</b>')
    selection.set(editable, { offset: 'Blue'.length })
    expect(selection.offsetThought()).toBe('Blue'.length)

    await act(async () => {
      fireEvent.paste(editable, {
        clipboardData: { getData: (type: string) => (type === 'text/plain' ? 'jay' : '') },
      })
    })
    await act(async () => fireEvent.focusOut(editable))

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/html')).toContain('<b>Blue</b>jay')
    expect(exportContext(store.getState(), ['Zoo'], 'text/plain')).toBe(`- Zoo
  - bluejays`)
  })

  it('moves from the end of a name that is still being typed to the next table column', async () => {
    await dispatch([
      importText({
        text: `
          - Animals
            - =view
              - Table
            - Bird
              - Robin
          - Zoo
            - birds
        `,
      }),
      setCursor(['Animals', 'Bird']),
      toggleContextView(),
    ])

    const editable = (await findThoughtByText('Bird'))!
    const user = userEvent.setup({ delay: null })
    await act(async () => editable.focus())
    selection.set(editable, { offset: 'Bird'.length })

    await user.keyboard('song{ArrowRight}')
    await act(vi.runOnlyPendingTimersAsync)

    expect(store.getState().cursor).toHaveLength(3)
    expect(exportContext(store.getState(), ['Zoo'], 'text/plain')).toBe(`- Zoo
  - birdsongs`)
  })

  it('imports only the inserted text when a clipboard app inserts into a name that is still being typed', async () => {
    await dispatch([
      importText({
        text: `
          - Animals
            - Bird
          - Zoo
            - birds
        `,
      }),
      setCursor(['Animals', 'Bird']),
      toggleContextView(),
    ])

    const editable = (await findThoughtByText('Bird'))!
    await act(async () => editable.focus())
    editable.innerHTML = 'Birdsong'
    fireEvent.input(editable, { bubbles: true })

    // the clipboard app appends the text to the existing content and replaces newlines with divs
    editable.innerHTML = 'Birdsong- x<div>- y</div>'
    fireEvent.input(editable, { bubbles: true })
    await act(vi.runAllTimersAsync)

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Birdsong
  - Zoo
    - birdsongs`)
    // thoughts that are imported into a thought whose context view is open become new contexts of it
    expect(exportContext(store.getState(), [ABSOLUTE_TOKEN], 'text/plain')).toBe(`- ${ABSOLUTE_TOKEN}
  - x
    - Birdsong
  - y
    - Birdsong`)
  })

  it('keeps the live value when another action is dispatched while typing', async () => {
    await dispatch([
      importText({
        text: `
          - Animals
            - Bird
          - Zoo
            - birds
        `,
      }),
      setCursor(['Animals', 'Bird']),
      toggleContextView(),
    ])

    const editable = (await findThoughtByText('Bird'))!
    editable.innerHTML = 'Dove'
    fireEvent.input(editable, { bubbles: true })
    await dispatch(alert('test'))

    expect(editingValueStore.getState()).toBe('Dove')
  })

  it('hides the toolbar while typing rather than when editing ends', async () => {
    await dispatch([
      importText({
        text: `
          - Animals
            - Bird
          - Zoo
            - birds
        `,
      }),
      setCursor(['Animals', 'Bird']),
      toggleContextView(),
    ])

    const editable = (await findThoughtByText('Bird'))!
    editable.innerHTML = 'Birds of prey'
    fireEvent.input(editable, { bubbles: true })
    await act(vi.runAllTimersAsync)
    expect(distractionFreeTypingStore.getState()).toBe(true)

    fireEvent.mouseMove(document.body)
    await act(async () => fireEvent.focusOut(editable))
    await act(vi.runAllTimersAsync)
    expect(distractionFreeTypingStore.getState()).toBe(false)
  })

  it('renames nothing when the thought is edited back to its original value', async () => {
    await dispatch([
      importText({
        text: `
          - Animals
            - Bird
          - Zoo
            - birds
        `,
      }),
      setCursor(['Animals', 'Bird']),
      toggleContextView(),
    ])

    const editable = (await findThoughtByText('Bird'))!
    editable.innerHTML = 'Dove'
    fireEvent.input(editable, { bubbles: true })
    editable.innerHTML = 'Bird'
    fireEvent.input(editable, { bubbles: true })
    await act(async () => fireEvent.focusOut(editable))

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Bird
  - Zoo
    - birds`)
  })

  it('renames once when text is pasted into the thought after typing', async () => {
    await dispatch([
      importText({
        text: `
          - Animals
            - Bird
          - Zoo
            - birds
        `,
      }),
      setCursor(['Animals', 'Bird']),
      toggleContextView(),
    ])

    const editable = (await findThoughtByText('Bird'))!
    const user = userEvent.setup({ delay: null })
    // focusing sets the cursor, which moves the caret, so place the caret afterwards
    await act(async () => editable.focus())
    selection.set(editable, { offset: 'Bird'.length })

    await user.keyboard('s')
    await act(async () => {
      fireEvent.paste(editable, {
        clipboardData: { getData: (type: string) => (type === 'text/plain' ? 'ong' : '') },
      })
    })
    await act(async () => fireEvent.focusOut(editable))

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Birdsong
  - Zoo
    - birdsongs`)

    await dispatch(undoActionCreator())
    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Bird
  - Zoo
    - birds`)
  })

  it('renames when text is pasted into a thought within the context view of another thought', async () => {
    await dispatch([
      importText({
        text: `
          - Animals
            - Bird
          - Zoo
            - Bird
              - Color
          - Paint
            - Color
        `,
      }),
      setCursor(['Animals', 'Bird']),
      toggleContextView(),
    ])
    await dispatch([setCursor(['Animals', 'Bird', 'Zoo', 'Color']), toggleContextView()])
    await act(vi.runOnlyPendingTimersAsync)

    const { cursor } = store.getState()
    const editable = (await screen.findByLabelText(`editable-${cursor!.at(-1)}`)) as HTMLElement
    await act(async () => editable.focus())
    selection.set(editable, { offset: 'Color'.length })
    await act(async () => {
      fireEvent.paste(editable, {
        clipboardData: { getData: (type: string) => (type === 'text/plain' ? 'ful' : '') },
      })
    })

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Bird
  - Zoo
    - Bird
      - Colorful
  - Paint
    - Colorful`)
  })

  it('renames when the text of the thought is deleted and a new name is pasted', async () => {
    await dispatch([
      importText({
        text: `
          - Animals
            - Bird
          - Zoo
            - birds
        `,
      }),
      setCursor(['Animals', 'Bird']),
      toggleContextView(),
    ])

    const editable = (await findThoughtByText('Bird'))!
    await act(async () => editable.focus())

    editable.innerHTML = ''
    fireEvent.input(editable, { bubbles: true })
    await act(async () => {
      fireEvent.paste(editable, {
        clipboardData: { getData: (type: string) => (type === 'text/plain' ? 'Dove' : '') },
      })
    })
    await act(async () => fireEvent.focusOut(editable))

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Dove
  - Zoo
    - doves`)
  })

  it('keeps the text typed into a cleared thought when more text is pasted', async () => {
    await dispatch([
      importText({
        text: `
          - Animals
            - Bird
          - Zoo
            - birds
        `,
      }),
      setCursor(['Animals', 'Bird']),
      toggleContextView(),
    ])

    const editable = (await findThoughtByText('Bird'))!
    await act(async () => editable.focus())

    await act(async () => executeCommand(clearThoughtCommand))
    await act(vi.runOnlyPendingTimersAsync)
    const user = userEvent.setup({ delay: null })
    await user.keyboard('Blue')
    expect(editable.textContent).toBe('Blue')
    await act(async () => {
      fireEvent.paste(editable, {
        clipboardData: { getData: (type: string) => (type === 'text/plain' ? 'bird' : '') },
      })
    })
    await act(async () => fireEvent.focusOut(editable))

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Bluebird
  - Zoo
    - bluebirds`)
  })

  it('does not save a held edit over a value that is generated in the meantime', async () => {
    await dispatch([
      importText({
        text: `
          - Animals
            - Bird
          - Zoo
            - birds
        `,
      }),
      setCursor(['Animals', 'Bird']),
      toggleContextView(),
    ])

    const editable = (await findThoughtByText('Bird'))!
    await act(async () => editable.focus())
    editable.innerHTML = 'Birdsong'
    fireEvent.input(editable, { bubbles: true })

    // Generate Thought edits the thought when its response arrives, without executing a command
    await dispatch((dispatch, getState) => {
      const state = getState()
      dispatch(
        editThought({ force: true, oldValue: 'Bird', newValue: 'Generated', path: simplifyPath(state, state.cursor!) }),
      )
    })
    expect(editable.innerHTML).toBe('Generated')
    await act(async () => fireEvent.focusOut(editable))

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Generated
  - Zoo
    - birds`)
  })

  it('keeps a held edit that is made while an emoji is generated', async () => {
    vi.stubEnv('VITE_AI_URL', 'http://test-ai')
    /** Responds to the pending request. */
    let respond: (response: unknown) => void = () => {}
    const fetchSpy = vi.spyOn(global, 'fetch').mockReturnValue(
      new Promise(resolve => {
        respond = resolve as typeof respond
      }),
    )

    await dispatch([
      importText({
        text: `
          - Animals
            - Bird
          - Zoo
            - birds
        `,
      }),
      setCursor(['Animals', 'Bird']),
      toggleContextView(),
    ])

    const editable = (await findThoughtByText('Bird'))!
    await act(async () => editable.focus())
    await dispatch((dispatch, getState) => {
      dispatch(generateEmoji([getState().cursor!]))
    })
    editable.innerHTML = 'Dove'
    fireEvent.input(editable, { bubbles: true })
    await act(async () => respond({ ok: true, status: 200, json: async () => ({ emojis: [Array(10).fill('🐦')] }) }))
    expect(editable.innerHTML).toBe('Dove')
    await act(async () => fireEvent.focusOut(editable))

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Dove
  - Zoo
    - doves`)

    fetchSpy.mockRestore()
    vi.unstubAllEnvs()
  })

  it('does not save a half-typed name when an emoji is generated for another thought', async () => {
    vi.stubEnv('VITE_AI_URL', 'http://test-ai')
    /** Responds to the pending request. */
    let respond: (response: unknown) => void = () => {}
    const fetchSpy = vi.spyOn(global, 'fetch').mockReturnValue(
      new Promise(resolve => {
        respond = resolve as typeof respond
      }),
    )

    await dispatch([
      importText({
        text: `
          - Animals
            - Bird
          - Zoo
            - birds
          - Pets
            - Dog
          - Stone
        `,
      }),
      setCursor(['Animals', 'Bird']),
      toggleContextView(),
    ])

    const editable = (await findThoughtByText('Bird'))!
    await act(async () => editable.focus())
    await dispatch((dispatch, getState) => {
      dispatch(generateEmoji([contextToPath(getState(), ['Stone'])!]))
    })
    editable.innerHTML = 'Dog'
    fireEvent.input(editable, { bubbles: true })
    await act(async () => respond({ ok: true, status: 200, json: async () => ({ emojis: [Array(10).fill('🐦')] }) }))
    // the emoji of another thought does not replace the text that is being typed
    expect(editable.innerHTML).toBe('Dog')
    editable.innerHTML = 'Dogwood'
    fireEvent.input(editable, { bubbles: true })
    await act(async () => fireEvent.focusOut(editable))

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Dogwood
  - Zoo
    - dogwoods
  - Pets
    - Dog
  - 🐦 Stone`)

    fetchSpy.mockRestore()
    vi.unstubAllEnvs()
  })

  it('does not save a half-typed name when Generate Thought completes on another thought', async () => {
    /** Responds to the pending request. */
    let respond: (response: unknown) => void = () => {}
    const fetchSpy = vi.spyOn(global, 'fetch').mockReturnValue(
      new Promise(resolve => {
        respond = resolve as typeof respond
      }),
    )

    // the title of the webpage is generated for an empty thought with a link, without the AI service
    await dispatch([
      importText({
        text: `
          - Animals
            - Bird
          - Zoo
            - birds
          - Links
            -${' '}
              - https://example.com
        `,
      }),
      setCursor(['Links', '']),
    ])
    await act(async () => {
      executeCommand(generateThoughtCommand, { store })
    })
    expect(fetchSpy).toHaveBeenCalledOnce()
    await dispatch([setCursor(['Animals', 'Bird']), toggleContextView()])

    const editable = (await findThoughtByText('Bird'))!
    await act(async () => editable.focus())
    editable.innerHTML = 'Do'
    fireEvent.input(editable, { bubbles: true })
    await act(async () => respond({ ok: true, status: 200, text: async () => '<title>Example</title>' }))
    await act(vi.runOnlyPendingTimersAsync)

    expect(editable.innerHTML).toBe('Do')
    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Bird
  - Zoo
    - birds
  - Links
    - Example
      - https://example.com`)
    const state = store.getState()
    expectPathToEqual(state, state.cursor, ['Animals', 'Bird'])

    fetchSpy.mockRestore()
  })

  it('saves a held edit and warns the user when the page is closed', async () => {
    await dispatch([
      importText({
        text: `
          - Animals
            - Bird
          - Zoo
            - birds
        `,
      }),
      setCursor(['Animals', 'Bird']),
      toggleContextView(),
    ])

    /** Closes the page. Returns true if the user is asked to confirm. */
    const close = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
    expect(close()).toBe(false)

    const editable = (await findThoughtByText('Bird'))!
    await act(async () => editable.focus())
    editable.innerHTML = 'Dove'
    fireEvent.input(editable, { bubbles: true })

    await act(async () => {
      expect(close()).toBe(true)
    })
    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Dove
  - Zoo
    - doves`)
    expect(close()).toBe(false)
  })

  it('renames before multiline text is pasted below the thought', async () => {
    await dispatch([
      importText({
        text: `
          - Animals
            - Bird
          - Zoo
            - birds
        `,
      }),
      setCursor(['Animals', 'Bird']),
      toggleContextView(),
    ])

    const editable = (await findThoughtByText('Bird'))!
    await act(async () => editable.focus())
    editable.innerHTML = 'Dove'
    fireEvent.input(editable, { bubbles: true })
    await act(async () => {
      fireEvent.paste(editable, {
        clipboardData: { getData: (type: string) => (type === 'text/plain' ? 'x\ny' : '') },
      })
    })
    await act(vi.runAllTimersAsync)

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toContain('- doves')
  })

  it('edits only the thought itself when the context view that is open is that of another thought', async () => {
    await dispatch([
      importText({
        text: `
          - Animals
            - Bird
          - Zoo
            - birds
        `,
      }),
      setCursor(['Zoo', 'birds']),
      toggleContextView(),
      setCursor(['Animals', 'Bird']),
    ])

    const editable = (await findThoughtByText('Bird'))!
    editable.innerHTML = 'Dove'
    fireEvent.input(editable, { bubbles: true })
    await act(vi.runAllTimersAsync)
    await act(async () => fireEvent.focusOut(editable))

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Dove
  - Zoo
    - birds`)
  })
})

it('the toolbar button reads Open Portal while the portal is closed and Close Portal while it is open', async () => {
  await dispatch([importText({ text: `- a` }), setCursor(['a'])])
  await act(vi.runOnlyPendingTimersAsync)

  await click('[data-testid="toolbar-icon"][aria-label="Open Portal"]')
  await act(vi.runOnlyPendingTimersAsync)

  const button = document.querySelector('[data-testid="toolbar-icon"][aria-label="Close Portal"]')
  expect(button).toBeTruthy()
  expect(button!.getAttribute('title')).toMatch(/^Close Portal/)
})
