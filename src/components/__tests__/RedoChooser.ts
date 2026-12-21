import { fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MotionGlobalConfig, processFrame, time } from 'motion/react'
import { act } from 'react'
import { importTextActionCreator as importText } from '../../actions/importText'
import { indentActionCreator as indent } from '../../actions/indent'
import { newThoughtActionCreator as newThought } from '../../actions/newThought'
import { undoActionCreator as undo } from '../../actions/undo'
import { isMac } from '../../browser'
import { EMPTY_THOUGHT_PLACEHOLDER, HOME_TOKEN } from '../../constants'
import { exportContext } from '../../selectors/exportContext'
import store from '../../stores/app'
import createTestApp, { cleanupTestApp } from '../../test-helpers/createTestApp'
import dispatch from '../../test-helpers/dispatch'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'

beforeEach(createTestApp)
beforeEach(() => {
  // Motion's frameloop runs on the requestAnimationFrame it captured at import, which fake timers do not drive, so the
  // sheet would otherwise stay where its animation began. Step its frames on a timeline the test controls instead.
  MotionGlobalConfig.useManualTiming = true
})
afterEach(cleanupTestApp)
afterEach(() => {
  MotionGlobalConfig.useManualTiming = false
})

/**
 * Runs the sheet's open or close animation to its end. Its first frame measures the sheet and starts the animation, and
 * its second runs the animation to its end. Pending timers are run before each frame, since the sheet does not move
 * until they have run.
 */
const finishSheetAnimation = async () => {
  for (let frame = 0; frame < 2; frame++) {
    await act(vi.runOnlyPendingTimersAsync)
    await act(async () => processFrame(time.now() + 1000))
  }
}

/** Presses Redo's keyboard shortcut, and runs the chooser's sheet open if Redo opens it. */
const pressRedo = async () => {
  act(() => {
    fireEvent.keyDown(window, { key: 'z', shiftKey: true, [isMac ? 'metaKey' : 'ctrlKey']: true })
  })
  await finishSheetAnimation()
}

it('Redo at a fork lists the branches newest first, and Enter redoes the highlighted one', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  await dispatch([
    importText({
      text: `
        - a`,
    }),
    setCursor(['a']),
    newThought({ value: 'b', insertNewSubthought: true }),
    undo(),
  ])
  act(() => vi.advanceTimersByTime(60_000))
  await dispatch([newThought({ value: 'c', insertNewSubthought: true }), undo()])

  await pressRedo()

  const options = await screen.findAllByRole('option')
  expect(options.map(option => option.getAttribute('aria-label'))).toEqual(['c', 'b'])

  await user.keyboard('{ArrowDown}{Enter}')
  await act(vi.runOnlyPendingTimersAsync)
  await finishSheetAnimation()

  expect(screen.queryByRole('listbox')).toBeNull()
  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a
    - b`)
})

it('Escape closes the chooser without redoing anything', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  await dispatch([
    importText({
      text: `
        - a`,
    }),
    setCursor(['a']),
    newThought({ value: 'b', insertNewSubthought: true }),
    undo(),
  ])
  act(() => vi.advanceTimersByTime(60_000))
  await dispatch([newThought({ value: 'c', insertNewSubthought: true }), undo()])

  await pressRedo()
  await screen.findByRole('listbox')

  await user.keyboard('{Escape}')
  await act(vi.runOnlyPendingTimersAsync)
  await finishSheetAnimation()

  expect(screen.queryByRole('listbox')).toBeNull()
  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a`)
  // Escape reached only the chooser: the cursor was not cleared by the app's Escape handling
  expect(store.getState().cursor).not.toBeNull()
})

/** Swipes right across the element, as far as a gesture is drawn. */
const swipeRight = (element: Element) => {
  fireEvent.touchStart(element, { touches: [{ clientX: 50, clientY: 300 }] })
  fireEvent.touchEnd(element, { changedTouches: [{ clientX: 250, clientY: 305 }] })
}

