import { Capacitor } from '@capacitor/core'
import { StatusBar, Style } from '@capacitor/status-bar'
import { isTauri } from '@tauri-apps/api/core'
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow'
import _ from 'lodash'
import React, { FC, PropsWithChildren, useEffect, useLayoutEffect, useRef } from 'react'
import { useSelector } from 'react-redux'
import { WebviewBackground } from 'webview-background'
import { css } from '../../styled-system/css'
import State from '../@types/State'
import { isAndroid, isMac, isSafari, isTouch, isiPhone } from '../browser'
import { handleGestureCancel, handleGestureEnd, handleGestureSegment } from '../commands'
import { LongPressState, Settings } from '../constants'
import * as selection from '../device/selection'
import testFlags from '../e2e/testFlags'
import getUserSetting from '../selectors/getUserSetting'
import isTutorial from '../selectors/isTutorial'
import theme from '../selectors/theme'
import themeColors from '../selectors/themeColors'
import store from '../stores/app'
import touchStore from '../stores/touchStore'
import debugLog from '../util/debugLog'
import isDocumentEditable from '../util/isDocumentEditable'
import BackgroundGlow from './BackgroundGlow'
import CommandCenter from './CommandCenter/CommandCenter'
import Content from './Content'
import DropGutter from './DropGutter'
import ErrorMessage from './ErrorMessage'
import FindBar from './FindBar'
import Footer from './Footer'
import GestureMenuSwitcher from './GestureMenu/GestureMenuSwitcher'
import HamburgerMenu from './HamburgerMenu'
import HelpGenie from './HelpGenie/HelpGenie'
import LatestCommandsDiagram from './LatestCommandsDiagram'
import PinnedCommand from './Learning/PinnedCommand'
import MultiGesture from './MultiGesture'
import NativeTextDragCaret from './NativeTextDragCaret'
import NavBar from './NavBar'
import Alert from './Notifications/Alert'
import RedoChooser from './RedoChooser'
import SelectionStems from './SelectionStems'
import ShowTouches from './ShowTouches'
import Sidebar from './Sidebar/Sidebar'
import Tips from './Tips/Tips'
import Toolbar from './Toolbar'
import Tutorial from './Tutorial'
import UndoSlider from './UndoSlider'
import CommandUniverse from './dialog/CommandUniverse'
import * as modals from './modals'

/** A hook that sets an attribute on the document.body element. */
const useBodyAttribute = (name: string, value: string) => {
  useLayoutEffect(() => {
    document.body.setAttribute(name, value)
  }, [name, value])
}

/** A hook that takes a Redux selector and calls useBodyAttribute to set an attribute on the body element to the value from the Redux state. */
const useBodyAttributeSelector = <T,>(name: string, selector: (state: State) => T) => {
  const value = useSelector(selector)
  useBodyAttribute(name, String(value))
}

/** A gutter that toggles the sidebar. Positioned above the NavBar so that it doesn't block NavBar or Footer clicks. */
// const SidebarGutter = () => {
//   return (
//     <div className={css({ position: 'relative' })}>
//       <div
//         {...fastClick(() => {
//           store.dispatch(toggleSidebar({}))
//         })}
//         className={css({ position: 'absolute', height: 9999, width: 30, bottom: 30, zIndex: 1 })}
//       ></div>
//     </div>
//   )
// }

/** Returns true if a touch hits the toolbar or its dropdown, excluding the clipped empty area beside it. */
const isOnToolbar = (x?: number, y?: number): boolean => {
  if (x == null || y == null || typeof document === 'undefined') return false
  return !!document.elementFromPoint(x, y)?.closest('#toolbar')
}

