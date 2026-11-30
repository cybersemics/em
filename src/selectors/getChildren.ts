import _ from 'lodash'
import ComparatorFunction from '../@types/ComparatorFunction'
import Path from '../@types/Path'
import SimplePath from '../@types/SimplePath'
import State from '../@types/State'
import Thought from '../@types/Thought'
import ThoughtContext from '../@types/ThoughtContext'
import ThoughtId from '../@types/ThoughtId'
import getSortPreference from '../selectors/getSortPreference'
import appendToPath from '../util/appendToPath'
import compareByRank from '../util/compareByRank'
import {
  compareThought,
  compareThoughtByCreated,
  compareThoughtByCreatedDescending,
  compareThoughtByNoteAndRank,
  compareThoughtByNoteDescendingAndRank,
  compareThoughtByUpdated,
  compareThoughtByUpdatedDescending,
  compareThoughtDescending,
  makeOrderedComparator,
} from '../util/compareThought'
import head from '../util/head'
import isAbsolute from '../util/isAbsolute'
import isAttribute from '../util/isAttribute'
import isDescendantPath from '../util/isDescendantPath'
import isEmptyOrEmojiOnly from '../util/isEmptyOrEmojiOnly'
import sort from '../util/sort'
import unroot from '../util/unroot'
import childIdsToThoughts from './childIdsToThoughts'
import getThoughtById from './getThoughtById'
import noteOwner from './noteOwner'

// use global instance of empty array so object reference doesn't change
const NO_CHILDREN: Thought[] = []
const NO_THOUGHT_IDS: ThoughtId[] = []

/** A selector that retrieves thoughts from a context and performs other functions like sorting or filtering. */
type GetThoughtsSelector = (state: State, id: ThoughtId) => Thought[]

/** Returns true if the child is not hidden due to being a function or having the =hidden attribute. */
export const isVisible = _.curry((state: State, child: Thought): boolean => {
  // temporarily disable =hidden for performance
  return !isAttribute(child.value) // && !findDescendant(state, child.id, '=hidden')
})

/** Returns the thoughts for the given thought id. If the children have not changed, returns the same object reference. If given null, returns an empty array. */
export const getAllChildren = (state: State, thoughtId: ThoughtId | null): ThoughtId[] => {
  if (!thoughtId) return NO_THOUGHT_IDS
  const childrenMap = getThoughtById(state, thoughtId)?.childrenMap
  const children = childrenMap ? Object.values(childrenMap) : []
  return children?.length > 0 ? children : NO_THOUGHT_IDS
}

/** Returns the subthoughts (as Thoughts) of the given ThoughtId unordered. May return a partial or empty list if any thoughts are missing. */
export const getAllChildrenAsThoughts = (state: State, id: ThoughtId | null): Thought[] => {
  const children = childIdsToThoughts(state, getAllChildren(state, id))
  return children.length === 0 ? NO_CHILDREN : children
}

/** Makes a function that only returns visible thoughts. */
const getVisibleThoughtsById = _.curry(
  (getThoughtsFunction: GetThoughtsSelector, state: State, id: ThoughtId): Thought[] => {
    const children = getThoughtsFunction(state, id)
    return state.showHiddenThoughts ? children : children.filter(isVisible(state))
  },
)

/** Gets all visible children of an id, unordered. */
export const getChildren = getVisibleThoughtsById(getAllChildrenAsThoughts)

/** Gets a list of all children of a context sorted by the given comparator function. */
const getChildrenSortedBy = (state: State, id: ThoughtId, compare: ComparatorFunction<Thought>): Thought[] =>
  sort(getAllChildrenAsThoughts(state, id), compare)

/** Returns the direction-aware comparator used to order the children of a context according to its sort preference, or null if the context is sorted manually (i.e. by rank). This is the single source of truth for the sort order, shared by getAllChildrenSorted and the Sort Picker's rank-consistency check. Thoughts that sort equally, such as duplicates, fall back to their rank, as do empty and emoji-only thoughts, which are sorted to their point of creation. Set sortEmpty to apply the sort condition to empty thoughts as well, which floats them to the top; this is used by the sort action when it re-ranks a context, since the resulting ranks then match the sort condition for every child. */
export const getSortComparator = (
  state: State,
  id: ThoughtId,
  { sortEmpty }: { sortEmpty?: boolean } = {},
): ComparatorFunction<Thought> | null => {
  const sortPreference = getSortPreference(state, id)
  const isDescending = sortPreference.direction === 'Desc'
  const sortConditionComparator = ((): ComparatorFunction<Thought> | null => {
    switch (sortPreference.type) {
      case 'Alphabetical':
        return isDescending ? compareThoughtDescending : compareThought
      case 'Created':
        return isDescending ? compareThoughtByCreatedDescending : compareThoughtByCreated
      case 'Updated':
        return isDescending ? compareThoughtByUpdatedDescending : compareThoughtByUpdated
      case 'Note':
        return isDescending ? compareThoughtByNoteDescendingAndRank(state) : compareThoughtByNoteAndRank(state)
      default:
        return null
    }
  })()

  if (!sortConditionComparator) return null

  // Thoughts whose sort keys are equal, such as duplicate values, are ordered by rank so that the sort order matches
  // the rendered order, which is always by rank (#5156). Otherwise their order would come from childrenMap insertion
  // order, and sibling navigation would move the cursor between duplicates in a different order than they appear.
  const comparator = makeOrderedComparator([sortConditionComparator, compareByRank])

  if (sortEmpty) return comparator

  // Empty and emoji-only thoughts have no meaningful sort key, so newThought and editThought leave them at their point
  // of creation, i.e. at their rank. Compare them by rank so that the sort order matches the rendered order (#4950).
  // Otherwise an empty thought created at the end of an alphabetically sorted context is sorted to the beginning, and
  // sibling-relative commands such as space-to-indent look at the wrong neighbor.
  return (a, b) => (isEmptyOrEmojiOnly(a.value) || isEmptyOrEmojiOnly(b.value) ? compareByRank(a, b) : comparator(a, b))
}

