import { isTauri } from '@tauri-apps/api/core'
import _ from 'lodash'
import lifecycle from 'page-lifecycle'
import { Store } from 'redux'
import LifecycleState from '../@types/LifecycleState'
import Path from '../@types/Path'
import State from '../@types/State'
import Timer from '../@types/Timer'
import { alertActionCreator as alert } from '../actions/alert'
import { errorActionCreator as error } from '../actions/error'
import { gestureMenuActionCreator as gestureMenu } from '../actions/gestureMenu'
import { longPressActionCreator as longPress } from '../actions/longPress'
import { setCursorActionCreator as setCursor } from '../actions/setCursor'
import { isCapacitor, isSafari, isTouch } from '../browser'
import { beforeInput, keyDown, keyUp } from '../commands'
import { AlertType, DEFAULT_FONT_SIZE, LongPressState } from '../constants'
import initKeyboardSelection from '../device/initKeyboardSelection'
import nativeHistory from '../device/nativeHistory'
import * as selection from '../device/selection'
import systemMenu from '../device/systemMenu'
import virtualKeyboardHandler from '../device/virtual-keyboard'
import decodeThoughtsUrl from '../selectors/decodeThoughtsUrl'
import getThoughtById from '../selectors/getThoughtById'
import pathExists from '../selectors/pathExists'
import store from '../stores/app'
import { updateCaretRect } from '../stores/caretRectStore'
import commandEmitter from '../stores/commandEmitter'
import { updateCommandState } from '../stores/commandStateStore'
import distractionFreeTypingStore from '../stores/distractionFreeTypingStore'
import ministore from '../stores/ministore'
import multitouchStore, { updateMultitouch } from '../stores/multitouchStore'
import osVersionStore from '../stores/osVersionStore'
import scrollContainerStore from '../stores/scrollContainerStore'
import { updateScrollTop } from '../stores/scrollTopStore'
import selectionRangeStore from '../stores/selectionRangeStore'
import storageModel from '../stores/storageModel'
import syncStatusStore from '../stores/syncStatusStore'
import touchStore from '../stores/touchStore'
import { updateSize } from '../stores/viewportStore'
import isRoot from '../util/isRoot'
import pathToContext from '../util/pathToContext'
import debugLog from './debugLog'
import durations from './durations'
import equalPath from './equalPath'
import head from './head'

// the width of the scroll-at-edge zone at the top/bottom of the screen (for vertical scrolling) or left/right of the screen (for horizontal scrolling)
const TOOLBAR_SCROLLATEDGE_SIZE = 50
const WINDOW_SCROLLATEDGE_UP_SIZE = 120
const WINDOW_SCROLLATEDGE_DOWN_SIZE = 100

// the top speed of the scroll-at-edge expressed pixels per % of scroll-at-edge zone
const TOOLBAR_SCROLLATEDGE_SPEED = 1.25
const WINDOW_SCROLLATEDGE_SPEED = 2

/** How often to save the selection offset to storage when it changes. */
const SELECTION_CHANGE_THROTTLE = 200

/** Set in sessionStorage once a selection has been shown in the tab on WebKit 27, after which WebKit withholds touches near the caret for the life of the tab, across reloads (#5895). */
const WITHHOLDS_TOUCHES_KEY = 'em-withholds-touches'

/** The pending selection.clear that fires if the device stays in the passive state (see onStateChange). A ministore whose dispose clears the timer, so that cleanup and a reset between tests cancel it rather than leaving it to fire later. */
const passiveTimeoutStore = ministore<{ timer: Timer | null }>(
  { timer: null },
  { dispose: ({ timer }) => clearTimeout(timer ?? undefined) },
)

/** How long the PWA must have been in the background, with the keyboard open when it left, before edit mode is ended on return. On iOS Safari the web view refocuses the thought it was editing and shrinks visualViewport to the keyboard-open height, but after a long enough absence it does not draw the keyboard, so the keyboard toolbar floats mid-screen over nothing. Both the 52s and 57-minute returns in the one log that captured this refocused and shrank the viewport; the user saw it after "more than a minute or so". Shorter returns are left alone so that switching apps to copy something and coming straight back keeps the keyboard. */
const RESUME_STALE_KEYBOARD_DELAY = 30000

/** How long after the app becomes active to end edit mode, so that it runs after iOS has restored focus to the editable. The focus events landed within 15ms of the active transition in the log that captured it. */
const RESUME_BLUR_DELAY = 100

/** When the app was last hidden, how long it stayed hidden until it became visible again (held until the active transition that follows), and the pending selection.clear that ends edit mode on return from a long absence. A ministore whose dispose clears the timer, like passiveTimeoutStore. */
const resumeKeyboardStore = ministore<{ hiddenAt: number | null; hiddenFor: number | null; timer: Timer | null }>(
  { hiddenAt: null, hiddenFor: null, timer: null },
  { dispose: ({ timer }) => clearTimeout(timer ?? undefined) },
)

/** How long after the app resumes to log the viewport geometry a second time. On iOS the viewport can finish resizing after the page is already active, such as when a keyboard that was open when the app was backgrounded is dismissed, and it may do so without firing a resize event, so a second snapshot shows where the viewport settled. */
const RESUME_SETTLE_DELAY = 1000