/** Cancel gesture if the touch is on the toolbar, or if there is an active text selection, drag, modal, or sidebar. */
const shouldCancelGesture = (
  /** The x coordinate of the touch event. If x and y are provided, cancels the gesture if the touch point is too close to the selection. See selection.isNear. */
  x?: number,
  /** The y coordinate of the touch event. If x and y are provided, cancels the gesture if the touch point is too close to the selection. See selection.isNear. */
  y?: number,
): boolean => {
  const state = store.getState()
  const distance = state.fontSize * 2
  return (
    isOnToolbar(x, y) ||
    // Cancel when the touch starts on a range input (e.g. the background glow debug sliders). Otherwise the gesture disables scrolling by calling preventDefault on touchmove, which blocks the slider's native drag.
    !!(x && y && document.elementFromPoint(x, y)?.closest('input[type="range"]')) ||
    (x && y && selection.isNear(x, y, distance)) ||
    // A touch that landed on the caret, or that iOS has started dragging the caret with, belongs to native caret
    // repositioning. Latched by initEvents, so it holds for the rest of the touch rather than only the call that
    // carries coordinates.
    touchStore.getState().pressOnCaret ||
    state.longPress !== LongPressState.Inactive ||
    !!state.showModal ||
    state.showSidebar ||
    // A touch on the Redo chooser belongs to the chooser: it scrolls a long list or drags the sheet, and must neither
    // be traced as a gesture over the thoughts nor have its scrolling prevented as one would.
    !!(x != null && y != null && document.elementFromPoint(x, y)?.closest('[data-redo-chooser]')) ||
    // Over the Command Universe, only a trace over the open pinned command tooltip is a gesture: a dry run of
    // the pinned command. A touch anywhere else there belongs to the Command Universe. Calls without coordinates come
    // from the responder, which only sees touches on the pinned command while the Command Universe covers the rest.
    (!!state.showCommandUniverse &&
      !(
        state.showPinnedCommandTooltip &&
        (x === undefined || y === undefined || !!document.elementFromPoint(x, y)?.closest('[data-above-dialog]'))
      ))
  )
}

/**
 * Wrap an element in the MultiGesture component if the user has a touch screen.
 */
const MultiGestureIfTouch: FC<PropsWithChildren> = ({ children }) => {
  const leftHanded = useSelector(getUserSetting(Settings.leftHanded))
  return isTouch ? (
    <MultiGesture
      leftHanded={leftHanded}
      onGesture={handleGestureSegment}
      onEnd={handleGestureEnd}
      shouldCancelGesture={shouldCancelGesture}
      shouldBlockScroll={() => touchStore.getState().pressOnCaret}
      onCancel={handleGestureCancel}
    >
      {children}
    </MultiGesture>
  ) : (
    <>{children}</>
  )
}

/**
 * The main app component.
 */
