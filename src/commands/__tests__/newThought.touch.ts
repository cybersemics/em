import Command from '../../@types/Command'
import { importTextActionCreator as importText } from '../../actions/importText'
import { executeCommandWithMulticursor } from '../../commands'
import store from '../../stores/app'
import { addMulticursorAtFirstMatchActionCreator as addMulticursor } from '../../test-helpers/addMulticursorAtFirstMatch'
import initStore from '../../test-helpers/initStore'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import newSubthoughtCommand from '../newSubthought'
import newSubthoughtTopCommand from '../newSubthoughtTop'
import newThoughtCommand from '../newThought'
import newThoughtAboveCommand from '../newThoughtAbove'
import newUncleCommand from '../newUncle'

vi.mock('../../browser', async importOriginal => {
  const actual = await importOriginal<typeof import('../../browser')>()
  return { ...actual, isTouch: true }
})

beforeEach(initStore)

afterEach(() => {
  vi.restoreAllMocks()
})

/** Executes the command by gesture and returns the number of times that an element was focused. */
const countFocus = (command: Command): number => {
  // Count calls rather than focus events, since JSDOM, unlike a browser, leaves the hidden input of asyncFocus focused after it is disabled and fires no event when it is focused again.
  const focus = vi.spyOn(HTMLElement.prototype, 'focus')
  executeCommandWithMulticursor(command, { store, type: 'gesture' })
  return focus.mock.calls.length
}

// An input that is focused during a gesture opens the virtual keyboard on iOS, and nothing closes it again when the new
// thoughts are selected rather than edited.
// https://github.com/cybersemics/em/issues/6629
it.each<Command>([
  newThoughtCommand,
  newThoughtAboveCommand,
  newSubthoughtCommand,
  newSubthoughtTopCommand,
  newUncleCommand,
])('$label does not focus an input when it ends with several new thoughts selected', command => {
  store.dispatch([
    importText({
      text: `
        - x
          - a
          - b
          - c
      `,
    }),
    setCursor(['x', 'a']),
    addMulticursor(['x', 'a']),
    addMulticursor(['x', 'b']),
    addMulticursor(['x', 'c']),
  ])

  expect(countFocus(command)).toBe(0)
  expect(Object.values(store.getState().multicursors)).toHaveLength(3)
  expect(store.getState().isKeyboardOpen).toBe(false)
})

// iOS only allows the caret to be placed in the new thought after the command if an input is focused during the gesture.
it.each<Command>([newThoughtCommand, newThoughtAboveCommand, newSubthoughtCommand, newUncleCommand])(
  '$label focuses an input when a single thought is selected, so that the keyboard opens on the new thought',
  command => {
    store.dispatch([
      importText({
        text: `
          - x
            - a
        `,
      }),
      setCursor(['x', 'a']),
      addMulticursor(['x', 'a']),
    ])

    expect(countFocus(command)).toBe(1)
    expect(store.getState().multicursors).toEqual({})
    expect(store.getState().isKeyboardOpen).toBe(true)
  },
)

it('New Subthought (next) focuses an input when only one of the selected thoughts gets a new thought', () => {
  store.dispatch([
    importText({
      text: `
        - x
          - a
      `,
    }),
    setCursor(['x', 'a']),
    addMulticursor(['x']),
    addMulticursor(['x', 'a']),
  ])

  expect(countFocus(newUncleCommand)).toBe(1)
  expect(store.getState().multicursors).toEqual({})
  expect(store.getState().isKeyboardOpen).toBe(true)
})
