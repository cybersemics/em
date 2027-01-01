import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useSelector } from 'react-redux'
import { CSSTransitionProps } from 'react-transition-group/CSSTransition'
import { css } from '../../styled-system/css'
import ActionType from '../@types/ActionType'
import TreeThoughtPositioned from '../@types/TreeThoughtPositioned'
import testFlags from '../e2e/testFlags'
import useDelayedAutofocus from '../hooks/useDelayedAutofocus'
import useFauxCaretNodeProvider from '../hooks/useFauxCaretCssVars'
import useFreshCallback from '../hooks/useFreshCallback'
import isContextViewActive from '../selectors/isContextViewActive'
import scrollTopStore from '../stores/scrollTopStore'
import isDescendantPath from '../util/isDescendantPath'
import parentOf from '../util/parentOf'
import DropCliff from './DropCliff'
import FadeTransition from './FadeTransition'
import FauxCaret from './FauxCaret'
import TreeNodePositioner from './TreeNodePositioner'
import VirtualThought, { OnResize, SetSize } from './VirtualThought'

/** Renders a thought component for mapped treeThoughtsPositioned. */
const TreeNode = ({
  belowCursor,
  cliff,
  depth,
  env,
  indexChild,
  childIndexNonAttribute,
  indexDescendant,
  isCursor,
  isEmpty,
  isNote,
  isTableCol1,
  isTableCol2,
  thoughtKey,
  leaf,
  path,
  prevChild,
  showContexts,
  isLastVisible,
  measuredHidden,
  simplePath,
  singleLineHeightWithCliff,
  style,
  thoughtId,
  width,
  autofocus,
  x,
  y,
  index,
  viewportHeight,
  viewportBottomOffset,
  treeThoughtsPositioned,
  bulletWidth,
  cursorUncleId,
  setSize,
  removeWidth,
  cliffPaddingStyle,
  dragInProgress,
  autofocusDepth,
  editing,
  ...transitionGroupsProps
}: TreeThoughtPositioned & {
  thoughtKey: string
  index: number
  /** A hidden row must contribute its measured size before dropping its DOM. */
  measuredHidden?: boolean
  viewportHeight: number
  /** The hidden space and overscan added to the bottom of the viewport for list virtualization. */
  viewportBottomOffset: number
  treeThoughtsPositioned: TreeThoughtPositioned[]
  bulletWidth: number
  cursorUncleId: string | null
  setSize: SetSize
  /** Removes the tracked width of a thought. Called when the TreeNode unmounts, i.e. when the thought leaves the tree. */
  removeWidth: (key: string) => void
  cliffPaddingStyle: { paddingBottom: number }
  dragInProgress: boolean
  autofocusDepth: number
  editing: boolean
} & Pick<CSSTransitionProps<HTMLElement>, 'in' | 'onExited'>) => {
  // Since the thoughts slide up & down, the faux caret needs to be a child of the TreeNode
  // rather than one universal caret in the parent.
  const fadeThoughtRef = useRef<HTMLDivElement>(null)
  const [isMounted, setIsMounted] = useState(true)

  const { styles: fauxCaretNodeProviderStyles, hide: hideFauxCaret } = useFauxCaretNodeProvider({
    editing,
    fadeThoughtElement: fadeThoughtRef.current,
    isCursor,
    isTableCol1,
    path,
  })

  // true if the last action is any of archive/delete/collapse
  const isLastActionDelete = useSelector(state => {
    const deleteActions: ActionType[] = ['archiveThought', 'uncategorize', 'deleteThought', 'deleteThoughtWithCursor']
    const lastPatch = state.undoPatches[state.undoPatches.length - 1]
    return lastPatch?.metadata.actionTypes.some(type => deleteActions.includes(type)) ?? false
  })

  // /** The transition animation for descendants of the context view after toggleContextView. Returns null otherwise. */
  const contextAnimation: 'disappearingLowerLeft' | 'disappearingUpperRight' | null = useSelector(state => {
    const lastPatch = state.undoPatches[state.undoPatches.length - 1]
    const isLastActionContextView = lastPatch?.metadata.actionTypes.includes('toggleContextView')
    if (!isLastActionContextView) return null

    // Determine the animation direction for disappearing text
    let animation: 'disappearingLowerLeft' | 'disappearingUpperRight' = 'disappearingLowerLeft'

    if (isDescendantPath(path, state.cursor)) {
      const isAppearing = transitionGroupsProps.in
      const isCursorInContextView = isLastActionContextView
        ? !!state.cursor && isContextViewActive(state, state.cursor)
        : false
      if (isCursorInContextView) {
        // Context View ON
        // New contextual child appearing (fade IN from RIGHT)
        // Old original child disappearing (fade OUT to LEFT)
        animation = isAppearing ? 'disappearingUpperRight' : 'disappearingLowerLeft'
      } else {
        // Context View OFF
        // Original child re-appearing (fade IN from LEFT)
        // Contextual child disappearing (fade OUT to RIGHT)
        animation = isAppearing ? 'disappearingLowerLeft' : 'disappearingUpperRight'
      }
    }

    return animation
  })

  const onResize: OnResize = useCallback(props => setSize({ ...props, cliff }), [cliff, setSize])

  // Keep the width until the thought leaves the tree. See useSizeTracking.
  useEffect(() => () => removeWidth(thoughtKey), [removeWidth, thoughtKey])

  // The scrollTop and viewport height at which this thought was last re-rendered after being virtualized. See the guard below.
  const remountedAt = useRef<{ scrollTop: number; viewportHeight: number } | null>(null)
  const wasBelowViewport = useRef(false)

  // Subscribe to the virtualization result rather than scrollTop itself. Most scroll frames leave this boolean
  // unchanged, so only thoughts that cross the viewport boundary rerender. Keeping the scroll subscription out of
  // LayoutTree also avoids rerendering TransitionGroup and every TreeNode on each scroll frame.
  const isBelowViewport = scrollTopStore.useSelector(
    scrollTop =>
      belowCursor &&
      !isCursor &&
      y > Math.max(scrollTop, 0) + viewportHeight + viewportBottomOffset + singleLineHeightWithCliff &&
      // Infinite loop guard: a thought that was virtualized and then re-rendered without the viewport moving cannot be virtualized again until the viewport moves.
      // Otherwise any layout input that depends on which thoughts are rendered can close a loop: the thought unmounts, the layout above it shifts, it moves back above the cutoff and remounts, the layout shifts back, and it unmounts again. Every cycle needs that second unmount, so blocking it breaks the loop, whatever layout input closes it. Without the guard, the loop can run within passive effects and trigger "Maximum update depth exceeded" (React error #185). For example, a table's col1 width depended on whether its widest thought was rendered until widths were kept for virtualized thoughts (see useSizeTracking).
      !(remountedAt.current?.scrollTop === scrollTop && remountedAt.current.viewportHeight === viewportHeight),
  )

  useLayoutEffect(() => {
    if (wasBelowViewport.current && !isBelowViewport) {
      remountedAt.current = { scrollTop: scrollTopStore.getState(), viewportHeight }
    }
    wasBelowViewport.current = isBelowViewport
  }, [isBelowViewport, viewportHeight])

  // Preserve measured heights through autofocus. Only release a row on viewport eviction or removal.
  const releaseSize = useFreshCallback(
    () => onResize({ height: null, width: null, id: thoughtId, isVisible: true, key: thoughtKey }),
    [onResize, thoughtId, thoughtKey],
  )
  useEffect(() => (isBelowViewport ? undefined : releaseSize), [isBelowViewport, releaseSize])

  // Once the fade ends, omit hidden rows so WebKit doesn't restyle their
  // placeholders on every elastic scroll frame. Keep drop targets during a drag.
  const delayedAutofocus = useDelayedAutofocus(autofocus)
  const hiddenByAutofocus =
    measuredHidden &&
    autofocus === 'hide' &&
    delayedAutofocus === 'hide' &&
    !dragInProgress &&
    thoughtId !== cursorUncleId

  const completeExit = transitionGroupsProps.in === false ? transitionGroupsProps.onExited : undefined

  // Without a mounted fade node, there is no transition to finish the exit.
  useEffect(() => {
    if (!fadeThoughtRef.current) completeExit?.()
  }, [isBelowViewport, hiddenByAutofocus, completeExit])

  // List Virtualization
  // Do not render thoughts that are below the viewport.
  // Exception: The cursor thought and its previous siblings may temporarily be out of the viewport, such as if when New Subthought is activated on a long context. In this case, the new thought will be created below the viewport and needs to be rendered in order for scrollCursorIntoView to be activated.
  // Render virtualized thoughts with their estimated height so that document height is relatively stable.
  // Perform this check here instead of in virtualThoughtsPositioned since it changes with the scroll position (though currently `heights` will change as new thoughts are rendered, causing virtualThoughtsPositioned to re-render anyway).
  // Use the stable estimated height (singleLineHeightWithCliff) rather than the measured height. Otherwise the cutoff depends on whether the thought is currently mounted: a thought at the fold mounts with the estimate, measures a (smaller) height, flips the cutoff to unmount, which removes its measured size and restores the estimate, re-mounting it. That feedback loop runs entirely within passive effects and triggers "Maximum update depth exceeded" (React error #185). See: https://github.com/cybersemics/em/issues/4270.
  if (isBelowViewport || hiddenByAutofocus) {
    return null
  }

  const type = isEmpty ? 'nodeFadeIn' : isLastActionDelete ? 'nodeDissolve' : (contextAnimation ?? 'nodeFadeOut')

  return (
    <FadeTransition
      id={thoughtKey}
      // The FadeTransition is only responsible for fade in on new thought and fade out on unmount. See autofocusChanged for autofocus opacity transition during navigation.
      // Archive, delete, and uncategorize get a special dissolve animation.
      // Context view children get special disappearing text animations
      type={type}
      nodeRef={fadeThoughtRef}
      in={transitionGroupsProps.in}
      onExited={transitionGroupsProps.onExited}
      onEnter={() => setIsMounted(true)}
      onExit={() => setIsMounted(false)}
      unmountOnExit
    >
      <TreeNodePositioner
        x={x}
        y={y}
        path={path}
        width={width}
        isTableCol1={isTableCol1}
        thoughtId={thoughtId}
        contextAnimation={contextAnimation}
        isMounted={isMounted}
        style={{
          ...style,
          ...fauxCaretNodeProviderStyles,
        }}
      >
        <div
          ref={fadeThoughtRef}
          // It's possible for both the positioned faux caret and the start/end faux caret to be active at once, so hide the start/end
          // caret after a tap activates the positioned faux caret. https://github.com/cybersemics/em/pull/3757
          onClick={hideFauxCaret}
        >
          <VirtualThought
            debugIndex={testFlags.simulateDrop ? indexChild : undefined}
            depth={depth}
            childIndexNonAttribute={childIndexNonAttribute}
            dropUncle={thoughtId === cursorUncleId}
            env={env}
            indexDescendant={indexDescendant}
            isMultiColumnTable={false}
            hasNoteRow={!!treeThoughtsPositioned[index + 1]?.isNote}
            isNote={isNote}
            leaf={leaf}
            onResize={onResize}
            path={path}
            prevChildId={prevChild?.id}
            showContexts={showContexts}
            simplePath={simplePath}
            singleLineHeight={singleLineHeightWithCliff}
            // Add a bit of space after a cliff to give nested lists some breathing room.
            // Do this as padding instead of y, otherwise there will be a gap between drop targets.
            // In Table View, we need to set the cliff padding on col1 so it matches col2 padding, otherwise there will be a gap during drag-and-drop.
            // A note continues its thought's col1 cell, so the padding goes after the note instead of between the thought and its note.
            style={
              cliff < 0 || (isTableCol1 && !treeThoughtsPositioned[index + 1]?.isNote) ? cliffPaddingStyle : undefined
            }
            crossContextualKey={thoughtKey}
            cliff={cliff}
            prevCliff={treeThoughtsPositioned[index - 1]?.cliff}
            isLastVisible={isLastVisible}
            autofocus={autofocus}
            // The width available to the thought before it wraps: for a table col1 cell this is its fixed
            // width; for every other thought (including table col2 cells) the container extends to the right
            // edge, so the wrap boundary is governed by x. Passing this lets VirtualThought re-measure its
            // height when a thought enters or leaves a table column (e.g. toggling Table View), otherwise a
            // stale wrapped height leaves a blank gap below the thought.
            wrappingWidth={isTableCol1 ? width : x}
          />
        </div>
        {dragInProgress &&
          // do not render hidden cliffs
          // rough autofocus estimate
          autofocusDepth - depth < 2 && (
            <DropCliff
              cliff={cliff}
              depth={depth}
              // The drops at the end of each list after a cliff go into the contexts of the thought a note belongs to, not into its =note.
              path={isNote ? parentOf(parentOf(path)) : path}
              isTableCol2={isTableCol2}
              isLastVisible={isLastVisible}
              prevWidth={treeThoughtsPositioned[index - 1]?.width}
            />
          )}
        <span className={css({ position: 'absolute', margin: '-0.1875em 0 0 -0.05em', top: 0, left: 0 })}>
          <FauxCaret caretType='positioned' path={path} wrapperElement={fadeThoughtRef.current} />
        </span>
      </TreeNodePositioner>
    </FadeTransition>
  )
}

export default TreeNode
