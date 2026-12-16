import { fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MotionGlobalConfig, processFrame, time } from 'motion/react'
import { act } from 'react'
import { importTextActionCreator as importText } from '../../actions/importText'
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

it.each([
  ['over the sheet', () => screen.getByRole('listbox')],
  // gestures are drawn over the thoughts, which the backdrop covers while the chooser is open
  ['above the sheet', () => document.querySelector('.react-modal-sheet-backdrop')!],
])('a swipe right %s closes the chooser without redoing anything', async (_, target) => {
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

  swipeRight(target())
  await act(vi.runOnlyPendingTimersAsync)
  await finishSheetAnimation()

  expect(store.getState().showRedoChooser).toBe(false)
  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a`)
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
