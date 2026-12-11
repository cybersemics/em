import Command from '../@types/Command'
import { toggleAbsoluteContextActionCreator as toggleAbsoluteContext } from '../actions/toggleAbsoluteContext'
import AddIcon from '../components/AddIcon'
import * as selection from '../device/selection'
import isAbsolute from '../util/isAbsolute'

const quickAddCommand = {
  id: 'quickAdd',
  label: 'Quick Add' as const,
  labelInverse: 'Close Quick Add',
  description: 'Open a separate list for jotting down thoughts quickly, without choosing where they go.',
  descriptionInverse: 'Return to your thoughts.',
  keyboard: { key: 'a', meta: true, control: true },
  multicursor: false,
  svg: AddIcon,
  exec: (dispatch, getState) => {
    dispatch(toggleAbsoluteContext())

    // clear the browser selection when the cursor has been removed, as Back does
    if (!getState().cursor) {
      selection.clear()
    }
  },
  isActive: state => isAbsolute(state.rootContext),
} satisfies Command

export default quickAddCommand