it('a swipe right over the sheet closes the chooser without redoing anything', async () => {
  await dispatch([
    importText({
      text: `
        - a`,
    }),
    setCursor(['a']),
    newThought({ value: 'b', insertNewSubthought: true }),
    undo(),
  ])
  act(() => vi.advanceTimersByTime(60_000))
  await dispatch([newThought({ value: 'c', insertNewSubthought: true }), undo()])
  await pressRedo()

  swipeRight(screen.getByRole('listbox'))
  await act(vi.runOnlyPendingTimersAsync)
  await finishSheetAnimation()

  expect(screen.queryByRole('listbox')).toBeNull()
  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a`)
})

it('Command + Z undoes while the chooser is open, and closes it, since its branches can no longer be redone', async () => {
  await dispatch([
    importText({
      text: `
        - a`,
    }),
    setCursor(['a']),
    newThought({ value: 'x' }),
    setCursor(['a']),
    newThought({ value: 'b', insertNewSubthought: true }),
    undo(),
  ])
  act(() => vi.advanceTimersByTime(60_000))
  await dispatch([newThought({ value: 'c', insertNewSubthought: true }), undo()])
  await pressRedo()
  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a
  - x`)

  act(() => {
    fireEvent.keyDown(document.body, { key: 'z', [isMac ? 'metaKey' : 'ctrlKey']: true })
  })
  await finishSheetAnimation()

  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a`)
  expect(screen.queryByRole('listbox')).toBeNull()
})

it('Command + P opens the Command Universe over the chooser, which then leaves Escape to it', async () => {
  await dispatch([
    importText({
      text: `
        - a`,
    }),
    setCursor(['a']),
    newThought({ value: 'b', insertNewSubthought: true }),
    undo(),
  ])
  act(() => vi.advanceTimersByTime(60_000))
  await dispatch([newThought({ value: 'c', insertNewSubthought: true }), undo()])
  await pressRedo()

  act(() => {
    fireEvent.keyDown(document.body, { key: 'p', [isMac ? 'metaKey' : 'ctrlKey']: true })
  })
  await act(vi.runOnlyPendingTimersAsync)
  const search = screen.getByLabelText('Search for a command')

  act(() => {
    fireEvent.keyDown(search, { key: 'Escape' })
  })
  await finishSheetAnimation()

  expect(screen.queryByLabelText('Search for a command')).toBeNull()
  expect(screen.getAllByRole('option').map(option => option.getAttribute('aria-label'))).toEqual(['c', 'b'])
})

it('leaves typing to the thought being edited', async () => {
  await dispatch([
    importText({
      text: `
        - a`,
    }),
    setCursor(['a']),
    newThought({ value: 'b', insertNewSubthought: true }),
    undo(),
  ])
  act(() => vi.advanceTimersByTime(60_000))
  await dispatch([newThought({ value: 'c', insertNewSubthought: true }), undo()])
  await pressRedo()

  // fireEvent returns false when the event's default was prevented
  expect(fireEvent.keyDown(document.body, { key: 'd' })).toBe(true)
  expect(fireEvent.keyDown(document.body, { key: 'v', [isMac ? 'metaKey' : 'ctrlKey']: true })).toBe(true)
})

it('a second click on an option while the chooser slides away redoes nothing more', async () => {
  await dispatch([
    importText({
      text: `
        - a`,
    }),
    setCursor(['a']),
    newThought({ value: 'b', insertNewSubthought: true }),
    undo(),
  ])
  act(() => vi.advanceTimersByTime(60_000))
  // the newest branch, which is the redo history itself, takes two Redos: c and d, then the indent of d under c
  await dispatch([
    newThought({ value: 'c', insertNewSubthought: true }),
    newThought({ value: 'd' }),
    indent(),
    undo(),
    undo(),
  ])
  await pressRedo()

  const [newest] = await screen.findAllByRole('option')
  // a double click: the rows stay on screen, and clickable, until the sheet has slid away
  fireEvent.click(newest)
  fireEvent.click(newest)
  await act(vi.runOnlyPendingTimersAsync)
  await finishSheetAnimation()

  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a
    - c
    - d`)
})

// On iOS, a drag down from the top of the list scrolled the thoughts behind the sheet instead of closing it, since Safari ignores the pan-down touch-action that hands the drag to the sheet. A move the list cannot scroll is kept from the page.
it('a drag down from the top of the list does not scroll the page behind the sheet', async () => {
  await dispatch([
    importText({
      text: `
        - a`,
    }),
    setCursor(['a']),
    newThought({ value: 'b', insertNewSubthought: true }),
    undo(),
  ])
  act(() => vi.advanceTimersByTime(60_000))
  await dispatch([newThought({ value: 'c', insertNewSubthought: true }), undo()])
  await pressRedo()

  const [option] = screen.getAllByRole('option')
  fireEvent.touchStart(option, { touches: [{ clientX: 50, clientY: 300 }] })
  // fireEvent returns false when the event's default was prevented
  const scrolled = fireEvent.touchMove(option, { touches: [{ clientX: 50, clientY: 340 }] })
  fireEvent.touchEnd(option, { changedTouches: [{ clientX: 50, clientY: 340 }] })

  expect(scrolled).toBe(false)
})

