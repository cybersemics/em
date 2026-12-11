import { keyboardOpenActionCreator as keyboardOpen } from '../../actions/keyboardOpen'
import { longPressActionCreator as longPress } from '../../actions/longPress'
import { toggleCommandUniverseActionCreator as toggleCommandUniverse } from '../../actions/toggleCommandUniverse'
import { LongPressState } from '../../constants'
import * as selection from '../../device/selection'
import store from '../../stores/app'
import { resetStores } from '../../stores/ministore'
import scrollContainerStore from '../../stores/scrollContainerStore'
import touchStore from '../../stores/touchStore'
import dispatchTouchEvent from '../../test-helpers/dispatchTouchEvent'
import initStore from '../../test-helpers/initStore'
import debugLog from '../debugLog'
import initEvents from '../initEvents'

const stateChangeListenerRef = vi.hoisted(
  () =>
    ({
      current: null as
        | null
        | ((event: { oldState: 'active' | 'passive' | 'hidden'; newState: 'active' | 'passive' | 'hidden' }) => void),
    }) as {
      current:
        | null
        | ((event: { oldState: 'active' | 'passive' | 'hidden'; newState: 'active' | 'passive' | 'hidden' }) => void)
    },
)

vi.mock('page-lifecycle', () => ({
  default: {
    addEventListener: vi.fn((eventName: string, listener: typeof stateChangeListenerRef.current) => {
      if (eventName === 'statechange') {
        stateChangeListenerRef.current = listener
      }
    }),
    removeEventListener: vi.fn((eventName: string, listener: typeof stateChangeListenerRef.current) => {
      if (eventName === 'statechange' && stateChangeListenerRef.current === listener) {
        stateChangeListenerRef.current = null
      }
    }),
  },
}))

vi.mock('../../browser', async importOriginal => {
  const actual = await importOriginal<typeof import('../../browser')>()
  return { ...actual, isTouch: true, isSafari: () => true }
})

vi.mock('../../device/selection', async importOriginal => {
  const actual = await importOriginal<typeof import('../../device/selection')>()
  return { ...actual, clear: vi.fn() }
})

beforeEach(async () => {
  await initStore()
  // Opening the Command Universe clears the selection, so a test that opens it must not leak that call into the next.
  vi.mocked(selection.clear).mockClear()
})

afterEach(() => {
  initEvents(store).cleanup()
})

it('allows cursor events again when a new touch starts', () => {
  initEvents(store)
  touchStore.update({ suppressCursorAfterTouch: true })

  window.dispatchEvent(new TouchEvent('touchstart'))

  expect(touchStore.getState().suppressCursorAfterTouch).toBe(false)
})

// Also covered on a device by src/e2e/iOS/__tests__/gestures.ios27.ts, see the comment there
describe('press on the caret', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  it('is latched for a touch that lands on the editable holding the caret', () => {
    initEvents(store)
    const editable = document.createElement('div')
    editable.setAttribute('data-editable', 'true')
    editable.setAttribute('contenteditable', 'true')
    editable.textContent = 'abc'
    document.body.appendChild(editable)
    editable.focus()
    window.getSelection()!.collapse(editable.firstChild!, 0)

    dispatchTouchEvent('touchstart', [{ identifier: 0, clientX: 0, clientY: 0 }], { target: editable })

    expect(touchStore.getState().pressOnCaret).toBe(true)
  })

  // https://github.com/cybersemics/em/issues/5844
  it('is not latched for a touch at the same point that lands on an element drawn over the editable', () => {
    initEvents(store)
    const editable = document.createElement('div')
    editable.setAttribute('data-editable', 'true')
    editable.setAttribute('contenteditable', 'true')
    editable.textContent = 'abc'
    const bullet = document.createElement('span')
    bullet.setAttribute('aria-label', 'bullet')
    document.body.append(bullet, editable)
    editable.focus()
    window.getSelection()!.collapse(editable.firstChild!, 0)

    dispatchTouchEvent('touchstart', [{ identifier: 0, clientX: 0, clientY: 0 }], { target: bullet })

    expect(touchStore.getState().pressOnCaret).toBe(false)
  })
})

// https://github.com/cybersemics/em/issues/1596
it('keeps the Command Universe open when the app is hidden and restored', () => {
  initEvents(store)

  store.dispatch(toggleCommandUniverse({ value: true }))
  expect(store.getState().showCommandUniverse).toBe(true)
  expect(stateChangeListenerRef.current).toBeTruthy()

  stateChangeListenerRef.current!({
    oldState: 'active',
    newState: 'hidden',
  })
  stateChangeListenerRef.current!({
    oldState: 'hidden',
    newState: 'active',
  })

  expect(store.getState().showCommandUniverse).toBe(true)
})

