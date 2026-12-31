import { GestureResponderEvent } from 'react-native'
import Command from '../../@types/Command'
import { importTextActionCreator as importText } from '../../actions/importText'
import { redoActionCreator as redo } from '../../actions/redo'
import { undoActionCreator as undo } from '../../actions/undo'
import { executeCommand, executeCommandWithMulticursor, handleGestureEnd } from '../../commands'
import { HOME_TOKEN } from '../../constants'
import exportContext from '../../selectors/exportContext'
import store from '../../stores/app'
import { addMulticursorAtFirstMatchActionCreator as addMulticursor } from '../../test-helpers/addMulticursorAtFirstMatch'
import initStore from '../../test-helpers/initStore'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import favorite from '../favorite'
import moveCursorBackward from '../moveCursorBackward'
import moveCursorForward from '../moveCursorForward'
import note from '../note'
import pin from '../pin'
import pinAll from '../pinAll'
import pinDescendants from '../pinDescendants'
import toggleContextView from '../toggleContextView'
import toggleDone from '../toggleDone'
import toggleHiddenThoughts from '../toggleHiddenThoughts'

beforeEach(initStore)

// https://github.com/cybersemics/em/issues/6624
describe('turning a command off', () => {
  it.each<[string, string, Command]>([
    ['Add to Favorites', 'Remove from Favorites', favorite],
    ['Pin', 'Unpin', pin],
    ['Pin All', 'Unpin All', pinAll],
    ['Pin Descendants', 'Unpin Descendants', pinDescendants],
    ['Mark as done', 'Unmark as done', toggleDone],
    ['Open Portal', 'Close Portal', toggleContextView],
    ['Show Hidden Thoughts', 'Hide Hidden Thoughts', toggleHiddenThoughts],
  ])('names %s and %s in the undo and redo alerts', (labelOn, labelOff, command) => {
    store.dispatch([
      importText({
        text: `
          - a
            - b
          - c
        `,
      }),
      setCursor(['a']),
    ])
    executeCommand(command, { store })
    executeCommand(command, { store })

    store.dispatch(undo())
    expect(store.getState().alert?.value).toBe(`Undo: ${labelOff}`)

    store.dispatch(undo())
    expect(store.getState().alert?.value).toBe(`Undo: ${labelOn}`)

    store.dispatch(redo())
    expect(store.getState().alert?.value).toBe(`Redo: ${labelOn}`)

    store.dispatch(redo())
    expect(store.getState().alert?.value).toBe(`Redo: ${labelOff}`)
  })

  it('names the second Select All + Pin gesture as Select All + Unpin on undo and redo', () => {
    store.dispatch([
      importText({
        text: `
          - a
          - b
        `,
      }),
      setCursor(['b']),
    ])

    // Select All (ldr) + Pin (ud)
    handleGestureEnd({ sequence: 'ldrud', e: {} as GestureResponderEvent })
    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a
    - =pin
  - b
    - =pin`)

    handleGestureEnd({ sequence: 'ldrud', e: {} as GestureResponderEvent })
    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a
  - b`)

    store.dispatch(undo())
    expect.soft(store.getState().alert?.value).toBe('Undo: Select All + Unpin')

    store.dispatch(redo())
    expect(store.getState().alert?.value).toBe('Redo: Select All + Unpin')
  })

  it('names turning a command off on every selected thought', () => {
    store.dispatch([
      importText({
        text: `
          - a
            - =pin
              - true
          - b
            - =pin
              - true
        `,
      }),
      setCursor(['a']),
      addMulticursor(['a']),
      addMulticursor(['b']),
    ])
    executeCommandWithMulticursor(pin, { store })

    store.dispatch(undo())
    expect(store.getState().alert?.value).toBe('Undo: Unpin')
  })

  it('names turning a command on when only some of the selected thoughts were active', () => {
    store.dispatch([
      importText({
        text: `
          - a
            - =done
          - b
        `,
      }),
      setCursor(['a']),
      addMulticursor(['a']),
      addMulticursor(['b']),
    ])
    executeCommandWithMulticursor(toggleDone, { store })

    store.dispatch(undo())
    expect(store.getState().alert?.value).toBe('Undo: Mark as done')
  })
})

// https://github.com/cybersemics/em/issues/6624
describe('a command that does one of several things', () => {
  it('names indenting with Tab', () => {
    store.dispatch([
      importText({
        text: `
          - a
          - b
        `,
      }),
      setCursor(['b']),
    ])
    executeCommand(moveCursorForward, { store })

    store.dispatch(undo())
    expect(store.getState().alert?.value).toBe('Undo: Indent')

    store.dispatch(redo())
    expect(store.getState().alert?.value).toBe('Redo: Indent')
  })

  it('names outdenting with Shift + Tab', () => {
    store.dispatch([
      importText({
        text: `
          - a
            - b
        `,
      }),
      setCursor(['a', 'b']),
    ])
    executeCommand(moveCursorBackward, { store })

    store.dispatch(undo())
    expect(store.getState().alert?.value).toBe('Undo: Outdent')

    store.dispatch(redo())
    expect(store.getState().alert?.value).toBe('Redo: Outdent')
  })

  it('names the subthought that Tab creates in a table', () => {
    store.dispatch([
      importText({
        text: `
          - a
            - =view
              - Table
            - b
            - c
        `,
      }),
      setCursor(['a', 'c']),
    ])
    executeCommand(moveCursorForward, { store })

    store.dispatch(undo())
    expect(store.getState().alert?.value).toBe('Undo: New Subthought')

    store.dispatch(redo())
    expect(store.getState().alert?.value).toBe('Redo: New Subthought')
  })

  it('names removing an empty note', () => {
    store.dispatch([
      importText({
        text: `
          - a
          - b
        `,
      }),
      setCursor(['b']),
    ])
    executeCommand(note, { store })
    executeCommand(note, { store })

    store.dispatch(undo())
    expect(store.getState().alert?.value).toBe('Undo: Delete Note')

    store.dispatch(redo())
    expect(store.getState().alert?.value).toBe('Redo: Delete Note')
  })
})
