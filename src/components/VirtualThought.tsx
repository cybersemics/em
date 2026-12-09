import { isEqual } from 'lodash'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useSelector } from 'react-redux'
import Autofocus from '../@types/Autofocus'
import LazyEnv from '../@types/LazyEnv'
import Path from '../@types/Path'
import SimplePath from '../@types/SimplePath'
import State from '../@types/State'
import ThoughtId from '../@types/ThoughtId'
import { getAutoscrollPadding } from '../device/preventAutoscroll'
import useDelayedAutofocus from '../hooks/useDelayedAutofocus'
import useFreshCallback from '../hooks/useFreshCallback'
import useLayoutAnimationFrameEffect from '../hooks/useLayoutAnimationFrameEffect'
import useSelectorEffect from '../hooks/useSelectorEffect'
import { hasChildren } from '../selectors/getChildren'
import getStyle from '../selectors/getStyle'
import getThoughtById from '../selectors/getThoughtById'
import isContextViewActive from '../selectors/isContextViewActive'
import noteValue from '../selectors/noteValue'
import editingValueStore from '../stores/editingValueStore'
import viewportStore, { ViewportState } from '../stores/viewportStore'
import durations from '../util/durations'
import equalPath from '../util/equalPath'
import head from '../util/head'
import parentOf from '../util/parentOf'
import DropChild from './DropChild'
import DropUncle from './DropUncle'
import Subthought from './Subthought'

export type OnResizeParams = {
  /** The real, measured height of the thought after a render. Set to null on unmount. */
  height: number | null
  // width may not be defined since it is measured from the ref's .editable
  width?: number | null
  id: ThoughtId
  /** Used by the LayoutTree to crop hidden thoughts below the cursor without disrupting the autofocus animation when parents fade in. */
  isVisible: boolean
  /** A key that uniquely identifies the thought across context views. */
  key: string
}

/** A resize handler that should be called whenever a thought's height has changed. */
export type OnResize = (args: OnResizeParams) => void

/** Store the cliff in the size object so that it can be referenced in treeThoughtsPositioned in subsequent passes
 * to determine whether the reported size is stable or whether it includes a cliff that will be removed imminently (#3243). */
export type SetSize = (args: OnResizeParams & { cliff: number }) => void

/** Selects whether the context view is active for this thought. */
const selectShowContexts = (path: SimplePath) => (state: State) => isContextViewActive(state, path)

/** Selects the cursor from the state. */
const selectCursor = (state: State) => state.cursor

