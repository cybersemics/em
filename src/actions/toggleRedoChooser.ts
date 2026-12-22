import _ from 'lodash'
import State from '../@types/State'
import Thunk from '../@types/Thunk'
import { registerActionMetadata } from '../util/actionMetadata.registry'
import toggleDropdown from './toggleDropdown'

/** Opens or closes the Redo chooser, which lists the branches of the redo history at a fork. See redoActionCreator. The chooser and the Command Center are never open together, since both are sheets in the same place: opening the chooser closes the Command Center, ending its multiselect as closing it always does, and opening the Command Center closes the chooser (see toggleDropdown). */
const toggleRedoChooser = (state: State, { value }: { value?: boolean }): State => {
  const showRedoChooser = value ?? !state.showRedoChooser
  return {
    ...(showRedoChooser && state.showCommandCenter
      ? toggleDropdown(state, { dropDownType: 'commandCenter', value: false })
      : state),
    showRedoChooser,
  }
}

/** Action-creator for toggleRedoChooser. */
export const toggleRedoChooserActionCreator =
  (payload: Parameters<typeof toggleRedoChooser>[1]): Thunk =>
  dispatch =>
    dispatch({ type: 'toggleRedoChooser', ...payload })

export default _.curryRight(toggleRedoChooser)

// Opening the chooser changes nothing in the thoughtspace, and closing it must not be undone.
registerActionMetadata('toggleRedoChooser', {
  undoable: false,
})