it('a drag in a list that can scroll is left to the list', async () => {
  await dispatch([
    importText({
      text: `
        - a`,
    }),
    setCursor(['a']),
    newThought({ value: 'b', insertNewSubthought: true }),
    undo(),
  ])
  act(() => vi.advanceTimersByTime(60_000))
  await dispatch([newThought({ value: 'c', insertNewSubthought: true }), undo()])
  await pressRedo()

  // jsdom has no layout, so give the list the size of one scrolled part way down a long list
  const list = document.querySelector('.react-modal-sheet-content-scroller')!
  Object.defineProperties(list, {
    scrollTop: { configurable: true, value: 100 },
    clientHeight: { configurable: true, value: 300 },
    scrollHeight: { configurable: true, value: 1000 },
  })

  const [option] = screen.getAllByRole('option')
  fireEvent.touchStart(option, { touches: [{ clientX: 50, clientY: 300 }] })
  // fireEvent returns false when the event's default was prevented
  const up = fireEvent.touchMove(option, { touches: [{ clientX: 50, clientY: 260 }] })
  const down = fireEvent.touchMove(option, { touches: [{ clientX: 50, clientY: 340 }] })
  fireEvent.touchEnd(option, { changedTouches: [{ clientX: 50, clientY: 340 }] })

  expect(up).toBe(true)
  expect(down).toBe(true)
})

it('shows each branch with its formatting, as in the editor', async () => {
  await dispatch([
    importText({
      text: `
        - a`,
    }),
    setCursor(['a']),
    newThought({ value: '<b>b</b>', insertNewSubthought: true }),
    undo(),
  ])
  act(() => vi.advanceTimersByTime(60_000))
  await dispatch([newThought({ value: '<i>c</i>', insertNewSubthought: true }), undo()])

  await pressRedo()

  const [italic, bold] = await screen.findAllByRole('option')
  expect(italic.querySelector('i')?.textContent).toBe('c')
  expect(bold.querySelector('b')?.textContent).toBe('b')
  // screen readers get the text without the markup
  expect([italic, bold].map(option => option.getAttribute('aria-label'))).toEqual(['c', 'b'])
})

it('names the action of each option whose text looks the same as another, so branches that only format a thought differently can be told apart', async () => {
  await dispatch([
    importText({
      text: `
        - a`,
    }),
    setCursor(['a']),
  ])
  // with no range, formatSelection formats the whole thought
  await dispatch({ type: 'formatSelection', command: 'bold' })
  await dispatch(undo())
  act(() => vi.advanceTimersByTime(60_000))
  await dispatch({ type: 'formatSelection', command: 'foreColor', color: 'orange', undoLabel: 'textColor' })
  await dispatch(undo())

  await pressRedo()

  const [color, bold] = await screen.findAllByRole('option')
  expect(color.textContent).toContain('Text Color')
  expect(bold.textContent).toContain('Format Selection')
  expect([color, bold].map(option => option.getAttribute('aria-label'))).toEqual([
    'a, Text Color',
    'a, Format Selection',
  ])
})

it('names no action when the text of every option tells it apart', async () => {
  await dispatch([
    importText({
      text: `
        - a`,
    }),
    setCursor(['a']),
    newThought({ value: 'b', insertNewSubthought: true }),
    undo(),
  ])
  act(() => vi.advanceTimersByTime(60_000))
  await dispatch([newThought({ value: 'c', insertNewSubthought: true }), undo()])

  await pressRedo()

  const options = await screen.findAllByRole('option')
  expect(options.map(option => option.textContent)).toEqual(['c', 'b'])
})

it('shows a branch that leaves an empty thought as the editor shows one, not as a blank row', async () => {
  await dispatch([
    importText({
      text: `
        - a`,
    }),
    setCursor(['a']),
    newThought({ value: '', insertNewSubthought: true }),
    undo(),
  ])
  act(() => vi.advanceTimersByTime(60_000))
  await dispatch([newThought({ value: 'c', insertNewSubthought: true }), undo()])

  await pressRedo()

  const [, empty] = await screen.findAllByRole('option')
  expect(empty.textContent).toBe(EMPTY_THOUGHT_PLACEHOLDER)
  expect(empty.getAttribute('aria-label')).toBe(EMPTY_THOUGHT_PLACEHOLDER)
})

it('reads a branch that leaves an empty thought with a descendant as the row shows it, without quotes', async () => {
  await dispatch([
    importText({
      text: `
        - a`,
    }),
    setCursor(['a']),
    // an empty sibling of a, with a child x
    newThought({ value: '' }),
    newThought({ value: 'x', insertNewSubthought: true }),
    // a single Undo takes back both new thoughts
    undo(),
  ])
  act(() => vi.advanceTimersByTime(60_000))
  await dispatch([newThought({ value: 'c', insertNewSubthought: true }), undo()])

  await pressRedo()

  const [, empty] = await screen.findAllByRole('option')
  expect(empty.getAttribute('aria-label')).toBe(`1 minute ago: ${EMPTY_THOUGHT_PLACEHOLDER} and one descendant`)
})