/** Timer for the settled viewport snapshot logged after the app resumes. A ministore whose dispose clears the timer, like passiveTimeoutStore. */
const resumeSettleTimeoutStore = ministore<{ timer: Timer | null }>(
  { timer: null },
  { dispose: ({ timer }) => clearTimeout(timer ?? undefined) },
)

/** The pending frame of the per-frame visual viewport watch that runs after the app resumes. A ministore whose dispose cancels the frame, like passiveTimeoutStore. */
const resumeFrameWatchStore = ministore<{ frame: number | null }>(
  { frame: null },
  { dispose: ({ frame }) => cancelAnimationFrame(frame ?? 0) },
)

/** How long scrolling must pause before the scroll is considered finished and its end is logged. Covers the gaps between scroll events during momentum scrolling on iOS. */
const SCROLL_END_DELAY = 150

/** Timer for the viewport snapshot logged when a scroll ends. A pending timer also marks a scroll in progress, so that only its first scroll event logs a start. A ministore whose dispose clears the timer, like passiveTimeoutStore. */
const scrollEndTimeoutStore = ministore<{ timer: Timer | null }>(
  { timer: null },
  { dispose: ({ timer }) => clearTimeout(timer ?? undefined) },
)

/** Whether a thought drag can scroll vertically at the edge of the screen. */
const canScrollThoughtAtEdge = (state: State) =>
  state.longPress === LongPressState.DragInProgress && state.alert?.alertType !== AlertType.DeleteDropHint

/** A scroll-at-edge function that will continue scrolling smoothly in a given direction until scroll-at-edge.stop is called. Takes a number of pixels to scroll each iteration. */
const scrollAtEdge = (() => {
  /** Cubic easing function. */
  const ease = (n: number) => Math.pow(n, 3)

  // if true, the window or scroll container will continue to be scrolled at the current rate without user interaction
  let autoscrolling = true

  // scroll speed (-1 to 1)
  const rate = { x: 0, y: 0 }

  /** Scroll vertically in the direction given by rate until stop is called. Defaults to scrolling the window, or you can pass an element to scroll. */
  const scroll = () => {
    // Recheck eligibility even when the finger is still. The drag may have ended or entered the quick-delete gutter.
    const state = store.getState()
    if (!state.dragCommand && !canScrollThoughtAtEdge(state)) {
      autoscrolling = false
      return
    }

    const scrollContainer = scrollContainerStore.getState().element
    const el = scrollContainer || window

    const scrollLeft = (scrollContainer as HTMLElement).scrollLeft ?? document.documentElement.scrollLeft
    const scrollLeftNew = Math.max(0, scrollLeft + rate.x)
    const scrollTop = (scrollContainer as HTMLElement).scrollTop ?? document.documentElement.scrollTop
    const scrollTopNew = Math.max(0, scrollTop + rate.y)

    // if we have hit the end, stop autoscrolling
    // i.e. if the next increment would not change scrollTop
    if (scrollLeftNew === scrollLeft && scrollTopNew === scrollTop) {
      autoscrolling = false
      return
    }

    // Drag edge scrolling deliberately moves the viewport even while native touch scrolling is disabled.
    if (el === window) window.dispatchEvent(new Event('em-scroll'))
    el.scrollTo(scrollLeftNew, scrollTopNew)
    // Record where the window actually landed, which the browser clamps at the end of the page, so that the touch
    // backend does not mistake the scroll event that follows for a native scroll and end the drag (#6281).
    if (!scrollContainer || scrollContainer === window) {
      scrollContainerStore.update({ windowScrollTop: document.documentElement.scrollTop })
    }
    window.requestAnimationFrame(() => {
      if (autoscrolling) {
        scroll()
      }
    })
  }

  /** Starts the scroll-at-edge or, if already scrolling, updates the scroll rate (-1 to 1). */
  const start = ({ x, y }: { x?: number; y?: number }) => {
    // update the scroll rate
    if (x != null) {
      rate.x = ease(x ?? 1)
    }
    if (y != null) {
      rate.y = ease(y ?? 1)
    }

    // if already scrolling, just adjust the scroll rate and bail
    if (autoscrolling) return

    autoscrolling = true
    scroll()
  }

  /** Stops scrolling. */
  const stop = () => {
    autoscrolling = false
  }

  return { start, stop }
})()

/** Saves a pending edit, and warns on close if saving is in progress. */
const onBeforeUnload = (e: BeforeUnloadEvent) => {
  // The page unloads without a blur, which is otherwise what saves an edit that is held (see Editable). The page may be
  // gone before the edit is written to the database, so warn the user, who can stay on the page to let it finish.
  const { thoughts } = store.getState()
  commandEmitter.trigger('command')
  const isEditSaving = store.getState().thoughts !== thoughts

  const syncStatus = syncStatusStore.getState()
  if (
    isEditSaving ||
    (syncStatus.savingProgress < 1 &&
      // do not warn user if importing, since it is resumable
      store.getState().alert?.alertType !== AlertType.ImportFile)
  ) {
    // Note: Showing confirmation dialog can vary between browsers.
    // See: https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeunload_event
    e.preventDefault()
    e.returnValue = ''
    return ''
  }
}

