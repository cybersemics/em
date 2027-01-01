import { pick } from 'lodash'
import React from 'react'
import LazyEnv from '../@types/LazyEnv'
import Path from '../@types/Path'
import SimplePath from '../@types/SimplePath'
import State from '../@types/State'
import Thought from '../@types/Thought'
import ThoughtId from '../@types/ThoughtId'
import TreeThought from '../@types/TreeThought'
import calculateAutofocus from '../selectors/calculateAutofocus'
import findDescendant from '../selectors/findDescendant'
import getChildren, {
  childrenFilterPredicate,
  firstVisibleChild,
  getChildrenRanked,
  hasChildren,
} from '../selectors/getChildren'
import getContextsSortedAndRanked from '../selectors/getContextsSortedAndRanked'
import getRootPath from '../selectors/getRootPath'
import getStyle from '../selectors/getStyle'
import getThoughtById from '../selectors/getThoughtById'
import isContextViewActive from '../selectors/isContextViewActive'
import noteOwner from '../selectors/noteOwner'
import rootedParentOf from '../selectors/rootedParentOf'
import simplifyPath from '../selectors/simplifyPath'
import thoughtToPath from '../selectors/thoughtToPath'
import { appendToPathMemo } from '../util/appendToPath'
import equalPath from '../util/equalPath'
import hashPath from '../util/hashPath'
import head from '../util/head'
import isAttribute from '../util/isAttribute'
import isRoot from '../util/isRoot'
import parentOf from '../util/parentOf'
import parseLet from '../util/parseLet'
import safeRefMerge from '../util/safeRefMerge'
import attributeEquals from './attributeEquals'

// style properties that accumulate down the hierarchy.
// We need to accmulate positioning like marginLeft so that all descendants' positions are indented with the thought.
const ACCUM_STYLE_PROPERTIES = ['marginLeft', 'paddingLeft']

/** Generates a VirtualThought key that is unique across context views. */
// include the head of each context view in the path in the key, otherwise there will be duplicate keys when the same thought is visible in normal view and context view
const crossContextualKey = (contextChain: Path[] | undefined, id: ThoughtId) =>
  `${(contextChain || []).map(head).join('')}|${id}`

/** Returns the fields of a row that identify the thought it renders. A note's row is identified by the note's text in the same way that a thought's row is identified by the thought. */
const rowIdentity = (
  state: State,
  {
    belowCursor,
    key,
    path,
    prevChild,
    simplePath,
    thought,
  }: {
    belowCursor: boolean | undefined
    key: string
    path: Path
    prevChild: Thought
    simplePath: SimplePath
    thought: Thought
  },
): Pick<TreeThought, 'isCursor' | 'isEmpty' | 'key' | 'path' | 'prevChild' | 'rank' | 'simplePath' | 'thoughtId'> => ({
  // As soon as the cursor is found, belowCursor is set to true and propagated to every subsequent thought.
  // See: TreeThought.belowCursor
  isCursor: !belowCursor && equalPath(path, state.cursor),
  isEmpty: thought.value === '',
  key,
  path,
  prevChild,
  rank: thought.rank,
  simplePath,
  thoughtId: thought.id,
})

