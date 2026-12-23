import { importTextActionCreator as importText } from '../../actions/importText'
import { indentActionCreator as indent } from '../../actions/indent'
import { newThoughtActionCreator as newThought } from '../../actions/newThought'
import { redoActionCreator as redo } from '../../actions/redo'
import { setCursorActionCreator as setCursorAt } from '../../actions/setCursor'
import { toggleRedoChooserActionCreator as toggleRedoChooser } from '../../actions/toggleRedoChooser'
import { undoActionCreator as undo } from '../../actions/undo'
import { executeCommandWithMulticursor } from '../../commands'
import redoCommand from '../../commands/redo'
import { HOME_TOKEN } from '../../constants'
import exportContext from '../../selectors/exportContext'
import isRedoEnabled from '../../selectors/isRedoEnabled'
import redoOptions from '../../selectors/redoOptions'
import store from '../../stores/app'
import contextToPathOrThrow from '../../test-helpers/contextToPathOrThrow'
import initStore from '../../test-helpers/initStore'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'

beforeEach(initStore)

/** Returns the value of each branch that Redo offers at the current point of the undo history, newest first. */
const redoOptionValues = () => redoOptions(store.getState()).map(option => option.value)

it('an edit after undo keeps the undone redo history as a branch, and Redo opens the chooser at the fork, newest first', () => {
  store.dispatch([
    importText({
      text: `
        - a`,
    }),
    setCursor(['a']),
    newThought({ value: 'b', insertNewSubthought: true }),
    undo(),
  ])
  // b was made a minute before c
  vi.advanceTimersByTime(60_000)
  store.dispatch([newThought({ value: 'c', insertNewSubthought: true }), undo()])

  executeCommandWithMulticursor(redoCommand, { store, type: 'keyboard' })

  expect(store.getState().showRedoChooser).toBe(true)
  expect(redoOptionValues()).toEqual(['c', 'b'])
  // opening the chooser redoes nothing
  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a`)
})

it('choosing an older branch redoes it', () => {
  store.dispatch([
    importText({
      text: `
        - a`,
    }),
    setCursor(['a']),
    newThought({ value: 'b', insertNewSubthought: true }),
    undo(),
  ])
  vi.advanceTimersByTime(60_000)
  store.dispatch([newThought({ value: 'c', insertNewSubthought: true }), undo()])

  const optionB = redoOptions(store.getState()).find(option => option.value === 'b')!
  store.dispatch(redo({ branch: optionB.branch }))

  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a
    - b`)
})

it('a branch that is not at the current point of the undo history redoes nothing', () => {
  store.dispatch([
    importText({
      text: `
        - a`,
    }),
    setCursor(['a']),
    newThought({ value: 'b', insertNewSubthought: true }),
    undo(),
  ])
  vi.advanceTimersByTime(60_000)
  store.dispatch([newThought({ value: 'c', insertNewSubthought: true }), undo()])
  const optionB = redoOptions(store.getState()).find(option => option.value === 'b')!
  // move away from the fork, as a chooser left open over a changed history would be
  store.dispatch(undo())

  store.dispatch(redo({ branch: optionB.branch }))

  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a`)
})

it('a branch forked between two cursor moves that undo as one step is still reached, and the cursor move is not offered beside it', () => {
  store.dispatch([
    importText({
      text: `
        - a
        - c`,
    }),
    setCursor(['a']),
    newThought({ value: 'b', insertNewSubthought: true }),
    undo(),
  ])
  vi.advanceTimersByTime(60_000)
  // Moving the cursor sets the redo history aside at a fork after setCursor(['a']). Undoing the move undoes both cursor moves as one step, back past the fork.
  store.dispatch([setCursor(['c']), undo()])

  // Redo stops at the fork rather than redoing both cursor moves past it
  executeCommandWithMulticursor(redoCommand, { store, type: 'keyboard' })
  expect(redoOptionValues()).toEqual(['b'])

  executeCommandWithMulticursor(redoCommand, { store, type: 'keyboard' })

  expect(store.getState().showRedoChooser).toBe(false)
  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a
    - b
  - c`)
})

it('closing the chooser leaves the thoughtspace and both branches unchanged', () => {
  store.dispatch([
    importText({
      text: `
        - a`,
    }),
    setCursor(['a']),
    newThought({ value: 'b', insertNewSubthought: true }),
    undo(),
  ])
  vi.advanceTimersByTime(60_000)
  store.dispatch([newThought({ value: 'c', insertNewSubthought: true }), undo()])

  executeCommandWithMulticursor(redoCommand, { store, type: 'keyboard' })
  store.dispatch(toggleRedoChooser({ value: false }))

  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a`)
  expect(redoOptionValues()).toEqual(['c', 'b'])
})

it('further Redos follow the chosen branch without opening the chooser', () => {
  store.dispatch([
    importText({
      text: `
        - a`,
    }),
    setCursor(['a']),
    newThought({ value: 'b', insertNewSubthought: true }),
    // a cursor move makes b2 an undo step of its own, rather than part of the step that created b
    setCursor(['a']),
    newThought({ value: 'b2', insertNewSubthought: true }),
    undo(),
    undo(),
  ])
  vi.advanceTimersByTime(60_000)
  store.dispatch([newThought({ value: 'c', insertNewSubthought: true }), undo()])

  const optionB = redoOptions(store.getState()).find(option => option.value === 'b')!
  store.dispatch(redo({ branch: optionB.branch }))
  executeCommandWithMulticursor(redoCommand, { store, type: 'keyboard' })

  expect(store.getState().showRedoChooser).toBe(false)
  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a
    - b
    - b2`)
})

