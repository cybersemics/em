import { useSelector } from 'react-redux'
import sheetGlowStore from '../stores/sheetGlowStore'

/**
 * Returns true while the glow of a bottom sheet is on screen, when what an alert covers at the top of the screen should
 * be drawn beneath the glow. This outlasts the sheet's open state, since the glow fades out as the sheet slides away.
 * The sidebar covers the sheets, so there is no glow to be beneath while it is open.
 */
const useBehindSheetGlow = (): boolean => {
  const isGlowing = sheetGlowStore.useSelector(count => count > 0)
  const showSidebar = useSelector(state => state.showSidebar)
  return isGlowing && !showSidebar
}

export default useBehindSheetGlow
