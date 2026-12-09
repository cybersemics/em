import { GestureResponderEvent } from 'react-native'
import { importTextActionCreator as importText } from '../../actions/importText'
import { chainCommand, executeCommand, handleGestureEnd } from '../../commands'
import { AlertType } from '../../constants'
import hasMulticursor from '../../selectors/hasMulticursor'
import store from '../../stores/app'
import initStore from '../../test-helpers/initStore'
import multicursorValues from '../../test-helpers/multicursorValues'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import { toggleMulticursorAtFirstMatchActionCreator as toggleMulticursor } from '../../test-helpers/toggleMulticursorAtFirstMatch'
import indentCommand from '../indent'
import newUncleCommand from '../newUncle'
import outdentCommand from '../outdent'
import selectAllCommand from '../selectAll'
import swapGrandparentCommand from '../swapGrandparent'
import swapNoteCommand from '../swapNote'
import swapParentCommand from '../swapParent'

beforeEach(initStore)

// https://github.com/cybersemics/em/issues/3561
it('selects all thoughts at the cursor depth and clears the deeper selection', () => {
  store.dispatch([
    importText({
      text: `
        - a
          - b
          - c
        - d
      `,
    }),
    setCursor(['a']),
    toggleMulticursor(['a', 'b']),
    toggleMulticursor(['a', 'c']),
  ])

  executeCommand(selectAllCommand, { store })

  expect(multicursorValues()).toEqual(['a', 'd'])
})

// https://github.com/cybersemics/em/issues/5228
it('deselects all thoughts when Select All is executed while all thoughts are selected', () => {
  store.dispatch([
    importText({
      text: `
        - a
        - b
        - c
      `,
    }),
    setCursor(['b']),
  ])

  executeCommand(selectAllCommand, { store, type: 'keyboard' })
  executeCommand(selectAllCommand, { store, type: 'keyboard' })

  expect(hasMulticursor(store.getState())).toBe(false)
})

describe('chained commands', () => {
  // https://github.com/cybersemics/em/issues/5874
  it('disables Indent, since every sibling is selected and none has an unselected previous sibling', () => {
    store.dispatch([
      importText({
        text: `
          - a
          - b
          - c
        `,
      }),
      setCursor(['b']),
    ])

    const selectAllIndent = chainCommand(selectAllCommand, indentCommand)
    expect(selectAllIndent.canExecute!(store.getState())).toBe(false)
  })

  // https://github.com/cybersemics/em/issues/5874
  it('disables New Subthought (next) at the root, which has no level up', () => {
    store.dispatch([
      importText({
        text: `
          - a
          - b
        `,
      }),
      setCursor(['b']),
    ])

    const selectAllNewUncle = chainCommand(selectAllCommand, newUncleCommand)
    expect(selectAllNewUncle.canExecute!(store.getState())).toBe(false)
  })

  it('enables New Subthought (next) when there are several siblings', () => {
    store.dispatch([
      importText({
        text: `
          - x
            - p
              - a
              - b
        `,
      }),
      setCursor(['x', 'p', 'b']),
    ])

    const selectAllNewUncle = chainCommand(selectAllCommand, newUncleCommand)
    expect(selectAllNewUncle.canExecute!(store.getState())).toBe(true)
  })

  // https://github.com/cybersemics/em/issues/5874
  it('disables Swap Parent when there are several siblings', () => {
    store.dispatch([
      importText({
        text: `
          - x
            - a
            - b
        `,
      }),
      setCursor(['x', 'b']),
    ])

    const selectAllSwapParent = chainCommand(selectAllCommand, swapParentCommand)
    expect(selectAllSwapParent.canExecute!(store.getState())).toBe(false)
  })

  // https://github.com/cybersemics/em/issues/5874
  it('disables Swap Grandparent when there are several siblings', () => {
    store.dispatch([
      importText({
        text: `
          - g
            - p
              - a
              - b
        `,
      }),
      setCursor(['g', 'p', 'b']),
    ])

    const selectAllSwapGrandparent = chainCommand(selectAllCommand, swapGrandparentCommand)
    expect(selectAllSwapGrandparent.canExecute!(store.getState())).toBe(false)
  })

  // https://github.com/cybersemics/em/issues/5874
  it('disables Swap Note when there are several siblings', () => {
    store.dispatch([
      importText({
        text: `
          - p
            - a
            - b
        `,
      }),
      setCursor(['p', 'b']),
    ])

    const selectAllSwapNote = chainCommand(selectAllCommand, swapNoteCommand)
    expect(selectAllSwapNote.canExecute!(store.getState())).toBe(false)
  })

  it('enables Outdent on a nested level', () => {
    store.dispatch([
      importText({
        text: `
          - x
            - a
            - b
        `,
      }),
      setCursor(['x', 'b']),
    ])

    const selectAllOutdent = chainCommand(selectAllCommand, outdentCommand)
    expect(selectAllOutdent.canExecute!(store.getState())).toBe(true)
  })

  // https://github.com/cybersemics/em/issues/6455
  it('alerts the selected thoughts that block Select All + Indent', () => {
    store.dispatch([
      importText({
        text: `
          - a
          - b
          - c
        `,
      }),
      setCursor(['b']),
    ])

    // Select All (ldr) + Indent (rlr)
    handleGestureEnd({ sequence: 'ldrlr', e: {} as GestureResponderEvent })

    expect(store.getState().alert).toMatchObject({
      alertType: AlertType.MulticursorError,
      value: 'Select All + Indent cannot be executed on 1 of the selected thoughts: "a"',
    })
  })
})
