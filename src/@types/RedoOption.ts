import Timestamp from './Timestamp'

/** A branch of the redo history that Redo can restore at the current point of the undo history. */
interface RedoOption {
  /** The index of the branch in state.redoBranches, or null for the redo history in state.redoPatches. */
  branch: number | null
  /** When the branch's first change was made. */
  createdAt: Timestamp
  /** The value of the top-most thought that the branch creates or edits, or null if it creates or edits none, e.g. when it only deletes or moves thoughts. */
  value: string | null
  /** The number of other thoughts that the branch creates or edits. */
  others: number
  /** True if every other thought is a descendant of the top-most thought. */
  descendants: boolean
  /** The label of the branch's first action, which describes a branch that creates or edits no thought. */
  label: string
}

export default RedoOption
