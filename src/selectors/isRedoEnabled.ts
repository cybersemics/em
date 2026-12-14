import State from '../@types/State'
import redoOptions from './redoOptions'

/** Determines if redo is enabled: there is a redo history, or a branch of it set aside at the current point of the undo history. */
export default function isRedoEnabled(state: State) {
  return redoOptions(state).length > 0
}