it('a fork within a branch is offered once that branch is chosen', () => {
  store.dispatch([
    importText({
      text: `
        - a`,
    }),
    setCursor(['a']),
    newThought({ value: 'b', insertNewSubthought: true }),
    // a cursor move makes b2 an undo step of its own, rather than part of the step that created b
    setCursor(['a']),
    newThought({ value: 'b2', insertNewSubthought: true }),
    undo(),
  ])
  vi.advanceTimersByTime(60_000)
  // fork within the history of b: x replaces b2
  store.dispatch([newThought({ value: 'x', insertNewSubthought: true }), undo(), undo()])
  vi.advanceTimersByTime(60_000)
  store.dispatch([newThought({ value: 'c', insertNewSubthought: true }), undo()])

  expect(redoOptionValues()).toEqual(['c', 'b'])

  const optionB = redoOptions(store.getState()).find(option => option.value === 'b')!
  // Redo restores b, and then the cursor move after it, which leads to the fork
  store.dispatch([redo({ branch: optionB.branch }), redo()])

  expect(redoOptionValues()).toEqual(['x', 'b2'])
})

it('the branch that was set aside by choosing another is offered again at the fork', () => {
  store.dispatch([
    importText({
      text: `
        - a`,
    }),
    setCursor(['a']),
    newThought({ value: 'b', insertNewSubthought: true }),
    undo(),
  ])
  vi.advanceTimersByTime(60_000)
  store.dispatch([newThought({ value: 'c', insertNewSubthought: true }), undo()])

  const optionB = redoOptions(store.getState()).find(option => option.value === 'b')!
  store.dispatch([redo({ branch: optionB.branch }), undo()])

  expect(redoOptionValues()).toEqual(['c', 'b'])
})

it('Redo without a fork redoes as before, with no chooser', () => {
  store.dispatch([
    importText({
      text: `
        - a`,
    }),
    setCursor(['a']),
    newThought({ value: 'b', insertNewSubthought: true }),
    undo(),
  ])

  executeCommandWithMulticursor(redoCommand, { store, type: 'keyboard' })

  expect(store.getState().showRedoChooser).toBe(false)
  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a
    - b`)
})

it('the Redo description names the action it would redo, and names none at a fork, where Redo asks which branch to restore', () => {
  store.dispatch([
    importText({
      text: `
        - a`,
    }),
    setCursor(['a']),
    newThought({ value: 'b', insertNewSubthought: true }),
    undo(),
  ])

  expect(redoCommand.description(store.getState())).toBe('Redo New Thought')

  vi.advanceTimersByTime(60_000)
  store.dispatch([newThought({ value: 'c', insertNewSubthought: true }), undo()])

  expect(redoCommand.description(store.getState())).toBe('Redo')
})

it('a branch is summarized by its top-most thought and the number of its descendants', () => {
  store.dispatch([
    importText({
      text: `
        - a`,
    }),
    setCursor(['a']),
    newThought({ value: 'b', insertNewSubthought: true }),
    undo(),
  ])
  vi.advanceTimersByTime(60_000)
  store.dispatch([
    importText({
      text: `
        - Philosophy
          - Ethics
          - Logic
            - Modal`,
    }),
    undo(),
  ])

  expect(isRedoEnabled(store.getState())).toBe(true)
  expect(
    redoOptions(store.getState()).map(({ value, others, descendants }) => ({ value, others, descendants })),
  ).toEqual([
    { value: 'Philosophy', others: 3, descendants: true },
    { value: 'b', others: 0, descendants: true },
  ])
})

it('a thought that the branch moves under its top-most thought counts as a descendant', () => {
  store.dispatch([
    importText({
      text: `
        - a`,
    }),
    setCursor(['a']),
    newThought({ value: 'b', insertNewSubthought: true }),
    undo(),
  ])
  vi.advanceTimersByTime(60_000)
  // p and q are created as siblings, then q is indented under p, as when the user types them and taps Indent
  // two undos reach the fork, since undoing the indent also undoes the newThought before it
  store.dispatch([newThought({ value: 'p' }), newThought({ value: 'q' }), indent(), undo(), undo()])

  expect(
    redoOptions(store.getState()).map(({ value, others, descendants }) => ({ value, others, descendants })),
  ).toEqual([
    { value: 'p', others: 1, descendants: true },
    { value: 'b', others: 0, descendants: true },
  ])
})

it('a cursor move does not drop the undo step that a branch was set aside on, so the branch is never redone onto another history', () => {
  store.dispatch([
    importText({
      text: `
        - a
        - c`,
    }),
    setCursor(['a']),
    newThought({ value: 'x' }),
    setCursor(['c']),
    newThought({ value: 'y', insertNewSubthought: true }),
    undo(),
    // A cursor move sets y aside at the fork after setCursor(['c']), and moving back drops the move, so y is offered again.
    setCursor(['a']),
    setCursor(['c']),
  ])
  expect(redoOptionValues()).toEqual(['y'])

  // Clicking back to the end of x would otherwise merge into setCursor(['c']), the step that y was set aside on, and drop it, since the two net to nothing. The next edit would then bring the history back to y's fork, and Redo would offer y on top of it.
  store.dispatch([
    (dispatch, getState) =>
      dispatch(setCursorAt({ path: contextToPathOrThrow(getState(), ['x'], 'redo-branches test'), offset: 1 })),
    newThought({ value: 'w' }),
  ])

  expect(isRedoEnabled(store.getState())).toBe(false)
})