type EventHandlers = {
  keyDown: typeof keyDown
  keyUp: typeof keyUp
  cleanup: () => void
}

let eventHandlers: EventHandlers | null = null

/** Add window event handlers once. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const initEvents = (store: Store<State, any>) => {
  if (eventHandlers) return eventHandlers

  /** Reads the numeric browser history state used by updateUrlHistory. */
  const historyState = () => (typeof window.history.state === 'number' ? window.history.state : 0)

  let lastState: number = historyState()
  let lastPath: Path | null
  /** The selection in the thought or note being edited when the current single-finger touch began on iOS, or null
   * outside such a touch. Set by onTouchStart, cleared by onTouchEnd, and compared by onSelectionChange. */
  let selectionAtTouchStart: selection.SavedSelection | null = null

  /** Tracks pushState/replaceState writes so popstate direction is based on fresh history state. */
  const trackHistoryState = () => {
    const pushState = window.history.pushState.bind(window.history)
    const replaceState = window.history.replaceState.bind(window.history)

    window.history.pushState = ((state, title, url) => {
      if (typeof state === 'number') {
        lastState = state
        lastPath = store.getState().cursor
      }
      return pushState(state, title, url)
    }) as History['pushState']

    window.history.replaceState = ((state, title, url) => {
      if (typeof state === 'number') {
        lastState = state
        lastPath = store.getState().cursor
      }
      return replaceState(state, title, url)
    }) as History['replaceState']

    return () => {
      window.history.pushState = pushState
      window.history.replaceState = replaceState
    }
  }

  const untrackHistoryState = trackHistoryState()

  /** Popstate event listener; setCursor on browser history forward/backward. */
  const onPopstate = (e: PopStateEvent) => {
    const state = store.getState()

    // A history entry outlives its thoughts, so require them to exist; a deleted thought decodes to a null path instead of reaching pathToContext, which throws on a missing thought.
    const { path, contextViews } = decodeThoughtsUrl(state, { exists: true })
    const direction = !lastState || lastState > e.state ? 'back' : 'forward'

    // Skip an entry whose thought has since been deleted or moved, continuing in the same direction until an entry resolves to an existing path. The cursor is left untouched in the meantime.
    if (!path || !pathExists(state, pathToContext(state, path))) {
      lastState = e.state
      window.history[direction]()
      return
    }

    if (!lastPath) {
      lastPath = state.cursor
    }

    if (equalPath(lastPath, path)) {
      window.history[direction]()
    }

    lastPath = path
    lastState = e.state

    const toRoot = isRoot(path)

    // clear the selection if root
    if (toRoot) {
      selection.clear()
    }

    // set the cursor
    const cursor = toRoot ? null : path

    // check if path is the root, since decodeThoughtsUrl returns a rooted path rather than null
    store.dispatch(setCursor({ path: cursor, replaceContextViews: contextViews }))
  }

  /** Save selection offset to storage, throttled. */
  const saveSelectionOffset = _.throttle(
    () => {
      // editables are not long-pressable on desktop, so the range will only be a concern on mobile
      if (isTouch) selectionRangeStore.update(!selection.isCollapsed())
      if (isTouch && !selection.isCollapsed() && (osVersionStore.getState() ?? 0) >= 27) {
        sessionStorage.setItem(WITHHOLDS_TOUCHES_KEY, 'true')
      }
      storageModel.set('cursor', value => ({
        path: value?.path || store.getState().cursor,
        offset: selection.offsetThought(),
      }))
    },
    SELECTION_CHANGE_THROTTLE,
    { leading: false },
  )

  /** Selection change event listener; save selection offset to storage, update command state store. */
  const onSelectionChange = () => {
    // iOS moves the caret under a finger that is still down only when it is dragging it, whether the press began on the
    // caret or was held elsewhere in the text. Either way the touch belongs to native caret repositioning, so it is
    // latched like a press on the caret, and its gesture is abandoned on the next move (#6313). A gesture leaves the
    // caret where it is until the finger lifts.
    if (selectionAtTouchStart && !touchStore.getState().pressOnCaret) {
      const current = selection.save()
      // A held press elsewhere in a note can also turn a selected word into a caret. Moving a selection handle keeps
      // the range open, and moving focus to another editor does not reposition the caret in this note.
      if (
        current &&
        (selectionAtTouchStart.anchor
          ? !current.anchor &&
            selection.isNote() &&
            document.activeElement?.contains(selectionAtTouchStart.node) &&
            document.activeElement.contains(current.node)
          : current.node !== selectionAtTouchStart.node || current.offset !== selectionAtTouchStart.offset)
      ) {
        touchStore.update({ pressOnCaret: true })
      }
    }

    // save selection offset to storage, throttled
    saveSelectionOffset()

    // update command state store
    updateCommandState(store.getState())

    updateCaretRect()
  }

  /** Input event listener. The caret is measured again after the text changes, since a deletion moves the caret without
   * the browser firing another selectionchange once the new text has been laid out. */
  const onInput = () => updateCaretRect()

  /** Beforeinput event listener. Native undo/redo gestures, and the events nativeHistory dispatches to keep WebKit's history usable, are consumed by nativeHistory before em's own handling sees them. */
  const onBeforeInput = (e: InputEvent) => {
    if (nativeHistory.beforeInput(e)) return
    beforeInput(e)
  }

  /** MouseMove event listener. */
  const onMouseMove = _.debounce(
    () => distractionFreeTypingStore.update(false),
    durations.get('distractionFreeTypingThrottle'),
    {
      leading: true,
    },
  )

  /** Handles scroll-at-edge on drag near the edge of the screen on mobile. */
  // TOOD: Scroll-at-edge for desktop. mousemove is not propagated when drag-and-drop is activated. We may need to tap into canDrop.
  const onTouchMove = (e: TouchEvent) => {
    const state = store.getState()
    const target = e.target as HTMLElement

    if (state.dragCommand) {
      const x = e.touches[0].clientX
      if (x < TOOLBAR_SCROLLATEDGE_SIZE) {
        const rate = 1 + ((TOOLBAR_SCROLLATEDGE_SIZE - x) * TOOLBAR_SCROLLATEDGE_SPEED) / TOOLBAR_SCROLLATEDGE_SIZE
        scrollAtEdge.start({ x: -rate })
      }
      // start scrolling down when within 100px of the right edge of the screen
      else if (x > window.innerWidth - TOOLBAR_SCROLLATEDGE_SIZE) {
        const rate =
          1 +
          ((x - window.innerWidth + TOOLBAR_SCROLLATEDGE_SIZE) * TOOLBAR_SCROLLATEDGE_SPEED) / TOOLBAR_SCROLLATEDGE_SIZE
        scrollAtEdge.start({ x: rate })
      }
      // stop scrolling when not near the edge of the screen
      else {
        scrollAtEdge.stop()
      }
    } else if (canScrollThoughtAtEdge(state)) {
      const y = e.touches[0].clientY
      scrollContainerStore.update({ element: (target.closest('[data-scroll-at-edge]') as HTMLElement) || window })

      // start scrolling up when within 120px of the top edge of the screen
      if (y < WINDOW_SCROLLATEDGE_UP_SIZE) {
        const rate = 1 + ((WINDOW_SCROLLATEDGE_UP_SIZE - y) * WINDOW_SCROLLATEDGE_SPEED) / WINDOW_SCROLLATEDGE_UP_SIZE
        scrollAtEdge.start({ y: -rate })
      }
      // start scrolling down when within 100px of the bottom edge of the screen
      else if (y > window.innerHeight - WINDOW_SCROLLATEDGE_DOWN_SIZE) {
        const rate =
          1 +
          ((y - window.innerHeight + WINDOW_SCROLLATEDGE_DOWN_SIZE) * WINDOW_SCROLLATEDGE_SPEED) /
            WINDOW_SCROLLATEDGE_DOWN_SIZE
        scrollAtEdge.start({ y: rate })
      }
      // stop scrolling when not near the edge of the screen
      else {
        scrollAtEdge.stop()
      }
    }
  }

  /** Stops the scroll-at-edge when dragging stops, releases the element it was scrolling, and clears the caret latch.
   * Every reader of pressOnCaret runs during a touch that has just set it, so clearing here changes nothing today; it
   * keeps the flag's value honest once the press is over, rather than leaving a stale true for whatever reads it next. */
  const onTouchEnd = () => {
    scrollAtEdge.stop()
    scrollContainerStore.reset()
    selectionAtTouchStart = null
    touchStore.update({ pressOnCaret: false, pressInEmptyThought: false })
  }

  /** Clears cursor-event suppression: a new touch means subsequent cursor events belong to a new user gesture, not
   * the completed touch. Also latches whether the touch landed on the caret, i.e. whether the user is reaching for
   * native caret repositioning rather than starting a drag or a gesture (#3763): on iOS Safari the text magnifier, on
   * any caret; elsewhere only on an empty thought, where the context menu is the only route to paste. Latching here
   * rather than in each reader gives the flag a single writer per touch, measures the caret once, and covers touches
   * that never reach an element that mounts useLongPress. Registered in the capture phase because touchstart
   * propagation is unreliable in the bubble phase (see the note on the touchmove listener below); capture also puts it
   * ahead of every reader. */
  const onTouchStart = (e: TouchEvent) => {
    // changedTouches is the finger that just landed; touches[0] is the first one still down, which a second finger
    // arriving mid-edit would measure instead.
    const touch = e.changedTouches[0]
    const state = store.getState()
    const isEmptyThought = !!state.cursor && getThoughtById(state, head(state.cursor))?.value === ''
    touchStore.update({
      pressOnCaret:
        isTouch &&
        (isSafari() || isEmptyThought) &&
        !!touch &&
        // isCaretNear compares the point with the editable's rect, but the bullet overlaps the editable's left edge and a
        // url icon its right, and a touch on either goes to that element. iOS then pans rather than raising the
        // magnifier, and the moves that MultiGesture lets through after MAGNIFIER_DELAY scroll the page (#5844).
        ((e.target instanceof Node &&
          !!document.activeElement?.contains(e.target) &&
          selection.isCaretNear(touch.clientX, touch.clientY)) ||
          // a long press here could start a drag whose touchend never arrives
          (!!sessionStorage.getItem(WITHHOLDS_TOUCHES_KEY) &&
            selection.isInWithheldCaretZone(touch.clientX, touch.clientY))),
      pressInEmptyThought:
        isTouch &&
        isEmptyThought &&
        (osVersionStore.getState() ?? 0) >= 27 &&
        !!touch &&
        // about 3em of the placeholder, so a press farther right still drags
        selection.isRightOfCaret(touch.clientX, touch.clientY, 3 * DEFAULT_FONT_SIZE),
      /** Clears cursor-event suppression: a new touch means subsequent cursor events belong to a new user gesture, not
       * the completed touch. Registered in the capture phase because touchstart propagation is unreliable in the bubble
       * phase (see the note on the touchmove listener below). */
      suppressCursorAfterTouch: false,
    })
    // On iOS a press held anywhere in the text being edited raises the magnifier there, not only a press on the caret.
    // Remember the selection so onSelectionChange can detect native caret repositioning (#6313).
    selectionAtTouchStart =
      isTouch &&
      isSafari() &&
      e.touches.length === 1 &&
      selection.isThought() &&
      (selection.isCollapsed() ||
        (selection.isNote() && e.target instanceof Node && document.activeElement?.contains(e.target)))
        ? selection.save()
        : null
  }

  /**
   * Prevents native pinch-to-zoom on iOS Safari. Safari ignores the viewport `user-scalable=no` /
   * `maximum-scale=1` settings and still allows pinch-to-zoom and two-finger panning of the page,
   * both of which should be inert in the app. `gesturestart`/`gesturechange`/`gestureend` are
   * Safari-only events fired for multi-finger gestures. See #4233.
   */
  const onSafariGesture = (e: Event) => e.preventDefault()

  /**
   * Prevents native behavior during a two-finger gesture (e.g. two-finger tracing or pinch). While the
   * multitouch latch is set, this preventDefaults touchmove so the browser does not move the contentEditable
   * caret / extend the text selection to follow the fingers (observed on iOS Safari) or scroll the page. It is
   * a no-op for single-finger interactions (the latch is only set once a second finger is down), so normal
   * scrolling and text selection are unaffected. Registered non-passively so preventDefault is honored. See #4233.
   *
   * Three or more fingers are left alone, since gestures of that size belong to the OS rather than to em —
   * notably the iOS three-finger swipe that drives undo and redo. Suppressing the default there would fight the
   * system gesture recognizer for touches em has no use for anyway. The latch still covers the tail of a
   * two-finger gesture, when one finger has lifted and the caret would otherwise follow the remaining one.
   */
  const onMultitouchMove = (e: TouchEvent) => {
    if (multitouchStore.getState() && e.touches.length < 3 && e.cancelable) e.preventDefault()
  }

  /**
   * Clears the multitouch latch when a mouse or pen interaction begins, since neither can be part of a
   * multi-touch gesture. Without this the latch, which is otherwise only reset by a fresh single-finger
   * touchstart, would survive indefinitely on a device that has both a touchscreen and a pointer (e.g. a
   * touchscreen laptop or an iPad with a trackpad): after a two-finger touch every subsequent click would be
   * rejected by the tap and mousedown handlers and the cursor could no longer be moved. The terminating
   * tap/click of a multi-touch gesture is unaffected, because the compatibility mousedown/click a touch
   * synthesizes is dispatched without a preceding pointerdown of type mouse. See #4233.
   */
  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') multitouchStore.update(false)
  }

  /** The geometry of the last viewport entry written to the debug log, so that resize events that change nothing it records do not flood the log. */
  let lastViewportLogged = ''

  /** Logs the viewport geometry to the debug log. A resize entry is skipped when the geometry matches the last entry. Resume, settled, scrollStart and scrollEnd entries are always written, so the geometry at every resume and around every scroll is on record even when nothing changed. This makes a layout that was left at the wrong size visible in the log, such as the nav bar drawn mid-screen after returning to the app because iOS kept the keyboard-open viewport height. */
  const logViewport = (reason: 'resize' | 'resume' | 'settled' | 'scrollStart' | 'scrollEnd' | 'frame') => {
    // skip the layout reads below when nothing will be logged
    if (!debugLog.isEnabled()) return
    const visualViewport = window.visualViewport
    const geometry = {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      // height of the layout viewport, which position: fixed and position: sticky elements are laid out against
      clientHeight: document.documentElement.clientHeight,
      visualViewportWidth: visualViewport ? Math.round(visualViewport.width) : null,
      visualViewportHeight: visualViewport ? Math.round(visualViewport.height) : null,
      visualViewportOffsetTop: visualViewport ? Math.round(visualViewport.offsetTop) : null,
      scrollY: Math.round(window.scrollY),
      scrollHeight: document.documentElement.scrollHeight,
      // whether the browser still considers the page landscape, since the visual viewport has been left corrupt after the app switcher's landscape snapshot (#5972)
      orientation: window.screen.orientation?.type ?? null,
      isKeyboardOpen: store.getState().isKeyboardOpen,
    }
    const serialized = JSON.stringify(geometry)
    if (reason === 'resize' && serialized === lastViewportLogged) return
    lastViewportLogged = serialized
    debugLog.log('viewport', { reason, ...geometry })
  }

  /** Watches the visual viewport on every frame until the settled snapshot after the app resumes, and logs the viewport geometry on each frame in which the visual viewport changed. After the app switcher's landscape snapshot, visualViewport.height has gone bad a fraction of a second after resume without firing a resize event (#5972), so only a per-frame read can place the change between the entries around it. Runs for one second per resume, and only while the debug log is enabled. */
  const watchViewportFrames = () => {
    if (!debugLog.isEnabled() || !window.visualViewport) return
    const visualViewport = window.visualViewport
    let last = ''
    /** Reads the visual viewport and logs it if it changed since the last frame. */
    const onFrame = () => {
      const current = `${visualViewport.width},${visualViewport.height},${visualViewport.offsetTop}`
      // the first frame only records the starting point, which the resume entry already logged
      if (last && current !== last) {
        logViewport('frame')
      }
      last = current
      resumeFrameWatchStore.update({ frame: requestAnimationFrame(onFrame) })
    }
    onFrame()
  }

  /** Logs the viewport geometry on resize. */
  const onResizeLog = () => logViewport('resize')

  /** Logs the viewport geometry at the start and end of each scroll, rather than on every scroll event, which fires about once per frame and would flood the bounded log. */
  const onScrollLog = () => {
    if (!debugLog.isEnabled()) return
    if (!scrollEndTimeoutStore.getState().timer) {
      logViewport('scrollStart')
    }
    scrollEndTimeoutStore.reset()
    scrollEndTimeoutStore.update({
      timer: setTimeout(() => {
        scrollEndTimeoutStore.update({ timer: null })
        logViewport('scrollEnd')
      }, SCROLL_END_DELAY),
    })
  }

  /** Handle a page lifecycle state change, i.e. switching apps. */
  const onStateChange = ({ oldState, newState }: { oldState: LifecycleState; newState: LifecycleState }) => {
    passiveTimeoutStore.reset()

    const { hiddenAt } = resumeKeyboardStore.getState()
    const hiddenFor = oldState === 'hidden' && hiddenAt !== null ? Date.now() - hiddenAt : null

    // Log lifecycle transitions so that events can be correlated with the app being backgrounded or foregrounded, e.g. a false Command Center open right before an app switch. More direct than inferring suspension from gaps in the log timeline.
    debugLog.log('lifecycle', { oldState, newState, ...(hiddenFor !== null ? { hiddenFor } : null) })

    if (newState === 'hidden') {
      resumeKeyboardStore.reset()
      resumeKeyboardStore.update({ hiddenAt: Date.now() })
    } else if (oldState === 'hidden') {
      // iOS goes hidden -> passive -> active, so hold the time hidden until the active transition
      resumeKeyboardStore.update({ hiddenAt: null, hiddenFor })
    }

    // After a long absence, iOS Safari restores focus to the editable and reports a keyboard-height visual viewport
    // without drawing the keyboard, leaving the keyboard toolbar shown over nothing. End edit mode so that the app
    // matches what the user sees, as #1468 expects. selection.clear blurs the editable, whose onBlur closes the
    // keyboard state. Capacitor reports the native keyboard itself, so it is left alone.
    const resumedAfter = resumeKeyboardStore.getState().hiddenFor
    if (newState === 'active' && resumedAfter !== null) {
      resumeKeyboardStore.update({ hiddenFor: null })
      if (
        isTouch &&
        isSafari() &&
        !isCapacitor() &&
        resumedAfter >= RESUME_STALE_KEYBOARD_DELAY &&
        store.getState().isKeyboardOpen
      ) {
        resumeKeyboardStore.update({ timer: setTimeout(selection.clear, RESUME_BLUR_DELAY) })
      }
    }

    // Log the viewport geometry when the app resumes and again once it has had time to settle, so that a viewport left at the wrong size by the app switch shows up in the log.
    resumeSettleTimeoutStore.reset()
    resumeFrameWatchStore.reset()
    if (newState === 'active') {
      logViewport('resume')
      watchViewportFrames()
      resumeSettleTimeoutStore.update({
        timer: setTimeout(() => {
          resumeFrameWatchStore.reset()
          logViewport('settled')
        }, RESUME_SETTLE_DELAY),
      })
    }

    // dismiss the gesture alert on hide
    if (newState === 'hidden' || oldState === 'hidden') {
      const state = store.getState()
      if (state.alert?.alertType === AlertType.GestureHint) {
        store.dispatch(alert(null))
      }
      if (state.showGestureMenu) {
        store.dispatch(gestureMenu())
      }
      // we could also persist unsaved data here
    }
    // If the app is backgounded while keyboard is open, then the keyboard will not open when switching back to the app, even when focusNode, document.activeElement, and visualViewport.height all indicate that the keyboard is open. Strangely, the app enters the 'passive' state after hidden -> passive -> active completes. The invalid state can be detected with document.hasFocus(). Since there is no way to force the app to be active when it is passive, then we do not bother trying to re-open the keyboard, and instead disable keyboard is open so that at least it matches what the user sees. Use a timeout to ensure that this is called only when the device stays in the passive state, not when it is moving from hidden -> passive -> active.
    // https://github.com/cybersemics/em/issues/1468
    else if (
      isTouch &&
      isSafari() &&
      oldState === 'active' &&
      newState === 'passive' &&
      document.activeElement &&
      // document.activeElement falls back to the body when nothing is focused, so the keyboard can only be open if
      // some other element has focus. Without this, Clear Thought's asynchronous focus was mistaken for an app
      // switch and the caret it had just placed was cleared. https://github.com/cybersemics/em/pull/4520
      document.activeElement !== document.body &&
      !document.hasFocus()
    ) {
      passiveTimeoutStore.update({ timer: setTimeout(selection.clear, 10) })
    }
  }
  /** Drag leave handler for file drag-and-drop. Does not handle drag end. */
  const dragLeave = _.debounce(() => {
    store.dispatch((dispatch, getState) => {
      // e.dataTransfer.types is not available in dragLeave for some reason, so we check state.draggingFile
      const state = getState()
      if (state.draggingFile) {
        dispatch([alert(null), longPress({ value: LongPressState.Inactive })])
      }
    })
  }, 100)

  /** Drag enter handler for file drag-and-drop. Sets state.longPress to DragInProgress and state.draggingFile to true. */
  const dragEnter = (e: DragEvent) => {
    // dragEnter and dragLeave are called in alternating pairs as the user drags over nested elements: ENTER, LEAVE, ENTER, LEAVE, ENTER
    // In order to detect the end of dragging a file, we need to debounce the dragLeave event and cancel it if dragEnter occurs.
    // Inspired by: https://stackoverflow.com/questions/3144881/how-do-i-detect-a-html5-drag-event-entering-and-leaving-the-window-like-gmail-d

    const hasSelectionRange = selectionRangeStore.getState()
    if (hasSelectionRange) return

    setTimeout(() => {
      dragLeave.cancel()
    })
    if (e.dataTransfer?.types.includes('Files')) {
      store.dispatch([
        alert('Drop to import file'),
        longPress({ value: LongPressState.DragInProgress, draggingFile: true }),
      ])
    }
  }

  /** Drop handler for file drag-and-drop. */
  const drop = (e: DragEvent) => {
    if (e.dataTransfer?.types.includes('Files')) {
      // wait until the next tick so that the thought/subthought drop handler has a chance to be called before draggingFile is reset
      // See: DragAndDropThought and DragAndDropSubthoughts
      setTimeout(() => {
        store.dispatch([alert(null), longPress({ value: LongPressState.Inactive })])
      })
    }
  }

  // prevent browser from restoring the scroll position so that we can do it manually
  window.history.scrollRestoration = 'manual'

  document.addEventListener('selectionchange', onSelectionChange)
  document.addEventListener('input', onInput)
  window.addEventListener('beforeinput', onBeforeInput)
  window.addEventListener('keydown', keyDown)
  window.addEventListener('keyup', keyUp)
  window.addEventListener('popstate', onPopstate)
  window.addEventListener('mousemove', onMouseMove)
  // Note: touchstart may not be propagated after dragHold
  window.addEventListener('touchstart', onTouchStart, { capture: true })
  window.addEventListener('touchmove', onTouchMove)
  window.addEventListener('touchend', onTouchEnd)
  // track the number of active touch points so that multi-touch input can be rejected (e.g. two-finger
  // tracing must not begin a drag-and-drop). Registered in the capture phase for the same reason as
  // onTouchStart above (touchstart may not be propagated), and so that the latch is set before the gesture
  // and drag subsystems read it. See #4233.
  window.addEventListener('touchstart', updateMultitouch, { capture: true })
  window.addEventListener('touchend', updateMultitouch)
  window.addEventListener('touchcancel', updateMultitouch)
  // Registered in the capture phase so that the latch is cleared before the gesture, drag, and cursor-set
  // subsystems read it in the same interaction.
  window.addEventListener('pointerdown', onPointerDown, { capture: true })
  // Multi-touch suppression is registered on touch devices only. macOS Safari fires the same gesture* events for
  // a trackpad pinch, where zooming the page is legitimate browser behavior that must not be blocked. And a
  // non-passive (blocking) touchmove listener on window marks the entire viewport as a blocking touch-handler
  // region, which changes how Chrome composites the page and shifts the subpixel anti-aliasing of composited
  // elements such as the NavBar home icon; that is invisible to the user, but it breaks the render-thoughts
  // image snapshots on desktop, where the listener can never fire anyway. See #4233.
  if (isTouch) {
    // prevent the native caret / text selection and scrolling from following the fingers during a multi-touch
    // gesture (non-passive so preventDefault is honored)
    window.addEventListener('touchmove', onMultitouchMove, { passive: false })
    // disable native pinch-to-zoom / two-finger page panning on iOS Safari
    document.addEventListener('gesturestart', onSafariGesture)
    document.addEventListener('gesturechange', onSafariGesture)
    document.addEventListener('gestureend', onSafariGesture)
  }
  window.addEventListener('beforeunload', onBeforeUnload)
  window.addEventListener('scroll', updateScrollTop)
  window.addEventListener('scroll', onScrollLog)
  window.addEventListener('dragenter', dragEnter)
  window.addEventListener('dragleave', dragLeave)
  window.addEventListener('drop', drop)

  const resizeHost = window.visualViewport || window
  resizeHost.addEventListener('resize', updateSize)
  resizeHost.addEventListener('resize', onResizeLog)
  // While the keyboard is open, iOS pans the visual viewport within the layout viewport, which fires scroll on the visual viewport rather than on the window. When there is no visualViewport, resizeHost is the window, and adding the same listener again is a no-op.
  resizeHost.addEventListener('scroll', onScrollLog)

  // Initialize virtual keyboard handlers
  const unsubscribeKeyboardSelection = initKeyboardSelection()
  virtualKeyboardHandler.init()

  // Route iOS native undo/redo gestures through em's undo/redo in the Capacitor app
  nativeHistory.init()

  // Connect the commands to the system menu of the desktop app
  if (isTauri()) {
    systemMenu.init()
  }

  // clean up on app switch in PWA
  // https://github.com/cybersemics/em/issues/1030
  lifecycle.addEventListener('statechange', onStateChange)

  /** Remove window event handlers. */
  const cleanup = () => {
    passiveTimeoutStore.reset()
    resumeKeyboardStore.reset()
    document.removeEventListener('selectionchange', onSelectionChange)
    document.removeEventListener('input', onInput)
    window.removeEventListener('beforeinput', onBeforeInput)
    window.removeEventListener('keydown', keyDown)
    window.removeEventListener('keyup', keyUp)
    window.removeEventListener('popstate', onPopstate)
    window.removeEventListener('mousemove', onMouseMove)
    window.removeEventListener('touchstart', onTouchStart, { capture: true })
    window.removeEventListener('touchmove', onTouchMove)
    window.removeEventListener('touchend', onTouchEnd)
    window.removeEventListener('touchstart', updateMultitouch, { capture: true })
    window.removeEventListener('touchend', updateMultitouch)
    window.removeEventListener('touchcancel', updateMultitouch)
    window.removeEventListener('pointerdown', onPointerDown, { capture: true })
    window.removeEventListener('touchmove', onMultitouchMove)
    document.removeEventListener('gesturestart', onSafariGesture)
    document.removeEventListener('gesturechange', onSafariGesture)
    document.removeEventListener('gestureend', onSafariGesture)
    window.removeEventListener('beforeunload', onBeforeUnload)
    window.removeEventListener('scroll', updateScrollTop)
    window.removeEventListener('scroll', onScrollLog)
    window.removeEventListener('dragenter', dragEnter)
    window.removeEventListener('dragleave', dragLeave)
    window.removeEventListener('drop', drop)
    lifecycle.removeEventListener('statechange', onStateChange)
    resizeHost.removeEventListener('resize', updateSize)
    resizeHost.removeEventListener('resize', onResizeLog)
    resizeHost.removeEventListener('scroll', onScrollLog)
    resumeSettleTimeoutStore.reset()
    resumeFrameWatchStore.reset()
    scrollEndTimeoutStore.reset()
    unsubscribeKeyboardSelection()
    virtualKeyboardHandler.destroy()
    nativeHistory.destroy()
    systemMenu.destroy()
    untrackHistoryState()
    eventHandlers = null
  }

  eventHandlers = { keyDown, keyUp, cleanup }

  // return input handlers as another way to remove them on cleanup
  return eventHandlers
}

