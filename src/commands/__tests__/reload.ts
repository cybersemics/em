import { closeModalActionCreator as closeModal } from '../../actions/closeModal'
import { showModalActionCreator as showModal } from '../../actions/showModal'
import { keyDown } from '../../commands'
import { thoughtspaceRuntime } from '../../data-providers/thoughtspace'
import store from '../../stores/app'
import initStore from '../../test-helpers/initStore'

/** The reload of the stubbed window.location. JSDOM does not implement navigation, so the test reads the reload from here. */
const reload = vi.fn()

beforeEach(() => {
  initStore()
  reload.mockClear()
  vi.stubGlobal('location', { ...window.location, reload })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

it('reloads the app on Command + R', async () => {
  // A fresh state opens the welcome modal.
  store.dispatch(closeModal())

  keyDown(new KeyboardEvent('keydown', { key: 'r', metaKey: true }))

  await vi.runAllTimersAsync()
  expect(reload).toHaveBeenCalledOnce()
})

it('reloads the app on Command + R while a modal is open', async () => {
  store.dispatch(showModal({ id: 'settings' }))

  keyDown(new KeyboardEvent('keydown', { key: 'r', metaKey: true }))

  await vi.runAllTimersAsync()
  expect(reload).toHaveBeenCalledOnce()
})

it('waits for thoughts to be saved before reloading', async () => {
  store.dispatch(closeModal())
  /** Finishes saving. Set once the command waits for it. */
  let saved: () => void = () => {}
  const waitForIdle = vi.spyOn(thoughtspaceRuntime, 'waitForIdle').mockReturnValue(
    new Promise(resolve => {
      saved = resolve
    }),
  )

  keyDown(new KeyboardEvent('keydown', { key: 'r', metaKey: true }))
  await vi.advanceTimersByTimeAsync(10)
  expect(reload).not.toHaveBeenCalled()

  saved()
  await vi.advanceTimersByTimeAsync(0)
  expect(reload).toHaveBeenCalledOnce()
  waitForIdle.mockRestore()
})
