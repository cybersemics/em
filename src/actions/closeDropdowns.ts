import State from '../@types/State'
import Thunk from '../@types/Thunk'
import { registerActionMetadata } from '../util/actionMetadata.registry'
import clearMulticursors from './clearMulticursors'

/** Closes the active dropdown and the independent Command Center, ending any multiselection. With keepCommandCenter, closes only the active dropdown, leaving the Command Center open and the multiselect intact, since closing the Command Center is what ends the multiselect. With keepUndoSlider, leaves the Undo Slider open. */
const closeDropdowns = (
  state: State,
  {
    keepCommandCenter,
    keepUndoSlider,
  }: {
    /** Leave the Command Center open and keep the multicursors. */
    keepCommandCenter?: boolean
    /** Leave the Undo Slider open, e.g. when Undo or Redo is tapped, which move through the history the slider shows. */
    keepUndoSlider?: boolean
  } = {},
): State => {
  const closed = {
    ...state,
    activeDropdown: keepUndoSlider && state.activeDropdown?.picker === 'undoSlider' ? state.activeDropdown : null,
    showCommandCenter: keepCommandCenter ? state.showCommandCenter : false,
  }
  return keepCommandCenter ? closed : clearMulticursors(closed)
}

/** Action-creator for closeDropdowns. Only dispatches if a dropdown that would be closed is open. */
export const closeDropdownsActionCreator =
  (payload: Parameters<typeof closeDropdowns>[1] = {}): Thunk =>
  (dispatch, getState) => {
    const state = getState()
    const closesActiveDropdown =
      !!state.activeDropdown && !(payload.keepUndoSlider && state.activeDropdown.picker === 'undoSlider')
    const closesCommandCenter = !payload.keepCommandCenter && state.showCommandCenter
    if (closesActiveDropdown || closesCommandCenter) dispatch({ type: 'closeDropdowns', ...payload })
  }

export default closeDropdowns

registerActionMetadata('closeDropdowns', {
  undoable: false,
})
