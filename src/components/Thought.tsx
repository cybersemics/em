import { unescape } from 'html-escaper'
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { shallowEqual, useDispatch, useSelector } from 'react-redux'
import { css, cx } from '../../styled-system/css'
import { textNoteRecipe } from '../../styled-system/recipes'
import { childRecipe, invalidOptionRecipe } from '../../styled-system/recipes'
import { token } from '../../styled-system/tokens'
import DragThoughtZone from '../@types/DragThoughtZone'
import DropThoughtZone from '../@types/DropThoughtZone'
import LazyEnv from '../@types/LazyEnv'
import Path from '../@types/Path'
import SimplePath from '../@types/SimplePath'
import State from '../@types/State'
import Thought from '../@types/Thought'
import ThoughtId from '../@types/ThoughtId'
import { selectBetweenActionCreator as selectBetween } from '../actions/selectBetween'
import { toggleMulticursorActionCreator as toggleMulticursor } from '../actions/toggleMulticursor'
import { isTouch } from '../browser'
import { AlertType, REGEX_TAGS } from '../constants'
import { MIN_CONTENT_WIDTH_EM } from '../constants'
import * as selection from '../device/selection'
import testFlags from '../e2e/testFlags'
import useDragAndDropThought from '../hooks/useDragAndDropThought'
import useDragHold from '../hooks/useDragHold'
import useDragLeave from '../hooks/useDragLeave'
import useHideBullet from '../hooks/useHideBullet'
import useThoughtStyle from '../hooks/useThoughtStyle'
import useThoughtStyleContainer from '../hooks/useThoughtStyleContainer'
import attribute from '../selectors/attribute'
import attributeEquals from '../selectors/attributeEquals'
import childIdsToThoughts from '../selectors/childIdsToThoughts'
import findDescendant from '../selectors/findDescendant'
import getChildren, { getAllChildrenAsThoughts, getChildrenRanked } from '../selectors/getChildren'
import getStyle from '../selectors/getStyle'
import getThoughtById from '../selectors/getThoughtById'
import isContextViewActive from '../selectors/isContextViewActive'
import isMultiEditing from '../selectors/isMultiEditing'
import rootedParentOf from '../selectors/rootedParentOf'
import col1MaxWidthStore from '../stores/col1MaxWidthStore'
import distractionFreeTypingStore from '../stores/distractionFreeTypingStore'
import noteDropHoverStore from '../stores/noteDropHoverStore'
import selectionRangeStore from '../stores/selectionRangeStore'
import containsURL from '../util/containsURL'
import dndRef from '../util/dndRef'
import durations from '../util/durations'
import equalPath from '../util/equalPath'
import equalThoughtRanked from '../util/equalThoughtRanked'
import getBulletWidth from '../util/getBulletWidth'
import hashPath from '../util/hashPath'
import head from '../util/head'
import isAttribute from '../util/isAttribute'
import isCommandKey from '../util/isCommandKey'
import isDescendantPath from '../util/isDescendantPath'
import isDivider from '../util/isDivider'
import isRoot from '../util/isRoot'
import parentOf from '../util/parentOf'
import publishMode from '../util/publishMode'
import safeRefMerge from '../util/safeRefMerge'
import Bullet from './Bullet'
import Byline from './Byline'
import ContextBreadcrumbs from './ContextBreadcrumbs'
import DropHover from './DropHover'
import Note from './Note'
import StaticThought from './StaticThought'
import ThoughtPositioner from './ThoughtPositioner'

/**********************************************************************
 * Redux
 **********************************************************************/

