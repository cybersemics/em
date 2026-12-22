import Patch from './Patch'

/** A redo history that was set aside when an edit was made while it could still be redone. Instead of being discarded, the redo patches are kept as a branch of the redo history at the point where the edit forked from them, so that Redo can offer them again when the history returns to that point. See State.redoBranches. */
interface RedoBranch {
  /** The length of the undo history at the fork, i.e. the number of undo patches at the point where the branch can be redone. */
  depth: number
  /** The redo patches of the branch, in the same order as State.redoPatches: the last patch is the next one to redo. */
  patches: Patch[]
  /** Forks deeper in this branch's own history, which become reachable once the branch is chosen. Their depths are greater than the branch's depth. */
  branches: RedoBranch[]
}

export default RedoBranch
