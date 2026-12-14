import _ from 'lodash'
import State from '../@types/State'
import Thunk from '../@types/Thunk'
import { registerActionMetadata } from '../util/actionMetadata.registry'

/** Opens or closes the Redo chooser, which lists the branches of the redo history at a fork. See redoActionCreator. */
const toggleRedoChooser = (state: State, { value }: { value?: boolean }) => ({
  ...state,
  showRedoChooser: value ?? !state.showRedoChooser,
})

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
