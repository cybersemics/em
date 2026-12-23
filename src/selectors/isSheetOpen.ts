import State from '../@types/State'
import { isTouch } from '../browser'
import isTutorial from './isTutorial'

/**
 * Returns true if a bottom sheet, the Command Center or the Redo chooser, is the topmost surface. The glow of a sheet
 * covers the whole screen. The sidebar and modals cover the sheets, so there is no sheet to adapt to while one is open.
 */
const isSheetOpen = (state: State): boolean =>
  !state.showSidebar &&
  !state.showModal &&
  (state.showRedoChooser || (isTouch && state.showCommandCenter && !isTutorial(state)))

export default isSheetOpen
