import _ from 'lodash'
import Path from '../@types/Path'
import State from '../@types/State'
import Thought from '../@types/Thought'
import Thunk from '../@types/Thunk'
import moveThought from '../actions/moveThought'
import setCursor from '../actions/setCursor'
import findDescendant from '../selectors/findDescendant'
import { findAnyChild, getChildren, getChildrenRanked, isVisible } from '../selectors/getChildren'
import getRankBefore from '../selectors/getRankBefore'
import getSortPreference from '../selectors/getSortPreference'
import getSortedRank from '../selectors/getSortedRank'
import getThoughtById from '../selectors/getThoughtById'
import isContextViewActive from '../selectors/isContextViewActive'
import rootedParentOf from '../selectors/rootedParentOf'
import simplifyPath from '../selectors/simplifyPath'
import thoughtCursor from '../selectors/thoughtCursor'
import { registerActionMetadata } from '../util/actionMetadata.registry'
import appendToPath from '../util/appendToPath'
import head from '../util/head'
import isAttribute from '../util/isAttribute'
import isRoot from '../util/isRoot'
import parentOf from '../util/parentOf'
import reducerFlow from '../util/reducerFlow'
import alert from './alert'
import deleteThought from './deleteThought'
import sort from './sort'

interface Options {
  at?: Path | null
}