// Clear Thought moves the caret through a hidden input (asyncFocus), which briefly leaves nothing focused and thus
// triggers an active -> passive transition. On iOS Capacitor document.hasFocus() is false after a native
// drag-and-drop, so the app switch heuristic misfired and cleared the caret the command had just placed, taking the
// faux carets and the keyboard with it.
// https://github.com/cybersemics/em/pull/4520#issuecomment-5288476536
it('does not clear the selection when the app becomes passive with nothing focused', async () => {
  initEvents(store)
  const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false)

  stateChangeListenerRef.current!({ oldState: 'active', newState: 'passive' })
  await vi.advanceTimersByTimeAsync(50)

  expect(selection.clear).not.toHaveBeenCalled()
  hasFocus.mockRestore()
})

// https://github.com/cybersemics/em/issues/1468
it('clears the selection when the app becomes passive while a thought is focused', async () => {
  initEvents(store)
  const editable = document.createElement('input')
  document.body.appendChild(editable)
  editable.focus()
  const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false)

  stateChangeListenerRef.current!({ oldState: 'active', newState: 'passive' })
  await vi.advanceTimersByTimeAsync(50)

  expect(selection.clear).toHaveBeenCalled()
  hasFocus.mockRestore()
  editable.remove()
})

describe('returning to the app while editing', () => {
  /** Hides the app with the keyboard open, waits the given time, and brings it back through passive to active. */
  const switchAway = async (ms: number) => {
    store.dispatch(keyboardOpen({ value: true }))
    vi.mocked(selection.clear).mockClear()
    stateChangeListenerRef.current!({ oldState: 'active', newState: 'passive' })
    stateChangeListenerRef.current!({ oldState: 'passive', newState: 'hidden' })
    await vi.advanceTimersByTimeAsync(ms)
    stateChangeListenerRef.current!({ oldState: 'hidden', newState: 'passive' })
    stateChangeListenerRef.current!({ oldState: 'passive', newState: 'active' })
    await vi.advanceTimersByTimeAsync(200)
  }

  // iOS Safari refocused the thought and shrank the visual viewport to the keyboard height after 57 minutes away, but
  // drew no keyboard, so the keyboard toolbar floated mid-screen.
  it('ends edit mode after a long absence', async () => {
    initEvents(store)
    await switchAway(60_000)
    expect(selection.clear).toHaveBeenCalledTimes(1)
  })

  it('keeps edit mode after a quick app switch', async () => {
    initEvents(store)
    await switchAway(5_000)
    expect(selection.clear).not.toHaveBeenCalled()
  })

  it('leaves the selection alone when the keyboard was closed', async () => {
    initEvents(store)
    store.dispatch(keyboardOpen({ value: false }))
    vi.mocked(selection.clear).mockClear()
    stateChangeListenerRef.current!({ oldState: 'active', newState: 'hidden' })
    await vi.advanceTimersByTimeAsync(60_000)
    stateChangeListenerRef.current!({ oldState: 'hidden', newState: 'active' })
    await vi.advanceTimersByTimeAsync(200)
    expect(selection.clear).not.toHaveBeenCalled()
  })
})

// The nav bar was reported drawn mid-screen after returning to the app, and the debug log held nothing about the viewport to show whether iOS had left it at the keyboard-open size.
it('logs the viewport geometry when the app resumes and again once it settles', async () => {
  initEvents(store)
  debugLog.setEnabled(true)
  debugLog.clear()

  stateChangeListenerRef.current!({ oldState: 'hidden', newState: 'passive' })
  stateChangeListenerRef.current!({ oldState: 'passive', newState: 'active' })
  await vi.advanceTimersByTimeAsync(1000)

  const viewportEntries = debugLog.read().filter(entry => entry.type === 'viewport')
  expect(viewportEntries.map(entry => entry.reason)).toEqual(['resume', 'settled'])
  expect(viewportEntries[0]).toMatchObject({
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    clientHeight: document.documentElement.clientHeight,
    isKeyboardOpen: store.getState().isKeyboardOpen,
  })
})