/** Recursiveley calculates the tree of visible thoughts, in order, represented as a flat list of thoughts with tree layout information. */
const linearizeTree = (
  state: State,
  {
    // Base path to start the traversal. Defaults to the root of the current root context (HOME_PATH, or ABSOLUTE_PATH in the absolute context).
    basePath,
    /** Used to set belowCursor in recursive calls. Once true, all remaining thoughts will have belowCursor: true. See: TreeThought.belowCursor. */
    belowCursor,
    // The id of a specific context within the context view.
    // This allows the contexts to render the children of their Lexeme instance rather than their own children.
    // i.e. a/~m/b should render b/m's children rather than rendering b's children. Notice that the Path a/~m/b contains a different m than b/m, so we need to pass the id of b/m to the next level to render the correct children.
    // If we rendered the children as usual, the Lexeme would be repeated in each context, i.e. a/~m/a/m/x and a/~m/b/m/y. There is no need to render m a second time since we know the context view is activated on m.
    contextId,
    // accumulate the context chain in order to provide a unique key for rendering the same thought in normal view and context view
    contextChain,
    depth,
    env,
    indexDescendant,
    // ancestor styles that accmulate such as marginLeft are applied, merged, and passed to descendants
    styleAccum,
    // =grandparent styles must be passed separately since they skip a level
    styleFromGrandparent,
  }: {
    basePath?: Path
    belowCursor?: boolean
    contextId?: ThoughtId
    contextChain?: SimplePath[]
    depth: number
    env?: LazyEnv
    indexDescendant: number
    styleAccum?: React.CSSProperties | null
    styleFromGrandparent?: React.CSSProperties | null
  } = {
    depth: 0,
    indexDescendant: 0,
  },
  getAutofocus = calculateAutofocus(state),
): TreeThought[] => {
  const path = basePath || getRootPath(state)
  const hashedPath = hashPath(path)
  if (!isRoot(path) && !state.expanded[hashedPath] && !equalPath(state.expandHoverDownPath, path)) return []

  const thoughtId = head(path)
  const thought = getThoughtById(state, thoughtId)
  const simplePath = simplifyPath(state, path)
  const contextViewActive = isContextViewActive(state, path)
  const contextChainNew = contextViewActive ? [...(contextChain || []), simplePath] : contextChain
  const children = contextViewActive
    ? thought
      ? getContextsSortedAndRanked(state, thought.value)
      : []
    : // context children should render the children of a specific Lexeme instance to avoid repeating the Lexeme.
      // See: contextId (above)
      getChildrenRanked(state, contextId || thoughtId)
  const filteredChildren = children.filter(childrenFilterPredicate(state, simplePath))

  // short circuit if the context view only has one context and the NoOtherContexts component will be displayed
  if (contextViewActive && filteredChildren.length === 1) return []

  const childrenAttributeId = findDescendant(state, thoughtId, '=children')
  const grandchildrenAttributeId = findDescendant(state, thoughtId, '=grandchildren')
  const styleChildren = getStyle(state, childrenAttributeId)
  const style = safeRefMerge(styleAccum, styleChildren, styleFromGrandparent)

  // =let definitions on this thought are added to the env inherited from ancestors and passed to all descendants.
  // If there are no =let definitions, the inherited env is passed through unchanged to preserve its object reference, otherwise a new reference on every render would defeat the memoization of TreeNode and its descendants.
  const envParsed = parseLet(state, path)
  const envNew = Object.keys(envParsed).length > 0 ? { ...env, ...envParsed } : env

  // 0-based ordinal of each visible non-attribute child, used to number =bullet/Ordered lists without re-sorting siblings in each Bullet.
  // Attributes (e.g. =children when showHiddenThoughts is enabled) occupy a slot in filteredChildren but are skipped in the numbering (-1).
  let ordinal = 0
  const childIndexNonAttribute = filteredChildren.map(child => (isAttribute(child.value) ? -1 : ordinal++))

  const thoughts = filteredChildren.reduce<TreeThought[]>((accum, filteredChild, i) => {
    // If the context view is active, render the context's parent instead of the context itself.
    // This allows the path to be accumulated correctly across the context view.
    // e.g. a/m~/b should render the children of b/m, not a/m
    const child = contextViewActive ? getThoughtById(state, filteredChild.parentId) : filteredChild
    // Context thought may still be pending
    if (!child) return accum
    const childPath = appendToPathMemo(path, child.id)
    const lastVirtualIndex = accum.length > 0 ? accum[accum.length - 1].indexDescendant : 0
    const virtualIndexNew = indexDescendant + lastVirtualIndex + (depth === 0 && i === 0 ? 0 : 1)

    const identity = rowIdentity(state, {
      belowCursor,
      // In the context view, use filteredChild.id (the context) rather than child.id (the context parent), otherwise duplicate thoughts in the same context will have the same key.
      // For example, a/~m/cat and a/~m/cats need to use the ids of cat/cats rather than m.
      // filteredChild === child in normal view, so it does not matter in that case.
      key: crossContextualKey(contextChainNew, filteredChild.id),
      path: childPath,
      prevChild: filteredChildren[i - 1],
      simplePath: contextViewActive ? thoughtToPath(state, child.id) : appendToPathMemo(simplePath, child.id),
      thought: child,
    })
    if (identity.isCursor || !state.cursor) {
      belowCursor = true
    }

    // The layout a row takes from its place in the tree. A note is laid out as part of its thought, so the note's row
    // takes its thought's layout (see below).
    const layout: Pick<
      TreeThought,
      | 'autofocus'
      | 'belowCursor'
      | 'depth'
      | 'env'
      | 'indexChild'
      | 'isTableCol1'
      | 'isTableCol2'
      | 'isTableCol2Child'
      | 'style'
    > = {
      autofocus: getAutofocus(childPath),
      belowCursor: !!belowCursor,
      depth,
      env: envNew,
      indexChild: i,
      isTableCol1: attributeEquals(state, head(simplePath), '=view', 'Table'),
      isTableCol2: attributeEquals(state, head(rootedParentOf(state, simplePath)), '=view', 'Table'),
      isTableCol2Child: attributeEquals(state, head(rootedParentOf(state, parentOf(simplePath))), '=view', 'Table'),
      style,
    }

    const isTable = attributeEquals(state, child.id, '=view', 'Table')
    const node: TreeThought = {
      ...layout,
      ...identity,
      childIndexNonAttribute: childIndexNonAttribute[i],
      indexDescendant: virtualIndexNew,
      isInSortedContext: attributeEquals(state, head(simplePath), '=sort', 'Alphabetical'),
      // must filteredChild.id to work for both normal view and context view
      leaf: !hasChildren(state, filteredChild.id),
      showContexts: contextViewActive,
      ...(isTable
        ? { visibleChildrenKeys: getChildren(state, child.id).map(child => crossContextualKey(contextChain, child.id)) }
        : null),
    }

    // A literal note is the first child of the thought's own =note. It is rendered right after the thought and before
    // its children, at the thought's depth, whether or not the thought is expanded, as the note's text has always been
    // shown beneath its thought. In the context view, child is the context's thought, so the note is that thought's own.
    // With hidden thoughts shown, =note and its text are rendered as rows of their own instead.
    const noteId = !state.showHiddenThoughts ? findDescendant(state, child.id, '=note') : null
    const noteText = noteId ? firstVisibleChild(state, noteId) : undefined
    const notePath = noteText ? appendToPathMemo(appendToPathMemo(childPath, noteId!), noteText.id) : null
    const noteNode: TreeThought | null =
      noteText && notePath && noteOwner(state, notePath)
        ? {
            ...layout,
            ...rowIdentity(state, {
              belowCursor,
              // With the cursor in a descendant of the note, its text is also rendered as a thought under =note, so the note row needs a key of its own.
              key: `${crossContextualKey(contextChainNew, noteText.id)}|note`,
              path: notePath,
              prevChild: noteText,
              simplePath: appendToPathMemo(appendToPathMemo(identity.simplePath, noteId!), noteText.id),
              thought: noteText,
            }),
            // A note is not counted or sorted among its thought's siblings.
            childIndexNonAttribute: -1,
            indexDescendant: virtualIndexNew + 1,
            isInSortedContext: false,
            isNote: true,
            // A note's row has no rows of its own beneath it.
            leaf: true,
            // A note is not a context of its own, so it has no context breadcrumbs.
            showContexts: false,
          }
        : null
    if (noteNode?.isCursor) {
      belowCursor = true
    }

    // RECURSION
    const descendants = linearizeTree(
      state,
      {
        basePath: childPath,
        belowCursor,
        contextId: contextViewActive ? filteredChild.id : undefined,
        contextChain: contextChainNew,
        depth: depth + 1,
        env: envNew,
        indexDescendant: noteNode ? noteNode.indexDescendant : virtualIndexNew,
        // merge styleGrandchildren so it gets applied to this child's children
        styleAccum: safeRefMerge(
          styleAccum,
          pick(styleChildren, ACCUM_STYLE_PROPERTIES),
          pick(getStyle(state, grandchildrenAttributeId), ACCUM_STYLE_PROPERTIES),
        ),
        styleFromGrandparent: getStyle(state, grandchildrenAttributeId),
      },
      getAutofocus,
    )

    // In order to mark every thought after the cursor as belowCursor, we need to update belowCursor before the next sibling is processed. Otherwise, the recursive belowCursor will not be propagated up the call stack and will still be undefined on the next uncle.
    if (!belowCursor && descendants[descendants.length - 1]?.belowCursor) {
      belowCursor = true
    }

    return noteNode ? [...accum, node, noteNode, ...descendants] : [...accum, node, ...descendants]
  }, [])

  return thoughts
}

export default linearizeTree