/** Finds any child that matches the predicate. If there is more than one child that matches the predicate, which one is returned is non-deterministic. */
export const findAnyChild = (
  state: State,
  id: ThoughtId,
  predicate: (child: Thought) => boolean,
): Thought | undefined => {
  const childId = getAllChildren(state, id).find(childId => {
    const child = getThoughtById(state, childId)
    return child && predicate(child)
  })
  return childId ? getThoughtById(state, childId) : undefined
}
/** Returns true if the context has any visible children. */
export const hasChildren = (state: State, id: ThoughtId): boolean =>
  !!findAnyChild(state, id, child => state.showHiddenThoughts || isVisible(state, child))

/** Gets all children of a thought sorted by rank. Returns a new object reference even if the children have not changed. */
export const getChildrenRanked = (state: State, thoughtId: ThoughtId | null): Thought[] => {
  const allChildren = childIdsToThoughts(state, getAllChildren(state, thoughtId))
  return sort(allChildren, compareByRank)
}

/** Returns any child of a thought. Only use on a thought with a single child. Also see: firstVisibleChild. */
export const anyChild = (state: State, id: ThoughtId | undefined | null): Thought | undefined => {
  if (!id) return undefined
  const children = getAllChildren(state, id)
  return children.length > 0 ? getThoughtById(state, children[0]) : undefined
}

/** Returns all child that match the predicate (unordered). */
export const filterAllChildren = (state: State, id: ThoughtId, predicate: (child: Thought) => boolean): Thought[] => {
  const childIds = getAllChildren(state, id).filter(childId => {
    const child = getThoughtById(state, childId)
    return child && predicate(child)
  })
  return childIdsToThoughts(state, childIds)
}
/** Checks if a child lies within the cursor path. */
const isChildInCursor = (state: State, path: Path, child: Thought): boolean => {
  const childPath = unroot([...path, child.id])
  // A cursor in a note does not reveal the =note it is in. The note is rendered after the thought it belongs to.
  const cursor = noteOwner(state, state.cursor) ?? state.cursor
  return !!cursor && cursor[childPath.length - 1] === child.id
}

/** Check if the cursor is a meta attribute && the given Path is the descendant of the cursor.  */
const isDescendantOfMetaCursor = (state: State, path: Path): boolean => {
  const cursor = noteOwner(state, state.cursor) ?? state.cursor
  if (!cursor) return false
  const thought = getThoughtById(state, head(cursor))
  if (!thought) return false

  const { value: cursorValue } = thought

  return isAttribute(cursorValue) && isDescendantPath(path, cursor)
}

/** Checks if the child is visible or if the child lies within the cursor or is descendant of the meta cursor. */
const isChildVisibleWithCursorCheck = _.curry(
  (state: State, path: SimplePath, thought: Thought): boolean =>
    state.showHiddenThoughts ||
    isVisible(state, thought) ||
    isChildInCursor(state, path, thought) ||
    isDescendantOfMetaCursor(state, appendToPath(path, thought.id)),
  3,
)

/** Checks if the child is created after latest absolute context toggle. */
const isCreatedAfterAbsoluteToggle = _.curry((state: State, child: ThoughtId | ThoughtContext): boolean => {
  const thought = getThoughtById(state, child)
  return (
    !!thought && !!thought.lastUpdated && !!state.absoluteContextTime && thought.lastUpdated > state.absoluteContextTime
  )
})

/**
 * Children filter predicate used for rendering.
 *
 * 1. Checks if the child is visible.
 * 2. Checks if child is within cursor.
 * 3. Checks if child is created after latest absolute context toggle if starting context is absolute.
 */
export const childrenFilterPredicate = _.curry((state: State, parentPath: SimplePath, child: Thought): boolean => {
  return (
    isChildVisibleWithCursorCheck(state, parentPath, child) &&
    (!isAbsolute(state.rootContext) || isCreatedAfterAbsoluteToggle(state, child.id))
  )
}, 3)
/** Gets all children of a Context sorted by rank or sort preference. */
export const getAllChildrenSorted = (state: State, id: ThoughtId, options: { sortEmpty?: boolean } = {}): Thought[] => {
  const comparator = getSortComparator(state, id, options)
  return comparator ? getChildrenSortedBy(state, id, comparator) : getChildrenRanked(state, id)
}

/** Gets all visible children of a thought sorted by rank or sort preference.
 * Note: It doesn't check if thought lies within the cursor path or is descendant of meta cursor.
 */
export const getChildrenSorted = (state: State, id: ThoughtId | null): Thought[] => {
  return id ? getVisibleThoughtsById(getAllChildrenSorted, state, id) : NO_CHILDREN
}
/** Returns the first visible child of a sorted context. */
export const firstVisibleChild = (state: State, id: ThoughtId): Thought | undefined => getChildrenSorted(state, id)[0]

/** Returns the first visible child (with cursor check) of a context. */
export const firstVisibleChildWithCursorCheck = (state: State, path: SimplePath) => {
  const children = getAllChildrenSorted(state, head(path))
  return (state.showHiddenThoughts ? children : children.filter(isChildVisibleWithCursorCheck(state, path)))[0]
}
export default getChildren