export interface ThoughtContainerProps {
  allowSingleContext?: boolean
  childrenForced?: ThoughtId[]
  // used by testFlags.simulateDrop
  debugIndex?: number
  // 1-based ordinal position among visible non-attribute siblings, used to number =bullet/Ordered lists
  childIndexNonAttribute?: number
  depth?: number
  env?: LazyEnv
  expandedContextThought?: Path
  hideBullet?: boolean
  // See: ThoughtProps['isContextPending']
  isContextPending?: boolean
  isCursorParent?: boolean
  isDeepHovering?: boolean
  isDragging?: boolean
  isExpanded?: boolean
  isHeader?: boolean
  isHovering?: boolean
  isMultiColumnTable?: boolean
  /** True for the text of a literal note, which is rendered as a thought of its own beneath the thought it belongs to (see TreeThought). */
  isNote?: boolean
  isPublishChild?: boolean
  // See: ThoughtProps['isVisible']
  isVisible?: boolean
  leaf?: boolean
  path: Path
  prevChildId?: ThoughtId
  publish?: boolean
  rank: number
  showContexts?: boolean
  simplePath: SimplePath
  style?: React.CSSProperties
  styleContainer?: React.CSSProperties
  updateSize?: () => void
}

/** Returns true if two lists of children are equal. Deeply compares id, value, and rank. */
const equalChildren = (a: Thought[], b: Thought[]) =>
  a === b ||
  (a && b && a.length === b.length && a.every((thought, i) => equalThoughtRanked(a[i], b[i]) && a[i].id === b[i].id))

/** Returns the width of a given text string using the specified font. */
const getTextWidth = (text: string, font: string): number => {
  // 1. Decode entities
  const decoded = unescape(text)

  // 2. Split into runs of plain vs. <b>…</b> or <i>…</i> segments
  const parts = decoded.split(/(<(?:b|i)\b[^>]*>[\s\S]*?<\/(?:b|i)>)/gi)

  // 3. Measure each part with appropriate font settings
  let width = 0
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  if (!context) return 0

  for (const part of parts) {
    if (!part) continue

    // 3a. Detect whether this segment is bold and/or italic
    const isBold = /<b\b[^>]*>[\s\S]*?<\/b>/i.test(part)
    const isItalic = /<i\b[^>]*>[\s\S]*?<\/i>/i.test(part)

    // 3b. Strip all HTML tags to get plain text
    const stripped = part.replace(/<[^>]+>/g, '')

    // 4. Build canvas font string for this segment
    const styles: string[] = []
    if (isItalic) styles.push('italic')
    if (isBold) styles.push('bold')

    context.font = styles.length ? `${styles.join(' ')} ${font}` : font

    // 5. Measure and accumulate
    width += context.measureText(stripped).width
  }

  return width
}

interface UseCol1AlignParams {
  path: Path
  value: string | undefined
  isTableCol1: boolean
}