const AppComponent: FC = () => {
  const colors = useSelector(themeColors)
  const dark = useSelector(state => theme(state) !== 'Light')
  const enableLatestCommandsDiagram = useSelector(state => state.enableLatestCommandsDiagram)
  const showTutorial = useSelector(state => isTutorial(state) && !state.isLoading)
  const fontSize = useSelector(state => state.fontSize)
  const showModal = useSelector(state => state.showModal)
  const tutorial = useSelector(isTutorial)
  const debugCrashLog = useSelector(getUserSetting(Settings.debugCrashLog))
  const rootRef = useRef<HTMLDivElement>(null)

  // Mirror the Debug Logging setting into the persistent debug log. Kept here (a single always-mounted
  // top-level effect) so the logger stays decoupled from the Redux store. On development and preview
  // hosts (debugLog.autoEnabled) logging defaults to on and follows the device-local opt-out instead of
  // the synced setting, so this device can be aligned with production without affecting other devices.
  useEffect(() => {
    debugLog.setEnabled(debugLog.autoEnabled ? !debugLog.isAutoOptOut() : debugCrashLog)
  }, [debugCrashLog])

  useEffect(() => {
    WebviewBackground.changeBackgroundColor({ color: colors.bg })
    document.documentElement.style.backgroundColor = colors.bg
    // See #top-edge in index.html.
    document.getElementById('top-edge')?.style.setProperty('background-color', colors.bg)
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', colors.bg)
  }, [colors.bg])

  // sync root font size with app font size so rem units follow the user setting
  useLayoutEffect(() => {
    if (typeof document === 'undefined') return

    document.documentElement.style.fontSize = `${fontSize}px`
    document.documentElement.style.setProperty('--app-font-size', `${fontSize}px`)
  }, [fontSize])

  // Set body attributes using custom hooks
  useBodyAttribute('data-device', isTouch ? 'mobile' : 'desktop')
  useBodyAttribute('data-native', Capacitor.isNativePlatform() ? 'true' : 'false')
  useBodyAttribute('data-platform', isAndroid ? 'android' : isMac ? 'mac' : isiPhone ? 'iphone' : 'other')
  useBodyAttribute('data-browser', /Chrome/.test(navigator.userAgent) ? 'chrome' : isSafari() ? 'safari' : 'other')
  useBodyAttributeSelector('data-color-mode', state => (theme(state) !== 'Light' ? 'dark' : 'light'))
  useBodyAttributeSelector('data-drag-in-progress', state => state.longPress === LongPressState.DragInProgress)
  useBodyAttributeSelector('data-drag-hold', state => state.longPress === LongPressState.DragHold)

  // Handle other non-attribute logic
  useLayoutEffect(() => {
    if (testFlags.simulateDrag) {
      document.body.classList.add('debug-simulate-drag')
    }
    if (testFlags.simulateDrop) {
      document.body.classList.add('debug-simulate-drop')
    }

    if (Capacitor.isNativePlatform()) {
      StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light })
      if (Capacitor.getPlatform() === 'android') {
        // Make the WebView extend behind the status bar (edge-to-edge), matching iOS behavior.
        // safeAreaTop (env(safe-area-inset-top)) will equal the status bar height, and the
        // AppComponent wrapper's paddingTop: safeAreaTop keeps normal content below the status bar.
        StatusBar.setOverlaysWebView({ overlay: true })
      }
    }
  }, [colors, dark])

  // On macOS the desktop app's title bar is transparent (titleBarStyle in desktop/tauri.conf.json), so the band above the
  // toolbar shows the window's background color, which the webview also shows where the page is pulled past its edges.
  // Otherwise the band is the system's grey, or translucent over the page (#6332). Both take the app's background color,
  // and the window takes the app's theme, which colors its title and controls. tauri.conf.json starts them in the dark
  // theme, as index.html does the page.
  useEffect(() => {
    if (!isTauri()) return
    const appWindow = getCurrentWebviewWindow()
    appWindow.setTheme(dark ? 'dark' : 'light').catch(error => console.error('Failed to set the window theme', error))
    appWindow
      .setBackgroundColor(colors.bg)
      .catch(error => console.error('Failed to set the window background color', error))
  }, [colors.bg, dark])

  if (showModal && !modals[showModal]) {
    throw new Error(`Missing component for Modal type: ${showModal}`)
  }

  const Modal = showModal ? modals[showModal] : null

  return (
    <div
      className={css({
        /* safeAreaTop applies for rounded screens */
        paddingTop: 'safeAreaTop',
      })}
      ref={rootRef}
    >
      {/* Rendered first so that later positioned siblings (Content, Toolbar, Footer) paint above it. */}
      <BackgroundGlow />
      <Alert />
      <Tips />
      {!isTouch && <FindBar />}
      <ErrorMessage />
      {enableLatestCommandsDiagram && <LatestCommandsDiagram position='bottom' />}
      <CommandUniverse />

      {isDocumentEditable() && !tutorial && !showModal && (
        <>
          <Sidebar />
          <HamburgerMenu />
        </>
      )}
      {!showModal && !tutorial && (
        <>
          <Toolbar />
          <UndoSlider />
        </>
      )}
      <DropGutter />
      {isAndroid && <SelectionStems />}
      <NativeTextDragCaret />

      <MultiGestureIfTouch>
        {showModal ? (
          <div style={{ fontSize }}>{Modal && <Modal />}</div>
        ) : (
          <>
            {showTutorial ? <Tutorial /> : null}
            {
              // overflow: hidden is needed to prevent the content from briefly scrolling horizontally during a gesture.
              <div className={css({ position: 'relative', overflow: 'hidden' })} style={{ fontSize }}>
                <Content />
              </div>
            }
            {/* Inside MultiGesture so that a trace over the pinned command's tooltip is recognized and drawn even where the tooltip sits over the Mobile Command Universe, which is outside it. Its own fixed z-index orders it against the NavBar. */}
            {isDocumentEditable() && <PinnedCommand />}
          </>
        )}
      </MultiGestureIfTouch>

      {!showModal && isDocumentEditable() && (
        <>
          {/* NavBar must be outside MultiGestureIfTouch in order to have a higher stacking order than the Sidebar. Otherwise the user can accidentally activate the Sidebar edge swipe when trying to tap the Home icon. */}
          <NavBar position='bottom' />

          <CommandCenter />
          <RedoChooser />
          <div style={{ fontSize }}>
            <Footer />
          </div>
        </>
      )}

      {/* Outside the modal condition so the genie keeps flying over dialogs and modals once it is out. */}
      <HelpGenie />
      {/* Outside the modal condition so touches are drawn over dialogs and modals too. */}
      <ShowTouches />
      <GestureMenuSwitcher />
    </div>
  )
}

const AppComponentMemo = React.memo(AppComponent)
AppComponentMemo.displayName = 'AppComponent'

export default AppComponentMemo