/** Error event listener. This does not catch React errors. See the ErrorFallback component that is used in the error boundary of the App component. */
// const onError = (e: { message: string; error?: Error }) => {
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const onError = (e: any) => {
  // Ignore opaque cross-origin "Script error." events. The browser emits these when an error occurs in a
  // script served from a different origin without CORS headers. They carry no actionable information (no
  // stack, filename, or line number), so showing them as an error banner only confuses the user. On iOS
  // Safari, interacting with the browser's native share menu triggers such an error.
  // See https://github.com/cybersemics/em/issues/4402.
  if (!e.error && (e.message === 'Script error.' || e.message === 'Script error')) return

  console.error({ message: e.message, code: e.code, errors: e.errors })
  if (e.error && 'stack' in e.error) {
    console.error(e.error.stack)
  }
  debugLog.logError('window', e.error ?? e.message, { filename: e.filename, lineno: e.lineno, colno: e.colno })
  store.dispatch(error({ value: e.message }))
}

// error handlers must be added immediately to catch auth errors
if (typeof window !== 'undefined') {
  window.addEventListener('error', onError)
  // A rejected promise that no code handled is recorded in the debug log only. It is not shown as an error banner.
  window.addEventListener('unhandledrejection', e => debugLog.logError('unhandledrejection', e.reason))
}

export default initEvents
