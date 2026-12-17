import moize from 'moize'
import Patch from '../@types/Patch'
import State from '../@types/State'
import Thought from '../@types/Thought'
import ThoughtId from '../@types/ThoughtId'
import Timestamp from '../@types/Timestamp'
import getLatestActionLabel from '../util/getLatestActionLabel'
import isAttribute from '../util/isAttribute'

/** A branch of the redo history that Redo can restore at the current point of the undo history. */
export interface RedoOption {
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

/** A thought as the branch leaves it. Only its value is known for a thought that existed before the branch. */
type ThoughtChange = Pick<Thought, 'value'> & Partial<Pick<Thought, 'parentId'>>

const thoughtPathRegex = /^\/thoughts\/thoughtIndex\/([^/]+)(?:\/(value|parentId))?$/

/** Replays the ops of the redo patches, in the order that Redo applies them, and returns the thoughts that are created or edited, keyed by id, in the order they were first changed, with the parent the branch leaves them under, e.g. a thought created and then indented. Thoughts that the branch removes again are left out, and a thought that it only moves is not counted as changed. */
const changedThoughts = (patches: Patch[]): Map<string, ThoughtChange> =>
  // the last redo patch is the first to be redone
  [...patches]
    .reverse()
    .flatMap(patch => patch.ops)
    .reduce((changes, op) => {
      const match = op.path.match(thoughtPathRegex)
      if (!match) return changes
      const [, id, field] = match
      // mutated in place rather than copied per op, since a branch such as an undone import can hold thousands of ops
      if (op.op === 'remove' && !field) {
        changes.delete(id)
      } else if ((op.op === 'add' || op.op === 'replace') && field === 'value') {
        changes.set(id, { ...changes.get(id), value: op.value as string })
      } else if ((op.op === 'add' || op.op === 'replace') && field === 'parentId') {
        const change = changes.get(id)
        if (change) changes.set(id, { ...change, parentId: op.value as ThoughtId })
      } else if ((op.op === 'add' || op.op === 'replace') && !field) {
        const thought = op.value as Thought
        changes.set(id, { value: thought.value, parentId: thought.parentId })
      }
      return changes
    }, new Map<string, ThoughtChange>())

/** Summarizes what a branch of the redo history changes: its top-most created or edited thought, and how many others it creates or edits. Meta attributes such as =pin, and their descendants, are left out, so a branch that only pins a thought is described by its label. */
const summarize = (patches: Patch[]): Pick<RedoOption, 'value' | 'others' | 'descendants' | 'label'> => {
  const changes = changedThoughts(patches)

  /** Returns true if the thought, or one of its changed ancestors, is a meta attribute. */
  const isMeta = (id: string): boolean => {
    const change = changes.get(id)
    return !!change && (isAttribute(change.value) || (!!change.parentId && isMeta(change.parentId)))
  }

  const visible = [...changes.entries()].filter(([id]) => !isMeta(id))
  // a thought whose parent was not changed by the branch is top-most
  const roots = visible.filter(([, change]) => !change.parentId || !changes.has(change.parentId))
  return {
    value: roots[0]?.[1].value ?? null,
    others: Math.max(visible.length - 1, 0),
    descendants: roots.length === 1,
    // a branch of navigation alone, e.g. a cursor move after undo, has no label of its own
    label: getLatestActionLabel(patches) ?? 'Navigation',
  }
}

/** Returns the branches of the redo history that can be redone at the current point of the undo history, newest first: the redo history in state.redoPatches, and the branches that were set aside at this point. More than one is a fork, where Redo asks which to restore. */
const redoOptions = (state: State): RedoOption[] => {
  const depth = state.undoPatches.length
  const candidates = [
    ...(state.redoPatches.length ? [{ branch: null, patches: state.redoPatches }] : []),
    // branches are appended as they are set aside, so the later ones are newer when two were made at the same time
    ...state.redoBranches
      .map((branch, index) => ({ branch: index, depth: branch.depth, patches: branch.patches }))
      .filter(candidate => candidate.depth === depth)
      .reverse(),
  ]

  // At a fork, a redo history of navigation alone, e.g. a cursor move made after undo and then undone itself, is not a branch worth choosing: leave it out, so that Redo restores the branch that changes something.
  const meaningful = candidates.filter(candidate => !candidate.patches.every(patch => patch.metadata.isNavigation))
  const offered = meaningful.length ? meaningful : candidates

  return offered
    .map(({ branch, patches }) => ({
      branch,
      createdAt: patches[patches.length - 1].metadata.createdAt,
      ...summarize(patches),
    }))
    .sort((a, b) => b.createdAt - a.createdAt)
}

/** Memoize redoOptions by the undo history, so that components re-render only when it changes. */
const redoOptionsMemoized = moize(redoOptions, {
  maxSize: 1,
  transformArgs: ([state]) => [state.undoPatches, state.redoPatches, state.redoBranches],
})

export default redoOptionsMemoized