// https://github.com/cybersemics/em/issues/5972
it('logs the viewport on the frame in which the visual viewport changes after the app resumes', async () => {
  const visualViewport = Object.assign(new EventTarget(), { width: 393, height: 793, offsetTop: 0, scale: 1 })
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: visualViewport })
  initEvents(store)
  debugLog.setEnabled(true)
  debugLog.clear()

  stateChangeListenerRef.current!({ oldState: 'hidden', newState: 'passive' })
  stateChangeListenerRef.current!({ oldState: 'passive', newState: 'active' })
  await vi.advanceTimersByTimeAsync(100)
  // iOS changed the visual viewport without firing a resize event
  visualViewport.height = -59
  await vi.advanceTimersByTimeAsync(900)
  visualViewport.height = 793
  // the watch has ended, so this change is not logged
  await vi.advanceTimersByTimeAsync(100)

  const viewportEntries = debugLog.read().filter(entry => entry.type === 'viewport')
  initEvents(store).cleanup()
  Reflect.deleteProperty(window, 'visualViewport')

  expect(viewportEntries.map(entry => [entry.reason, entry.visualViewportHeight])).toEqual([
    ['resume', 793],
    ['frame', -59],
    ['settled', -59],
  ])
})

it('logs a viewport resize only when the geometry changes', () => {
  initEvents(store)
  debugLog.setEnabled(true)
  debugLog.clear()

  window.dispatchEvent(new Event('resize'))
  window.dispatchEvent(new Event('resize'))

  const viewportEntries = debugLog.read().filter(entry => entry.type === 'viewport')
  expect(viewportEntries.map(entry => entry.reason)).toEqual(['resize'])
})

// Fixed elements were reported out of place after scrolling, and the debug log only recorded the viewport on resize, so nothing showed the geometry around a scroll. Logging every scroll event would flood the bounded log, so only the start and end are written.
it('logs the viewport once at the start and once at the end of a scroll', async () => {
  initEvents(store)
  debugLog.setEnabled(true)
  debugLog.clear()

  window.dispatchEvent(new Event('scroll'))
  await vi.advanceTimersByTimeAsync(100)
  window.dispatchEvent(new Event('scroll'))
  await vi.advanceTimersByTimeAsync(100)
  window.dispatchEvent(new Event('scroll'))
  await vi.advanceTimersByTimeAsync(150)

  const viewportEntries = debugLog.read().filter(entry => entry.type === 'viewport')
  expect(viewportEntries.map(entry => entry.reason)).toEqual(['scrollStart', 'scrollEnd'])
})

// https://github.com/cybersemics/em/issues/5255
it('does not clear the selection after cleanup when the passive-state timer was armed before it', async () => {
  const { cleanup } = initEvents(store)
  const editable = document.createElement('input')
  document.body.appendChild(editable)
  editable.focus()
  const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false)
  vi.mocked(selection.clear).mockClear()

  stateChangeListenerRef.current!({ oldState: 'active', newState: 'passive' })
  cleanup()
  await vi.advanceTimersByTimeAsync(50)

  expect(selection.clear).not.toHaveBeenCalled()
  hasFocus.mockRestore()
  editable.remove()
})

describe('scroll-at-edge container', () => {
  /** Drags a thought over the given element, near enough to the top edge to start scroll-at-edge. */
  const dragOver = (target: HTMLElement) => {
    store.dispatch(longPress({ value: LongPressState.DragInProgress }))
    // jsdom implements neither Touch nor touch lists, so the one touch the handler reads is defined on the event.
    const event = new TouchEvent('touchmove', { bubbles: true })
    Object.defineProperty(event, 'touches', { value: [{ clientX: 10, clientY: 10 }] })
    target.dispatchEvent(event)
  }

  // https://github.com/cybersemics/em/issues/5255
  it('releases the element it was scrolling when the drag ends', () => {
    initEvents(store)
    const toolbar = document.createElement('div')
    toolbar.setAttribute('data-scroll-at-edge', '')
    document.body.appendChild(toolbar)

    dragOver(toolbar)
    expect(scrollContainerStore.getState().element).toBe(toolbar)

    window.dispatchEvent(new TouchEvent('touchend'))
    expect(scrollContainerStore.getState().element).toBe(window)
    toolbar.remove()
  })

  // https://github.com/cybersemics/em/issues/5255
  it('is back to the window after a reset', () => {
    initEvents(store)
    const toolbar = document.createElement('div')
    toolbar.setAttribute('data-scroll-at-edge', '')
    document.body.appendChild(toolbar)

    dragOver(toolbar)
    resetStores()

    expect(scrollContainerStore.getState().element).toBe(window)
    toolbar.remove()
  })
})