/** Renders a thought if it is not hidden by autofocus, otherwise renders a fixed height shim. */
const VirtualThought = ({
  debugIndex,
  depth,
  childIndexNonAttribute,
  dropUncle,
  env,
  indexDescendant,
  isMultiColumnTable,
  hasNoteRow,
  isNote,
  leaf,
  onResize,
  path,
  prevChildId,
  showContexts,
  simplePath,
  singleLineHeight,
  style,
  crossContextualKey,
  cliff,
  prevCliff,
  isLastVisible,
  autofocus,
  moveStyle,
  wrappingWidth,
}: {
  // contextChain is needed to uniquely identify thoughts across context views
  debugIndex?: number
  depth: number
  childIndexNonAttribute: number
  dropUncle?: boolean
  env?: LazyEnv
  indexDescendant: number
  isMultiColumnTable?: boolean
  /** True if the thought's literal note is the next row, which draws the thought's DropChild instead. */
  hasNoteRow?: boolean
  isNote?: boolean
  leaf: boolean
  path: Path
  prevChildId?: ThoughtId
  onResize?: OnResize
  showContexts?: boolean
  simplePath: SimplePath
  singleLineHeight: number
  style?: React.CSSProperties
  /** A key that uniquely identifies the thought across context views. */
  crossContextualKey: string
  cliff?: number
  prevCliff?: number
  isLastVisible?: boolean
  autofocus: Autofocus
  /** Optional animation styles for moveThought animations. Applied to a child wrapper so height measurement is unaffected. */
  moveStyle?: React.CSSProperties
  /** The horizontal width available to the thought before it wraps. Changes when the thought enters or leaves a table column (e.g. toggling Table View), so it is used to trigger a height re-measurement. Otherwise the stale wrapped height leaves a blank gap below the thought. */
  wrappingWidth?: number
}) => {
  // TODO: Why re-render the thought when its height changes? This information should be passively passed up to LayoutTree.
  const [height, setHeight] = useState<number | null>(singleLineHeight)
  const id = head(simplePath)
  const isEditing = useSelector(state => equalPath(state.cursor, simplePath))
  const editingValue = editingValueStore.useSelector(state => (isEditing ? state : null))
  const isContextViewActive = useSelector(selectShowContexts(simplePath))
  const cursorLeaf = useSelector(state => !!state.cursor && !hasChildren(state, head(state.cursor)))
  const cursorDepth = useSelector(state => (state.cursor ? state.cursor.length : 0))
  const fontSize = useSelector(state => state.fontSize)
  const note = useSelector(state => noteValue(state, simplePath))
  const ref = useRef<HTMLDivElement>(null)

  /***************************
   * VirtualThought properties
   ***************************/

  // Hidden thoughts can be removed completely as long as the container preserves its height (to avoid breaking the scroll position).
  // Wait until the fade out animation has completed before removing.
  // Only shim 'hide', not 'hide-parent', thoughts, otherwise hidden parents snap in instead of fading in when moving up the tree.
  const isVisible = autofocus === 'show' || autofocus === 'dim'
  const shimHiddenThought = useDelayedAutofocus(autofocus, {
    delay: durations.get('layoutSlowShift'),
    selector: autofocusNew => autofocus === 'hide' && autofocusNew === 'hide' && !!height,
  })

  // console.info('<VirtualThought>', prettyPath(childPath))
  // useWhyDidYouUpdate('<VirtualThought> ' + prettyPath(state, childPath), {
  //   child,
  //   depth,
  //   env,
  //   index,
  //   isHeader,
  //   isMultiColumnTable,
  //   path,
  //   prevChildId,
  //   shimHiddenThought
  //   showContexts,
  //   // hooks
  //   childPathUnstable,
  //   childPath,
  // })

  const updateSize = useCallback(() => {
    if (!ref.current) return

    // preventAutoscroll temporarily inflates the editable's padding to trick the browser out of autoscrolling.
    // Subtract that padding so the measured height reflects the thought's true height even while the autoscroll
    // window is open. Otherwise a height change that occurs during the window — e.g. a note added to this thought
    // by Swap Note on touch devices — would be recorded with an inflated height or skipped entirely, leaving the
    // next thought overlapping the note. (#4279)
    const editable = ref.current.querySelector(`[data-editable]`)
    const autoscrollPadding = getAutoscrollPadding(editable as HTMLElement | null)

    // Need to grab max height between .thought and .thought-annotation since the annotation height might be bigger (due to wrapping link icon).
    const heightNew = Math.max(
      ref.current.getBoundingClientRect().height - autoscrollPadding,
      ref.current.querySelector('[aria-label="thought-annotation"]')?.getBoundingClientRect().height || 0,
    )
    const widthNew = editable?.getBoundingClientRect().width

    // Get the updated autofocus, otherwise isVisible will be stale.
    // Using the local autofocus and adding it as a dependency works when clicking on the cursor's parent but not when activating cursorBack from the keyboad for some reason.
    const isVisibleNew = autofocus === 'show' || autofocus === 'dim'

    setHeight(heightNew)
    onResize?.({
      height: heightNew,
      width: widthNew,
      id,
      isVisible: isVisibleNew,
      key: crossContextualKey,
    })
  }, [crossContextualKey, onResize, id, autofocus])

  // Recalculate height when anything changes that could indirectly affect the height of the thought. (Height observers are slow.)
  // Autofocus changes when the cursor changes depth or moves between a leaf and non-leaf. This changes the left margin and can cause thoughts to wrap or unwrap.
  useLayoutAnimationFrameEffect(updateSize, [
    cursorDepth,
    cursorLeaf,
    fontSize,
    isVisible,
    leaf,
    note,
    simplePath,
    style,
    isContextViewActive,
    editingValue,
    wrappingWidth,
  ])

  // Recalculate height on cursor change since indentation can change line wrapping
  // shimHiddenThought will re-render as needed.
  useSelectorEffect(updateSize, selectCursor, isEqual)

  const selectStyle = useCallback((state: State) => getStyle(state, head(simplePath)), [simplePath])
  // Recalculate height on =style change, since styles such as font size can affect thought height.
  // Must wait one render since getStyle updates as soon as =style has loaded in the Redux store but before it has been applied to the DOM.
  useSelectorEffect(updateSize, selectStyle, isEqual)

  const selectInnerWidth = useCallback((state: ViewportState) => state.innerWidth, [])
  // Recalculate height when the screen is resized
  viewportStore.useSelectorEffect(updateSize, selectInnerWidth)

  // Recalculate height after thought value changes.
  // Otherwise, the hight is not recalculated after splitThought.
  // TODO: useLayoutEffect does not work for some reason, causing the thought to briefly render at the incorrect height.
  const value = useSelector(state => {
    const thoughtId = head(simplePath)
    return thoughtId ? getThoughtById(state, thoughtId)?.value : null
  })
  useEffect(() => {
    updateSize()
  }, [updateSize, value])

  // trigger onResize with null on unmount to allow subscribers to clean up
  // onResize is not stable for the life of the component: TreeNode memoizes it on cliff, which changes whenever the
  // thought's position in the tree changes. Listing it as a dependency would run the cleanup on every such change,
  // momentarily dropping the thought's tracked size while it is still mounted. useFreshCallback keeps the reference
  // stable so the cleanup is only run on unmount, while still calling the latest onResize.
  const releaseSize = useFreshCallback(
    () => onResize?.({ height: null, width: null, id: id, isVisible: true, key: crossContextualKey }),
    [crossContextualKey, onResize, id],
  )
  useEffect(() => releaseSize, [releaseSize])

  return (
    <div
      ref={ref}
      style={{
        // Fix the height of the container to the last measured height to ensure that there is no layout shift when the Thought is removed from the DOM.
        // Must include DropChild, or it will shift when the cursor moves.
        height: shimHiddenThought && height != null ? height : undefined,
      }}
    >
      {
        /* Since no drop target is rendered when thoughts are hidden/shimmed, we need to create a drop target after a hidden parent.
               e.g. Below, a is hidden and all of b's siblings are hidden, but we still want to be able to drop before e. Therefore we must insert DropUncle when e would not be rendered.
                 - a
                  - b
                    - c [cursor]
                      - x
                    - d
                  - e
             */
        !isVisible && dropUncle && <DropUncle depth={depth} path={path} simplePath={simplePath} cliff={prevCliff} />
      }

      {!shimHiddenThought && (
        <Subthought
          autofocus={autofocus}
          debugIndex={debugIndex}
          childIndexNonAttribute={childIndexNonAttribute}
          depth={depth + 1}
          dropUncle={dropUncle}
          env={env}
          indexDescendant={indexDescendant}
          isMultiColumnTable={isMultiColumnTable}
          isNote={isNote}
          leaf={leaf}
          updateSize={updateSize}
          path={path}
          prevChildId={prevChildId}
          showContexts={showContexts}
          simplePath={simplePath}
          style={style}
        />
      )}

      {/* A note cannot be dropped into, as on main, where a note is not a thought (#5491). */}
      {/* A note is never dropped into. Its row draws the DropChild of the thought it belongs to, below the note, where
          that thought's DropChild is on main, which draws the note inside the thought's row (#5491). */}
      {isVisible && !hasNoteRow && (
        <DropChild
          depth={depth}
          // In context view, we need to pass the source simplePath in order to add dragged thoughts to the correct lexeme instance.
          // For example, when dropping a thought onto a/m~/b, drop should be triggered with the props of m/b.
          // TODO: DragAndDropSubthoughts should be able to handle this.
          path={isNote ? parentOf(parentOf(path)) : path}
          simplePath={isNote ? parentOf(parentOf(simplePath)) : simplePath}
          cliff={cliff}
          isLastVisible={isLastVisible}
        />
      )}
    </div>
  )
}

type VirtualThoughtPropsKeys = keyof typeof VirtualThought

const VirtualThoughtMemo = React.memo(VirtualThought, (prevProps, nextProps) => {
  let isEqual = true

  for (const key in prevProps) {
    if (key === 'path' || key === 'simplePath') {
      isEqual = equalPath(prevProps[key], nextProps[key])
      if (!isEqual) break
    } else if (prevProps[key as VirtualThoughtPropsKeys] !== nextProps[key as VirtualThoughtPropsKeys]) {
      isEqual = false
      break
    }
  }

  return isEqual
})

VirtualThoughtMemo.displayName = 'VirtualThought'

export default VirtualThoughtMemo
