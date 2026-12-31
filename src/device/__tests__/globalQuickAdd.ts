import { importTextActionCreator as importText } from '../../actions/importText'
import { toggleAbsoluteContextActionCreator as toggleAbsoluteContext } from '../../actions/toggleAbsoluteContext'
import { ABSOLUTE_TOKEN, HOME_TOKEN } from '../../constants'
import exportContext from '../../selectors/exportContext'
import store from '../../stores/app'
import expectPathToEqual from '../../test-helpers/expectPathToEqual'
import initStore from '../../test-helpers/initStore'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import globalQuickAdd from '../globalQuickAdd'

/** The captures that desktop/src/quick_add.rs holds until the page takes them. */
const mockCaptures: string[] = []

/** The capture event listener registered by the module, so that the test can report a capture. */
let mockReportCapture: (() => void) | null = null

vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
  invoke: (command: string, args?: { count: number }) => {
    if (command === 'quick_add_captures') return Promise.resolve([...mockCaptures])
    if (command === 'remove_quick_add_captures') mockCaptures.splice(0, args!.count)
    return Promise.resolve()
  },
}))

vi.mock('@tauri-apps/api/event', () => ({
  listen: (event: string, handler: () => void) => {
    if (event === 'global-quick-add') mockReportCapture = handler
    return Promise.resolve(() => {})
  },
}))

/** Captures the text in the Global Quick Add box, as quick_add.rs queues it and reports it to the page. */
const capture = async (text: string) => {
  mockCaptures.push(text)
  mockReportCapture!()
  await vi.runAllTimersAsync()
}

beforeEach(() => {
  mockCaptures.length = 0
  mockReportCapture = null
})

beforeEach(initStore)

// https://github.com/cybersemics/em/issues/5194
it('adds a captured thought to the absolute context without moving the cursor or the root', async () => {
  store.dispatch([importText({ text: '- a\n- b' }), setCursor(['a'])])
  globalQuickAdd.init()
  await vi.runAllTimersAsync()

  await capture('buy milk')

  const state = store.getState()
  expect(exportContext(state, [ABSOLUTE_TOKEN], 'text/plain')).toBe(`- ${ABSOLUTE_TOKEN}
  - buy milk`)
  expect(exportContext(state, [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a
  - b`)
  expectPathToEqual(state, state.cursor, ['a'])
  expect(state.rootContext).toEqual([HOME_TOKEN])
})

it('adds a captured thought after the thoughts already in the absolute context', async () => {
  store.dispatch([toggleAbsoluteContext(), importText({ text: '- x\n- y' }), toggleAbsoluteContext()])
  globalQuickAdd.init()
  await vi.runAllTimersAsync()

  await capture('buy milk')

  expect(exportContext(store.getState(), [ABSOLUTE_TOKEN], 'text/plain')).toBe(`- ${ABSOLUTE_TOKEN}
  - x
  - y
  - buy milk`)
})

it('adds the thoughts captured before the page was listening once it is', async () => {
  mockCaptures.push('first', 'second')
  globalQuickAdd.init()
  await vi.runAllTimersAsync()

  expect(exportContext(store.getState(), [ABSOLUTE_TOKEN], 'text/plain')).toBe(`- ${ABSOLUTE_TOKEN}
  - first
  - second`)
})

it('adds captures made in quick succession in the order they were made, each once', async () => {
  globalQuickAdd.init()
  await vi.runAllTimersAsync()

  // Report two captures before the first has been added.
  mockCaptures.push('first')
  mockReportCapture!()
  mockCaptures.push('second')
  mockReportCapture!()
  await vi.runAllTimersAsync()

  expect(exportContext(store.getState(), [ABSOLUTE_TOKEN], 'text/plain')).toBe(`- ${ABSOLUTE_TOKEN}
  - first
  - second`)
  expect(mockCaptures).toEqual([])
})
