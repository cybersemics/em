import Command from '../@types/Command'
import { redoActionCreator as redo } from '../actions/redo'
import { toggleDropdownActionCreator as toggleDropdown } from '../actions/toggleDropdown'
import RedoIcon from '../components/RedoIcon'
import isRedoEnabled from '../selectors/isRedoEnabled'
import redoOptions from '../selectors/redoOptions'
import getLatestActionLabel from '../util/getLatestActionLabel'

const redoCommand = {
  id: 'redo',
  label: 'Redo' as const,
  multicursor: false,
  description: state => {
    const options = redoOptions(state)
    // At a fork Redo asks which branch to restore, so no single action is named. Otherwise the only option is named, whether it is the redo history or a branch that was set aside.
    const only = options.length === 1 ? options[0] : null
    const lastActionLabel = only
      ? getLatestActionLabel(only.branch === null ? state.redoPatches : state.redoBranches[only.branch].patches)
      : undefined

    if (lastActionLabel) {
      return `Redo ${lastActionLabel}`
    }

    return 'Redo'
  },
  keyboard: { key: 'z', meta: true, shift: true },
  // Redo moves through the undo history rather than making a new undoable change, so Repeat should skip it and repeat the last edit instead.
  repeatable: false,
  systemMenu: 'Edit',
  systemMenuRole: 'redo',
  svg: RedoIcon,
  exec: dispatch => {
    dispatch(redo())
  },
  canExecute: state => isRedoEnabled(state),
  longPress: dispatch => {
    dispatch(toggleDropdown({ dropDownType: 'undoSlider' }))
  },
} satisfies Command

export default redoCommand
