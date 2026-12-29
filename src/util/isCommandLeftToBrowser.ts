import Command from '../@types/Command'
import State from '../@types/State'
import * as selection from '../device/selection'
import hasMulticursor from '../selectors/hasMulticursor'
import isSpaceToIndent from '../selectors/isSpaceToIndent'

/** Returns true if the key press that triggered a command is left to the browser rather than executing the command, such as Space or Backspace within the text, or an arrow key that moves the caret within the thought. */
const isCommandLeftToBrowser = (state: State, command: Command) =>
  !hasMulticursor(state) &&
  selection.isThought() &&
  !command.preventDefault &&
  (command.id === 'indent' ? !isSpaceToIndent(state) : !!command.canExecute && !command.canExecute(state))

export default isCommandLeftToBrowser