/** Custom hook that handles animating text alignment for Table View. */
const useCol1Alignment = ({ path, value, isTableCol1 }: UseCol1AlignParams) => {
  const prevIsTableCol1 = useRef<boolean>(isTableCol1)

  const col1MaxWidth = col1MaxWidthStore.useState()

  const fontSize = useSelector(state => state.fontSize)

  const isCursor = useSelector(state => equalPath(state.cursor, path))

  const isSiblingOfCursor = useSelector((state: State) => {
    if (!state.cursor) return false
    const cursorParentId = head(rootedParentOf(state, state.cursor))
    const thisParentId = head(rootedParentOf(state, path))
    return cursorParentId === thisParentId
  })

  /** Sibling thoughts for the current cursor. */
  const siblingThoughts = useSelector((state: State) => {
    if (!state.cursor || !isCursor) return []
    const cursorParentId = head(rootedParentOf(state, state.cursor))
    return cursorParentId ? getChildren(state, cursorParentId).map(t => t.value) : []
  }, shallowEqual)

  type TransitionStyle = Pick<React.CSSProperties, 'transform' | 'transition'>

  const [alignmentTransition, setAlignmentTransition] = useState<{
    bullet: TransitionStyle
    editable: TransitionStyle
  }>({ bullet: { transform: '', transition: '' }, editable: { transform: '', transition: '' } })

  const duration = durations.get('layoutNodeAnimation')

  // Recalculate and update col1MaxWidthStore.
  useEffect(() => {
    if (isCursor) {
      const allWidths = siblingThoughts.map(thought => getTextWidth(thought, `${fontSize}px Helvetica`))
      col1MaxWidthStore.update(Math.max(...allWidths, 0))
    }
  }, [isTableCol1, siblingThoughts, fontSize, isCursor])

  /**
   * Animates transitioning text alignment from left to right (and back)
   * for the bullet and editable text when toggling Table View (`isTableCol1`).
   * Uses the maximum width of all cursor siblings to create a smooth shift
   * between Tree and Table views.
   */
  useLayoutEffect(() => {
    if (!isSiblingOfCursor) {
      prevIsTableCol1.current = isTableCol1
      return
    }

    if (prevIsTableCol1.current == isTableCol1) return

    // Measure text width
    const width = getTextWidth(value || '', `${fontSize}px Helvetica`)

    // Minimum width: 3em minus left (0.333em) and right (1.0em) padding
    const minWidth = fontSize * (MIN_CONTENT_WIDTH_EM - 1.333) - 1

    const offset = Math.max(minWidth, col1MaxWidth || 0) - width
    const bulletOffset = getBulletWidth(fontSize)

    // Move elements into their starting offset positions
    setAlignmentTransition({
      bullet: {
        transition: 'none',
        transform: `translateX(${isTableCol1 ? -bulletOffset : bulletOffset}px)`,
      },
      editable: {
        transition: 'none',
        transform: `translateX(${isTableCol1 ? -offset : offset}px)`,
      },
    })

    // On the next frame, slide both back to 0 with an ease-out transition
    requestAnimationFrame(() => {
      setAlignmentTransition({
        bullet: { transition: `transform ${duration}ms ease-out`, transform: 'translateX(0)' },
        editable: { transition: `transform ${duration}ms ease-out`, transform: 'translateX(0)' },
      })
    })

    prevIsTableCol1.current = isTableCol1
  }, [isTableCol1, col1MaxWidth, fontSize, value, duration, isSiblingOfCursor])

  return alignmentTransition
}

/**********************************************************************
 * Components
 **********************************************************************/

/** A thought container with bullet, thought annotation, thought, and subthoughts.
 *
  @param allowSingleContext  Pass through to Subthoughts since the SearchSubthoughts component does not have direct access to the Subthoughts of the Subthoughts of the search. Default: false.
 */
