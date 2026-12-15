import VirtualKeyboardHandler from '../../../@types/VirtualKeyboardHandler'
import { dismissKeyboardActionCreator as dismissKeyboard } from '../../../actions/dismissKeyboard'
import store from '../../../stores/app'
import virtualKeyboardStore from '../../../stores/virtualKeyboardStore'
import * as selection from '../../selection'
import getSafeAreaBottom from '../getSafeAreaBottom'

let restingInset = 0
let insetChange = 0

/**
 * Publishes the keyboard height for bottom-anchored controls. When the keyboard hides, collapse
 * the selection and exit edit mode.
 *
 * The two steps are deliberately a paint apart. The `geometrychange` event is the only hide signal mobile web gets,
 * and unlike the Capacitor app's `keyboardWillHide` it does not arrive until the keyboard has finished animating
 * away, so both the range and the focus would otherwise be torn down in the same beat — which makes Android rebuild
 * the text context menu and flash a second, read-only one back after everything has already gone (#5259). Collapsing
 * first dismisses the menu on its own, and letting that reach the compositor before the blur keeps the two teardowns
 * apart.
 */
const onGeometryChange = () => {
  const { height } = navigator.virtualKeyboard.boundingRect
  if (height > 0) {
    // Chrome on Android can drop safe-area-bottom while the keyboard is up.
    // Therefore, stash the inset and add it back when Chrome drops it.
    if (!virtualKeyboardStore.getState().open) insetChange = Math.max(0, restingInset - getSafeAreaBottom())
    virtualKeyboardStore.update({ open: true, height: height + insetChange })
    return
  }

  restingInset = getSafeAreaBottom()
  virtualKeyboardStore.update({ open: false, height: 0 })
  selection.collapse()
  requestAnimationFrame(() => setTimeout(() => store.dispatch(dismissKeyboard())))
}

/**
 * A virtual keyboard handler for Android mobile web (Chromium).
 *
 * The app declares `interactive-widget=overlays-content` (index.html), so the virtual keyboard overlays
 * content instead of resizing the viewport — visualViewport never fires a resize event for the keyboard.
 * Additionally, dismissing the keyboard via the Down Arrow virtual button (or the back button) does not blur
 * the editable, so no blur event fires to dismiss the caret. We opt into the Chromium VirtualKeyboard API and
 * listen to geometrychange for both positioning and dismissal.
 *
 * Chromium also does not raise the keyboard when a thought enters edit mode by side effect, since the caret is
 * placed by setting the browser selection rather than by a tap, so the editable must be focused by script.
 *
 * See: https://github.com/cybersemics/em/issues/3958.
 */
const androidWebHandler: VirtualKeyboardHandler = {
  init: () => {
    if (!('virtualKeyboard' in navigator)) return
    // Opt in to the VirtualKeyboard API so the keyboard overlays content and geometrychange events fire.
    navigator.virtualKeyboard.overlaysContent = true
    restingInset = getSafeAreaBottom()
    navigator.virtualKeyboard.addEventListener('geometrychange', onGeometryChange)
  },
  destroy: () => {
    if (!('virtualKeyboard' in navigator)) return
    navigator.virtualKeyboard.removeEventListener('geometrychange', onGeometryChange)
  },
  show: editable => {
    // Chromium raises the keyboard for a script-initiated focus during user activation (the gesture or
    // keypress that activated edit mode), but not for the implicit focus that setting the browser selection
    // performs. VirtualKeyboard.show() is not an option: it only works under virtualkeyboardpolicy="manual",
    // which would suppress the keyboard on every tap.
    editable.focus()
  },
}

export default androidWebHandler