/** Deletes a thought and moves all its children to its parent. */
const uncategorize = (state: State, { at }: Options): State => {
  const cursor = thoughtCursor(state)

  const path = at || cursor

  if (!path) return state

  const simplePath = simplifyPath(state, path)
  const children = getChildrenRanked(state, head(simplePath))
  const thought = getThoughtById(state, head(simplePath))

  if (!thought) return state

  // Uncategorizing a context in the context view is equivalent to uncategorizing the parent of the cursor SimplePath.
  // It is resolved before the children are checked, since they are the children of the instance of the thought within the context rather than of the context itself.
  // The context is uncategorized as the cursor rather than with `at`, so that its =favorite is removed like any other uncategorized favorite.
  // The cursor needs to be updated to stay in the context view.
  if (isContextViewActive(state, parentOf(path))) {
    const contextPath = rootedParentOf(state, simplePath)

    // The home context cannot be set as the cursor, so the recursive uncategorize would act on the context view again.
    if (isRoot(contextPath)) return alert(state, { value: 'The "home context" may not be uncategorized.' })

    return reducerFlow([
      setCursor({ path: contextPath }),
      state => uncategorize(state, {}),
      setCursor({
        // The thought is moved into the context's parent, which becomes its new context in the context view.
        // A top-level context is moved into the home context, so the cursor is set on the home context.
        path: appendToPath(parentOf(path), head(rootedParentOf(state, parentOf(simplePath)))),
        isKeyboardOpen: state.isKeyboardOpen,
        offset: 0,
      }),
    ])(state)
  }

  // A thought whose only children are meta attributes cannot be uncategorized by the user.
  // importText and swapNote pass `at` to collapse their own intermediate thoughts, whose meta attributes must still be moved up.
  if (!at && children.every(child => isAttribute(child.value))) {
    return alert(state, { value: 'Unable to uncategorize thought with no children' })
  }

  if (children.length === 0) return state

  // The user's favorite is removed with the uncategorized thought rather than moved up, since that would make the parent a favorite.
  const favoriteId = !at ? findDescendant(state, head(simplePath), '=favorite') : null
  const movedChildren = children.filter(child => child.id !== favoriteId)

  /** Returns first moved child path as new cursor after uncategorize. */
  const getNewCursor = (state: State): Path | null => {
    const firstVisibleChildOfPrevCursor = (
      state.showHiddenThoughts ? movedChildren : movedChildren.filter(isVisible(state))
    )[0]

    if (!firstVisibleChildOfPrevCursor) return path.length > 1 ? parentOf(path) : null

    const parentId = head(rootedParentOf(state, simplePath))
    const childrenOfMovedContext = getChildren(state, parentId)

    const newChild =
      childrenOfMovedContext.find(child => child.id === firstVisibleChildOfPrevCursor.id) || childrenOfMovedContext[0]

    return newChild ? appendToPath(parentOf(path), newChild.id) : null
  }

  // Find the sort preference, if any
  const parentId = head(rootedParentOf(state, simplePath))
  const contextHasSortPreference = getSortPreference(state, head(simplePath)).type !== 'None'
  const parentHasSortPreference = getSortPreference(state, parentId).type !== 'None'
  const sortId = findDescendant(state, head(simplePath), ['=sort'])

  // Find attributes to delete
  const pinAttributeId = findDescendant(state, head(simplePath), '=pin')
  const childrenAttributeId = findDescendant(state, head(simplePath), '=children')
  const childrenPinAttributeId = childrenAttributeId ? findDescendant(state, childrenAttributeId, '=pin') : null
  const shouldDeleteChildrenAttribute =
    childrenAttributeId && !findAnyChild(state, childrenAttributeId, thought => thought.value !== '=pin')
  const descendantsAttributeId = findDescendant(state, head(simplePath), '=descendants')
  const descendantsPinAttributeId = descendantsAttributeId
    ? findDescendant(state, descendantsAttributeId, '=pin')
    : null
  const shouldDeleteDescendantsAttribute =
    descendantsAttributeId && !findAnyChild(state, descendantsAttributeId, thought => thought.value !== '=pin')

  /** Calculates the new rank for a child when moved to the parent. */
  const getNewRank = (state: State, child: Thought) => {
    // If we're inserting into a sorted context, short-circuit and use the sorted rank
    if (contextHasSortPreference || parentHasSortPreference) return getSortedRank(state, parentId, child.value)

    // If we're moving a meta attribute, insert it before the first non-meta child
    if (isAttribute(child.value)) {
      const firstNonMetaChild = findAnyChild(state, parentId, thought => !isAttribute(thought.value))
      const insertMetaBeforePath = firstNonMetaChild
        ? appendToPath(parentOf(simplePath), firstNonMetaChild.id)
        : simplePath

      return getRankBefore(state, insertMetaBeforePath)
    }

    // Otherwise, insert it before the uncategorized context
    return getRankBefore(state, simplePath)
  }

  return reducerFlow([
    // Sort parent context if sort preference exists and parent does not have a sort preference
    // Sort preference must be moved up before sort to prevent conversion to manual sort.
    contextHasSortPreference && !parentHasSortPreference
      ? reducerFlow([
          moveThought({
            oldPath: appendToPath(simplePath, sortId!),
            newPath: appendToPath(parentOf(simplePath), sortId!),
            newRank: getRankBefore(state, simplePath),
          }),
          sort(parentId),
        ])
      : null,

    // outdent each child
    ...movedChildren.map(child => (state: State) => {
      // Skip =sort since it has already been moved to the parent.
      if (contextHasSortPreference && child.value === '=sort') return state

      return moveThought(state, {
        oldPath: appendToPath(simplePath, child.id),
        newPath: appendToPath(parentOf(simplePath), child.id),
        newRank: getNewRank(state, child),
        // If a child has the same value as the category being deleted, do not merge it into the category.
        skipMerge: child.value === thought.value,
      })
    }),

    // delete =pin
    pinAttributeId &&
      deleteThought({
        pathParent: parentOf(simplePath),
        thoughtId: pinAttributeId,
      }),
    // delete =children/=pin
    childrenPinAttributeId &&
      deleteThought({
        pathParent: parentOf(simplePath),
        thoughtId: childrenPinAttributeId,
      }),
    // delete =children if it has no remaining children after uncategorizing
    childrenAttributeId && shouldDeleteChildrenAttribute
      ? deleteThought({
          pathParent: parentOf(simplePath),
          thoughtId: childrenAttributeId,
        })
      : null,
    // delete =descendants/=pin
    descendantsPinAttributeId &&
      deleteThought({
        pathParent: parentOf(simplePath),
        thoughtId: descendantsPinAttributeId,
      }),
    // delete =descendants if it has no remaining children after uncategorizing
    descendantsAttributeId && shouldDeleteDescendantsAttribute
      ? deleteThought({
          pathParent: parentOf(simplePath),
          thoughtId: descendantsAttributeId,
        })
      : null,

    // delete the original cursor
    deleteThought({
      pathParent: parentOf(simplePath),
      thoughtId: head(simplePath),
    }),
    // set the new cursor
    state =>
      setCursor(state, {
        path: getNewCursor(state),
        isKeyboardOpen: state.isKeyboardOpen,
        offset: 0,
      }),
  ])(state)
}

/** Action-creator for uncategorize. */
export const uncategorizeActionCreator =
  (payload: Parameters<typeof uncategorize>[1]): Thunk =>
  dispatch =>
    dispatch({ type: 'uncategorize', ...payload })

export default _.curryRight(uncategorize)

// Register this action's metadata
registerActionMetadata('uncategorize', {
  undoable: true,
})