const ThoughtContainer = ({
  allowSingleContext,
  childrenForced,
  debugIndex,
  childIndexNonAttribute,
  depth = 0,
  env,
  hideBullet: hideBulletProp,
  isContextPending,
  isNote,
  isVisible,
  leaf,
  path,
  prevChildId,
  rank,
  showContexts,
  simplePath,
  style: styleProp,
  styleContainer: styleContainerProp,
  updateSize,
}: ThoughtContainerProps) => {
  const dispatch = useDispatch()
  const thoughtId = head(simplePath)
  // The thought a note belongs to. A note's path is [thought, =note, text].
  // Use the path rather than noteOwner, since an archived note is no longer a note in the state while it animates out, and would be rendered as an ordinary thought with a bullet (#5491).
  const owner = useMemo(() => (isNote ? parentOf(parentOf(path)) : null), [isNote, path])
  const ownerSimplePath = useMemo(() => (isNote ? parentOf(parentOf(simplePath)) : simplePath), [isNote, simplePath])
  const children = useSelector<Thought[]>(
    state => (childrenForced ? childIdsToThoughts(state, childrenForced) : getChildrenRanked(state, head(simplePath))),
    // only compare id, value, and rank for re-renders
    equalChildren,
  )
  // const contextBinding = useSelector(
  //   state => parseJsonSafe(attribute(state, head(simplePath), '=bindContext') ?? '') as SimplePath | undefined,
  // )
  // const parentView = useSelector(state => attribute(state, head(parentOf(simplePath)), '=view'))
  const view = useSelector(state => attribute(state, head(simplePath), '=view'))

  // Note: If the thought is the active expand hover top path then it should be treated as a cursor parent. It is because the current implementation allows tree to unfold visually starting from cursor parent.
  const isCursorParent = useSelector(state => {
    const isExpandedHoverTopPath = state.expandHoverUpPath && equalPath(path, state.expandHoverUpPath)
    if (isExpandedHoverTopPath) return true
    if (!state.cursor) return false

    return equalPath(parentOf(state.cursor), path)
  })

  const {
    isDragging,
    dragPreview,
    dragSourceBullet,
    dragSourceEditable,
    isHovering,
    isOver,
    dropTarget,
    canDropThought,
    isDeepHovering,
  } = useDragAndDropThought({
    // A drop on a note is a drop on the thought it belongs to, as on main, where the note is drawn inside that thought's
    // row (#5491).
    path: owner ?? path,
    simplePath: ownerSimplePath,
    isNote,
    isVisible,
    isCursorParent,
    hoverZone: DropThoughtZone.ThoughtDrop,
  })

  useDragLeave({ isDeepHovering, canDropThought })

  // A note hands its drop hover to the thought it belongs to, which draws it above itself, where it is drawn on main.
  useEffect(() => {
    if (!owner || !isHovering) return
    const ownerKey = hashPath(owner)
    noteDropHoverStore.update(ownerKey)
    return () => {
      if (noteDropHoverStore.getState() === ownerKey) noteDropHoverStore.update(null)
    }
  }, [isHovering, owner])
  const isNoteHovering = noteDropHoverStore.useSelector(hoveredOwner => !isNote && hoveredOwner === hashPath(path))

  // check if the cursor is editing a thought directly
  const isEditing = useSelector(state => equalPath(state.cursor, path))

  const isPublishChild = useSelector(state => !state.search && publishMode() && simplePath.length === 2)
  const publish = useSelector(state => !state.search && publishMode())
  // A note is laid out in the column of the thought it belongs to.
  const isTableCol1 = useSelector(state =>
    attributeEquals(state, head(rootedParentOf(state, ownerSimplePath)), '=view', 'Table'),
  )
  const isTableCol2 = useSelector(state =>
    attributeEquals(state, head(rootedParentOf(state, parentOf(ownerSimplePath))), '=view', 'Table'),
  )
  const isInContextView = useSelector(state => isContextViewActive(state, parentOf(path)))

  // A note shimmers while the thought it belongs to is generating, e.g. with Define Term.
  const isOwnerGenerating = useSelector(state => !!owner && !!getThoughtById(state, head(owner))?.generating)
  const hideBulletOfThought = useHideBullet({
    children,
    env,
    hideBulletProp,
    isEditing,
    owner,
    path,
    simplePath,
    isInContextView,
    thoughtId,
  })
  // A note has no bullet. Its ThoughtPositioner still takes the margin of its thought's bullet (useHideBullet resolves a note to its thought), so that the note's text lines up with its thought's text.
  const hideBullet = hideBulletOfThought || isNote
  const fontSize = useSelector(state => state.fontSize)
  const style = useThoughtStyle({ children, env, styleProp, thoughtId })
  const styleAnnotation = useSelector(
    state =>
      safeRefMerge(
        // apply normal style color to the annotation style
        style?.color ? { color: style.color } : null,
        // apply annotation style (mainly used for background color)
        getStyle(state, head(simplePath), { attributeName: '=styleAnnotation' }),
      ),
    shallowEqual,
  )
  const styleContainer = useThoughtStyleContainer({ children, env, styleContainerProp, thoughtId, path })
  const value = useSelector(state => getThoughtById(state, thoughtId)?.value)

  // must use isContextViewActive to read from live state rather than showContexts which is a static propr from the Subthoughts component. showContext is not updated when the context view is toggled, since the Thought should not be re-rendered.

  const dragHoldResult = useDragHold({
    simplePath,
    sourceZone: DragThoughtZone.Thoughts,
    toggleMulticursorOnLongPress: true,
  })

  // The ancestors of the context that are rendered as breadcrumbs in the context view.
  // A context that is a direct child of the home context has a simplePath of length 1, so rootedParentOf returns HOME_PATH and ContextBreadcrumbs renders the HomeLink.
  const contextBreadcrumbsAncestors = useSelector(state => rootedParentOf(state, simplePath), shallowEqual)

  // true if the thought has an invalid option
  const invalidOption = useSelector(state => {
    const thought = getThoughtById(state, thoughtId)
    if (!thought || value === undefined) return false

    const parentId = head(rootedParentOf(state, simplePath))
    const optionsId = findDescendant(state, parentId, '=options')
    const childrenOptions = getAllChildrenAsThoughts(state, optionsId)

    const options =
      !isAttribute(thought.value) && childrenOptions.length > 0
        ? childrenOptions.map(thought => thought.value.toLowerCase())
        : null
    const invalidOption = options ? !options.includes(value.toLowerCase()) : false

    return invalidOption
  })

  /** True if a dragged thought is hovering over a visible child of the current thought (ThoughtDrop or SubthoughtsDrop). This determines if the parent should be highlighted. */
  // TODO: It would be nice if we could reuse canDrop.
  const isChildHovering = useSelector(state => {
    // Early return if essential conditions are not met
    if (!isVisible || !state.hoveringPath || !state.draggingThoughts.length) {
      return false
    }

    // Check if this is a table view once
    const isTableView = attributeEquals(state, head(rootedParentOf(state, simplePath)), '=view', 'Table')

    const isNotHighlightable = state.draggingThoughts.some(
      draggingThought =>
        // Make sure we're not hovering over a thought that cannot be dropped on
        (state.hoveringPath && isDescendantPath(state.hoveringPath, draggingThought)) ||
        // Do not highlight parent of any dragging thought (i.e. when simply reordering but not moving to a new parent).
        // The only exception is table view col1, which needs highlighting as the first thought of row1 abuts the first thought in row2.
        (equalPath(rootedParentOf(state, draggingThought), simplePath) && !isTableView),
    )

    if (isNotHighlightable) {
      return false
    }

    // Do not highlight in context view
    if (isContextViewActive(state, path)) {
      return false
    }

    // Do not highlight during delete or copy alerts
    if (state.alert?.alertType === AlertType.DeleteDropHint) {
      return false
    }

    // SubthoughtsDrop: Can drop on SubthoughtsDrop if this thought is being hovered over
    const isSubthoughtsDropTarget =
      state.hoverZone === DropThoughtZone.SubthoughtsDrop && equalPath(simplePath, state.hoveringPath)

    // ThoughtDrop: Can drop on ThoughtDrop if this thought is a parent of the hovered thought and not a descendant of any dragging thought.
    const isThoughtDropTarget =
      state.hoverZone === DropThoughtZone.ThoughtDrop &&
      equalPath(rootedParentOf(state, state.hoveringPath), simplePath) &&
      !state.draggingThoughts.some(draggingThought => isDescendantPath(simplePath, draggingThought))

    return isSubthoughtsDropTarget || isThoughtDropTarget
  })

  // The gutter skips read-only thoughts even when they are part of the dragged selection.
  const showGutterPreview = useSelector(
    state =>
      isDragging &&
      state.alert?.alertType === AlertType.DeleteDropHint &&
      !findDescendant(state, thoughtId, '=readonly'),
  )

  // when the thought is edited on desktop, hide the top controls and breadcrumbs for distraction-free typing
  const onEdit = useCallback(({ newValue, oldValue }: { newValue: string; oldValue: string }) => {
    // only hide when typing, not when deleting
    // strip HTML tags, otherwise Formatting commands will trigger distractionFreeTyping
    if (newValue.replace(REGEX_TAGS, '').length > oldValue.replace(REGEX_TAGS, '').length) {
      distractionFreeTypingStore.updateThrottled(true)
    }
  }, [])

  const styleThought = useMemo(
    (): React.CSSProperties => ({
      // textDecoration does not inherit from inline-block elements, so we apply it here instead of .child
      textDecoration: style?.textDecoration,
    }),
    [style?.textDecoration],
  )

  // Styles applied to the .thought-annotation and .editable
  // See: https://stackoverflow.com/a/46452396/480608
  // Use -webkit-text-stroke-width instead of font-weight:bold, as bold changes the width of the text and can cause the thought to become multiline during a drag. This can even create an oscillation effect as the increased Thought height triggers a different hoveringPath ad infinitum (often resulting in a Shaker cancel false positive).
  // Highlight the parent of the current drop target to make it easier to drop in the intended place.
  const classNameThought = css({
    /** Animation to apply to a parent when one of its children is being hovered over. Disabled in puppeteer tests. */
    // Two mutually exclusive spreads rather than a nested ternary, because PandaCSS only extracts the first branch of a nested ternary.
    ...(isChildHovering
      ? {
          WebkitTextStrokeWidth: '0.05em',
          animation: `pulseLight {durations.slowPulse} linear infinite alternate`,
          color: 'highlight',
        }
      : null),
    ...(!isChildHovering && showGutterPreview
      ? {
          WebkitTextStrokeWidth: '0.05em',
          animation: `pulseLight {durations.mediumPulse} linear infinite alternate`,
          color: 'gray',
          textDecoration: 'line-through',
        }
      : null),
  })

  // useWhyDidYouUpdate('<Thought> ' + prettyPath(store.getState(), simplePath), {
  //   allowSingleContext,
  //   childrenForced,
  //   contextBinding,
  //   cursor,
  //   debugIndex,
  //   depth,
  //   dragPreview,
  //   dragSource,
  //   dropTarget,
  //   env,
  //   expandedContextThought,
  //   hideBulletProp,
  //   isBeingHoveredOver,
  //   isCursorGrandparent,
  //   isCursorParent,
  //   isDeepHovering,
  //   isDragging,
  //   isExpanded,
  //   isHeader,
  //   isHovering,
  //   isMultiColumnTable,
  //   isContextPending,
  //   isPublishChild,
  //   isVisible,
  //   leaf,
  //   parentView,
  //   path,
  //   prevChildId,
  //   publish,
  //   rank,
  //   showContexts,
  //   simplePath,
  //   styleProp,
  //   styleContainerProp,
  //   view,
  //   // hooks
  //   children,
  //   hideBullet,
  //   style,
  //   styleAnnotation,
  //   styleContainer,
  //   thought,
  //   grandparent,
  //   isTable,
  //   invalidOption,
  //   isChildHovering,
  //   placeholder,
  //   styleHover,
  //   ...dragHoldResult.props,
  // })

  /** Handles multicursor activation. */
  const handleMultiselect = useCallback(
    (e: React.MouseEvent | React.TouchEvent) => {
      if (isTouch) return

      const mouseEvent = e as React.MouseEvent

      if (!mouseEvent.shiftKey && !isCommandKey(mouseEvent)) return

      e.preventDefault()

      dispatch((dispatch, getState) => {
        // An ordinary multiselection leaves the caret outside any editable, which is how isMultiEditing tells it apart
        // from a multiselection that is being edited (Clear Thought), as Select All does when it selects the thoughts.
        // A caret left behind in the clicked thought would otherwise be restored by any surface that saves and restores
        // the selection — the Command Universe on close, or Copy Cursor around the clipboard write — re-focusing the
        // editable and rendering a faux caret on every selected thought (#5405).
        // Checked before the dispatch below, since afterwards the clicked thought is a multicursor and the caret still
        // in it would itself read as multi edit mode. Not while the multiselection is being edited, since clearing the
        // caret would blur the thought being edited and exit the cleared state (see onBlur in Editable).
        if (!isMultiEditing(getState())) selection.clear()

        // Shift + Click selects all thoughts between the clicked thought and the previously selected thought, while
        // Cmd/Ctrl + Click toggles the clicked thought in the multicursor selection.
        // A note is never selected itself, so a click on it selects the thought it belongs to (#5491, #6501).
        const target = owner ?? path
        dispatch(mouseEvent.shiftKey ? selectBetween({ path: target }) : toggleMulticursor({ path: target }))
      })
    },
    [dispatch, owner, path],
  )

  // Use custom hook for col1 alignment
  const alignmentTransition = useCol1Alignment({
    path,
    value,
    isTableCol1,
  })

  const hasSelectionRange = selectionRangeStore.useState()

  // thought does not exist
  if (value == null) return null

  // prevent fading out cursor parent
  // there is a special case here for the cursor grandparent when the cursor is a leaf
  // See: Subthoughts render

  return (
    <div
      ref={dndRef(node => dragPreview(dropTarget(node)))}
      aria-label='child'
      data-drop-over={isOver}
      data-divider={isDivider(value)}
      data-editing={isEditing}
      onClick={isTouch ? undefined : handleMultiselect}
      style={{
        transition: `transform ${token('durations.layoutSlowShift')} ease-out, opacity ${token('durations.layoutSlowShift')} ease-out`,
        ...style,
        ...styleContainer,
        // extend the click area to the left (except if table column 2)
        marginLeft: `calc(${style?.marginLeft || 0}${!isTableCol2 ? ' - 100px' : ''})`,
        paddingLeft: `calc(${style?.paddingLeft || 0}${!isTableCol2 ? ' - 100px' : ''})`,
        ...(testFlags.simulateDrop
          ? {
              backgroundColor: `hsl(150, 50%, ${20 + 5 * ((depth + (debugIndex || 0)) % 2)}%)`,
            }
          : null),
      }}
      className={cx(
        childRecipe(),
        invalidOption && invalidOptionRecipe(),
        css({
          // so that .thought can be sized at 100% and BulletCursorOverlay bullet can be positioned correctly.
          position: 'relative',
          textAlign: isTableCol1 ? 'right' : undefined,
        }),
      )}
    >
      {showContexts && !isRoot(simplePath) && (
        <div
          className={css({
            /* Tighten up the space between the context-breadcrumbs and the thought (similar to the space above a note). */
            marginBottom: '-0.21675rem',
            /* Use padding-top instead of margin-top to ensure this gets included in the dynamic height of each thought.
              Otherwise the accumulated y value will not be correct. */
            paddingTop: '0.4335rem',
            marginLeft: 'calc(1.1271rem - 14.5px)',
            marginTop: '0.462rem',
          })}
        >
          <ContextBreadcrumbs path={contextBreadcrumbsAncestors} />
        </div>
      )}

      <ThoughtPositioner path={path} hideBullet={hideBulletOfThought}>
        {!(publish && simplePath.length === 0) && (!leaf || !isPublishChild) && !hideBullet && (
          <div style={alignmentTransition.bullet}>
            <Bullet
              dragSource={dragSourceBullet}
              longPressProps={dragHoldResult.props}
              isContextPending={isContextPending}
              isDragging={isDragging}
              showGutterPreview={showGutterPreview}
              isEditing={isEditing}
              leaf={leaf}
              path={path}
              publish={publish}
              simplePath={simplePath}
              thoughtId={thoughtId}
              isInContextView={isInContextView}
              childIndexNonAttribute={childIndexNonAttribute}
              // debugIndex={debugIndex}
              // depth={depth}
            />
          </div>
        )}

        {!isNote && (
          <DropHover isHovering={isHovering || isNoteHovering} prevChildId={prevChildId} simplePath={simplePath} />
        )}

        <div
          style={{
            ...alignmentTransition.editable,
            // offset the editable's margin-left, which is dynamically set based on font size
            ...(isNote ? { marginLeft: fontSize - 14 } : null),
          }}
          {...(isNote
            ? {
                'aria-label': 'note',
                'data-generating-note': isOwnerGenerating || undefined,
                className: cx(
                  textNoteRecipe(),
                  css({
                    fontSize: 'sm',
                    lineHeight: 1.25,
                    // Overlap the bottom padding of the thought's editable, as a note within the thought did.
                    // A negative margin would collapse out of the TreeNode and leave the measured height 3px too tall, so shift the note with top instead, and take the 3px off its padding.
                    position: 'relative',
                    top: -3,
                    marginBottom: '2px',
                    paddingBottom: '1px',
                    // A note's text sits tight beneath its thought, without the vertical spacing of a thought's text.
                    '& [data-editable]': {
                      boxSizing: 'content-box',
                      // Not inline-block, or Chrome lets a dragged caret leave the note (#6393). See Note.
                      display: 'block',
                      marginBottom: 0,
                      marginLeft: 0,
                      marginRight: 0,
                      marginTop: 0,
                      // A note wraps between words only, so in a narrow table column it is as wide as its longest word.
                      minWidth: 'min-content',
                      paddingBottom: 0,
                      paddingTop: 0,
                      wordBreak: 'normal',
                    },
                    // The thought annotation lays out a copy of the text over the editable, for the faux caret on iOS
                    // Safari and for a style annotation, so it takes the editable's spacing. Otherwise it keeps the vertical
                    // spacing of a thought's text, and since VirtualThought measures the taller of the two, the row is 7px
                    // too tall.
                    '& [aria-label="thought-annotation"] > div': {
                      marginBottom: 0,
                      marginLeft: 0,
                      marginRight: 0,
                      marginTop: 0,
                      paddingBottom: 0,
                      paddingTop: 0,
                    },
                  }),
                ),
              }
            : null)}
        >
          <StaticThought
            allowSingleContext={allowSingleContext}
            dragSource={dragSourceEditable}
            // Disallow long press on mobile when there is a selection range, otherwise it will interfere with native selection controls like
            // adjusting the selection or selection drag-and-drop. This is part of matching logic across StaticThought, Thought, and
            // useDragAndDropThought that disables long press when there is a selection range.
            // A note has no long press, as on main, where a note is not a thought, so a long press on it is left to the browser (#5491).
            longPressProps={isTouch && !hasSelectionRange && !isNote ? dragHoldResult.props : undefined}
            env={env}
            isContextPending={isContextPending}
            isEditing={isEditing}
            // A note wraps in full and is not truncated at a URL. Parity with main for the first #5491 PR (#6530).
            ellipsizedUrl={!isNote && !isEditing && containsURL(value)}
            isNote={isNote}
            isPublishChild={isPublishChild}
            isVisible={isVisible}
            onEdit={!isTouch ? onEdit : undefined}
            path={path}
            rank={rank}
            showContextBreadcrumbs={showContexts && value !== '__PENDING__'}
            simplePath={simplePath}
            className={classNameThought}
            classNameThought={classNameThought}
            style={styleThought}
            styleAnnotation={styleAnnotation || undefined}
            styleThought={styleThought}
            updateSize={updateSize}
            view={view}
          />
        </div>
        <Note path={path} disabled={!isVisible} />
      </ThoughtPositioner>

      {publish && simplePath.length === 0 && <Byline id={head(parentOf(simplePath))} />}

      {/* In a multi column view, a table's grandchildren are rendered as additional columns. Since the Subthoughts component is styled as a table-cell, we render a separate Subthoughts component for each column. We use childPath instead of path in order to skip the repeated grandchild which serves as the column name and rendered separately as a header row.
      {isMultiColumnTable ? (
        children.map((child, i) => {
          const childPath = appendToPath(path, child.id)
          const childSimplePath = appendToPath(simplePath, child.id)
          return (
            <Subthoughts
              key={child.id}
              allowSingleContext={allowSingleContext}
              env={env}
              path={isHeader ? path : childPath}
              depth={depth}
              isHeader={isHeader}
              showContexts={allowSingleContext}
              simplePath={isHeader ? simplePath : childSimplePath}
            />
          )
        })
      ) : (
        <Subthoughts
          allowSingleContext={allowSingleContext}
          childrenForced={childrenForced}
          depth={depth}
          env={env}
          path={path}
          showContexts={allowSingleContext}
          simplePath={simplePath}
        />
      )} */}
    </div>
  )
}

ThoughtContainer.displayName = 'ThoughtContainer'
const ThoughtComponentMemo = React.memo(ThoughtContainer)
ThoughtComponentMemo.displayName = 'Thought'

export default ThoughtComponentMemo
