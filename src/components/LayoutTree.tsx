import { isEqual } from 'lodash'
import { RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useSelector } from 'react-redux'
import { TransitionGroup } from 'react-transition-group'
import { css, cx } from '../../styled-system/css'
import Index from '../@types/IndexType'
import ThoughtId from '../@types/ThoughtId'
import { isTouch } from '../browser'
import { CONTENT_BOX_PADDING_LEFT, LongPressState } from '../constants'
import scrollCursorIntoView from '../device/scrollCursorIntoView'
import testFlags from '../e2e/testFlags'
import useClampScroll from '../hooks/useClampScroll'
import usePositionedThoughts from '../hooks/usePositionedThoughts'
import useSizeTracking from '../hooks/useSizeTracking'
import fauxCaretTreeProvider from '../recipes/fauxCaretTreeProvider'
import { hasChildren } from '../selectors/getChildren'
import linearizeTree from '../selectors/linearizeTree'
import nextSibling from '../selectors/nextSibling'
import viewportStore from '../stores/viewportStore'
import debugLog from '../util/debugLog'
import durations from '../util/durations'
import head from '../util/head'
import parentOf from '../util/parentOf'
import BulletCursorOverlay from './BulletCursorOverlay'
import HoverArrow from './HoverArrow'
import TreeNode from './TreeNode'

/** The padding-bottom of the .content element. Make sure it matches the CSS. */
const CONTENT_PADDING_BOTTOM = 153
/** Calculates the height of a single-line thought. Initially uses an estimated height, then uses the height measured from thn DOM. */
const useSingleLineHeight = (heights: Index<{ height: number; isVisible: boolean }>) => {
  const fontSize = useSelector(state => state.fontSize)
  // singleLineHeight is the measured height of a single line thought.
  // If no heights have been measured yet, use the estimated height.
  // Cache the last measured value in a ref in case heights no longer contains any single line thoughts.
  // Then do not update it again.
  const singleLineHeightPrev = useRef<number | null>(null)
  const singleLineHeight = useMemo(() => {
    // The estimatedHeight calculation is ostensibly related to the font size, line height, and padding, though the process of determination was guess-and-check. This formula appears to work across font sizes.
    // If estimatedHeight is off, then totalHeight will fluctuate as actual heights are saved (due to estimatedHeight differing from the actual single-line height).
    const estimatedHeight = fontSize * 2

    const singleLineHeightMeasured = Object.values(heights).find(
      // TODO: This does not differentiate between leaves, non-leaves, cliff thoughts, which all have different heights.
      ({ height }) => Math.abs(height - estimatedHeight) < height / 2,
    )?.height
    if (singleLineHeightMeasured) {
      singleLineHeightPrev.current = singleLineHeightMeasured
    }
    return singleLineHeightPrev.current || estimatedHeight
  }, [fontSize, heights])

  return singleLineHeight
}

/** Measure the total height of the .nav and .footer elements on render. Triggers a second render only when a height has changed. */
const useNavAndFooterHeight = () => {
  // Get the nav and footer heights for the spaceBelow calculation.
  // Nav hight changes when the breadcrumbs wrap onto multiple lines.
  // Footer height changes on font size change.
  const [navbarHeight, setNavbarHeight] = useState(0)
  const [footerHeight, setFooterHeight] = useState(0)

  // Read the footer and nav heights after every render so that the spaceBelow calculation is updated on the next render.
  // Only set state when a height has actually changed. Setting state to an unchanged value can still schedule another render while the component has other pending updates, and since this effect runs after every commit, an import that adds thoughts every few milliseconds adds one more update per commit. This setState was the call that exceeded React's nested update limit in #6491.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    const navEl = document.querySelector('[aria-label="nav"]')
    const footerEl = document.querySelector('[aria-label="footer"]')
    const navbarHeightNew = navEl?.getBoundingClientRect().height || 0
    const footerHeightNew = footerEl?.getBoundingClientRect().height || 0
    if (navbarHeightNew !== navbarHeight) setNavbarHeight(navbarHeightNew)
    if (footerHeightNew !== footerHeight) setFooterHeight(footerHeightNew)
  })

  return {
    navbarHeight,
    footerHeight,
  }
}

/** Shifts the thoughts down by the height of the open Color Picker and simultaneously scrolls down by the same amount, so that the thoughts do not appear to move but there is room above the first thought to scroll it out from under the Color Picker. Returns the number of pixels that all thoughts should be shifted down. */
const useColorPickerShift = ({
  ref,
  clampScrollTransform,
}: {
  /** The element that is shifted. Animated when the Color Picker closes near the top of the page. */
  ref: RefObject<HTMLElement | null>
  /** The transform applied by useClampScroll, which is kept while the element is animated. */
  clampScrollTransform: string
}): number => {
  // get the scroll position before the render so it can be preserved
  const scrollY = window.scrollY

  const colorPickerHeight = viewportStore.useSelector(viewport => viewport.colorPickerHeight)
  const colorPickerHeightLast = useRef(colorPickerHeight)
  const closeAnimation = useRef<Animation | null>(null)

  // When the thoughts are shifted, scroll by the same amount so that they appear to stay in the same place.
  useEffect(
    () => {
      const top = scrollY + colorPickerHeight - colorPickerHeightLast.current
      // scrollY is the position read during render, before this effect, so a scroll that happens in between is
      // overwritten. Logging it beside the target makes that visible.
      debugLog.log('scroll', () => ({
        source: 'colorPicker',
        scrollY: Math.round(scrollY),
        colorPickerHeight,
        colorPickerHeightLast: colorPickerHeightLast.current,
        top: Math.round(top),
      }))
      // Take control from any elastic return of useClampScroll before moving the viewport.
      window.dispatchEvent(new Event('em-scroll'))
      window.scrollTo({ top: Math.max(0, top) })

      // The page cannot scroll above the top, so when the Color Picker closes with less than its height scrolled, the
      // thoughts move up by the part of the shift that the scroll could not take. Slide them up instead of jumping, by
      // animating the transform from where they were. Only the compositor has to handle it. (#6057)
      // The keyframes keep the elastic and remainder offsets of useClampScroll, which the animation would otherwise override.
      closeAnimation.current?.cancel()
      closeAnimation.current =
        top < 0 && colorPickerHeight < colorPickerHeightLast.current && ref.current
          ? ref.current.animate(
              [
                { transform: `translateY(${colorPickerHeight - top}px) ${clampScrollTransform}` },
                { transform: `translateY(${colorPickerHeight}px) ${clampScrollTransform}` },
              ],
              { duration: durations.get('medium'), easing: 'ease-out' },
            )
          : null

      colorPickerHeightLast.current = colorPickerHeight
    },
    // do not trigger effect on scrollY change
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [colorPickerHeight],
  )

  return colorPickerHeight
}

/** Returns the distance from the top of the document to an element, summing offsetTop up the chain of offset parents. Unlike getBoundingClientRect, it ignores transforms, such as the Color Picker shift. */
const documentOffsetTop = (el: Element | null): number =>
  el instanceof HTMLElement ? el.offsetTop + documentOffsetTop(el.offsetParent) : 0

/** A hook that returns a ref to the content div and updates the viewport store's layoutTreeTop property on mount. */
const useLayoutTreeTop = (
  ref: RefObject<HTMLElement | null>,
  /** The amount that the layout tree is shifted down is needed to produce the correct layoutTreeTop value. See: useColorPickerShift. */
  colorPickerShift: number,
) => {
  // A layout effect, so that layoutTreeTop is set before the cursor overlay's scrollCursorIntoView effect runs on mount.
  // Child effects run before their parent's, so a passive effect here would leave layoutTreeTop at 0 for that first
  // check, and a cursor in plain view would be measured as behind the toolbar and scrolled.
  useLayoutEffect(() => {
    if (!ref.current) return
    // offsetTop alone is relative to the offset parent, which starts below the safe-area inset at the top on iOS Capacitor (#6057)
    viewportStore.update({ layoutTreeTop: documentOffsetTop(ref.current) + colorPickerShift })
  }, [ref, colorPickerShift])

  return ref
}

/** Lays out thoughts as DOM siblings with manual x,y positioning. */
const LayoutTree = () => {
  const editing = useSelector(state => state.isKeyboardOpen)
  const { heights, widths, setSize, removeWidth } = useSizeTracking()
  const treeThoughts = useSelector(linearizeTree, isEqual)
  const fontSize = useSelector(state => state.fontSize)
  const dragInProgress = useSelector(state => state.longPress === LongPressState.DragInProgress)
  const ref = useRef<HTMLDivElement>(null)
  const indentDepth = useSelector(state =>
    state.cursor && state.cursor.length > 2
      ? // when the cursor is on a leaf, the indention level should not change
        state.cursor.length - (hasChildren(state, head(state.cursor)) ? 2 : 3)
      : 0,
  )

  // Width of thought bullet, using the default from Bullet.tsx
  const [bulletWidth, setBulletWidth] = useState(fontSize * 1.25)
  // Distance from toolbar to the first visible thought
  const [layoutTop, setLayoutTop] = useState(0)

  // set the bullet width only during drag or when simulateDrop is true
  useLayoutEffect(() => {
    if (dragInProgress || testFlags.simulateDrop) {
      const bullet = ref.current?.querySelector('[aria-label=bullet]')
      if (bullet) setBulletWidth(bullet?.getBoundingClientRect().width)

      setLayoutTop(ref.current?.getBoundingClientRect().top ?? 0)
    }
  }, [dragInProgress, ref])

  const singleLineHeight = useSingleLineHeight(heights)

  // cursor depth, taking into account that a leaf cursor has the same autofocus depth as its parent
  const autofocusDepth = useSelector(state => {
    // only set during drag-and-drop to avoid re-renders
    if (
      (state.longPress !== LongPressState.DragInProgress && !testFlags.simulateDrag && !testFlags.simulateDrop) ||
      !state.cursor
    )
      return 0
    const isCursorLeaf = !hasChildren(state, head(state.cursor))
    return state.cursor.length + (isCursorLeaf ? -1 : 0)
  })

  // first uncle of the cursor used for DropUncle
  const cursorUncleId = useSelector(state => {
    // only set during drag-and-drop to avoid re-renders
    if (
      (state.longPress !== LongPressState.DragInProgress && !testFlags.simulateDrag && !testFlags.simulateDrop) ||
      !state.cursor
    )
      return null
    const isCursorLeaf = !hasChildren(state, head(state.cursor))
    const cursorParentId = state.cursor[state.cursor.length - (isCursorLeaf ? 3 : 2)] as ThoughtId | null
    return (cursorParentId && nextSibling(state, cursorParentId)?.id) || null
  })

  const viewportHeight = viewportStore.useSelector(viewport => viewport.innerHeight)

  const {
    // Hidden layout height above the cursor, used to extend the virtualization boundary.
    spaceAbove,

    // Sum all the heights to get the total height of the containing div.
    // Use estimated single-line height for the thoughts that do not have heights yet.
    // Exclude hidden thoughts below the cursor to reduce empty scroll space.
    totalHeight,
  } = treeThoughts.reduce(
    (accum, node) => {
      const heightNext =
        node.key in heights
          ? heights[node.key].isVisible || !node.belowCursor
            ? heights[node.key].height
            : 0
          : singleLineHeight
      return {
        totalHeight: accum.totalHeight + heightNext,
        spaceAbove:
          accum.spaceAbove + (heights[node.key] && !heights[node.key].isVisible && !node.belowCursor ? heightNext : 0),
      }
    },
    {
      totalHeight: 0,
      spaceAbove: 0,
    },
  )

  // Offset the virtualization boundary by hidden space above the cursor and five additional thoughts below the
  // viewport. TreeNode combines this stable offset with scrollTop so that LayoutTree does not rerender on scroll.
  const viewportBottomOffset = spaceAbove + singleLineHeight * 5

  const { footerHeight, navbarHeight } = useNavAndFooterHeight()
  const navAndFooterHeight = navbarHeight + footerHeight

  // memoize the cliff padding style to avoid passing a fresh object reference as prop to TreeNode and forcing a re-render
  const cliffPadding = fontSize / 4
  const cliffPaddingStyle = useMemo(() => ({ paddingBottom: cliffPadding }), [cliffPadding])

  const { indentCursorAncestorTables, treeThoughtsPositioned, hoverArrowVisibility } = usePositionedThoughts(
    treeThoughts,
    {
      maxVisibleY: viewportHeight - (layoutTop + navbarHeight),
      singleLineHeight,
      heights,
      widths,
    },
  )

  // The top and bottom of the visible (autofocus show/dim) thoughts, used to clamp scrolling.
  // treeThoughtsPositioned also contains hidden thoughts, so its first and last nodes cannot be used directly.
  // The top is always the first visible thought's y, since y never decreases from one thought to the next.
  // The bottom is not always the last visible thought's bottom: a table col1 thought does not advance y, so if it is taller than its col2, it extends below the thoughts that follow it. Take the max bottom across all visible thoughts instead.
  const visibleThoughtExtrema = useMemo(
    () =>
      treeThoughtsPositioned.reduce<{ top: number; bottom: number } | null>((accum, thought) => {
        if (thought.autofocus !== 'show' && thought.autofocus !== 'dim') return accum
        const bottom = thought.y + thought.height
        return !accum
          ? { top: thought.y, bottom }
          : {
              top: Math.min(accum.top, thought.y),
              bottom: Math.max(accum.bottom, bottom),
            }
      }, null),
    [treeThoughtsPositioned],
  )

  // compare between state.cursor and the position of the thought
  const cursorThoughtPositionedIndex = treeThoughtsPositioned.findIndex(thought => thought.isCursor)
  const cursorThoughtPositioned = treeThoughtsPositioned[cursorThoughtPositionedIndex]
  // The indentDepth multipicand (0.9) causes the horizontal counter-indentation to fall short of the actual indentation, causing a progressive shifting right as the user navigates deeper. This provides an additional cue for the user's depth, which is helpful when autofocus obscures the actual depth, but it must stay small otherwise the thought width becomes too small.
  // The indentCursorAncestorTables multipicand (0.5) is smaller, since animating over by the entire width of column 1 is too abrupt.
  const indent = indentDepth * 0.9 + indentCursorAncestorTables / fontSize

  const scrollStyle = useClampScroll({
    ref,
    viewportHeight,
    visibleTop: visibleThoughtExtrema?.top,
    visibleBottom: visibleThoughtExtrema?.bottom,
  })
  const colorPickerHeight = useColorPickerShift({ ref, clampScrollTransform: scrollStyle.transform })

  /** The space added below the last rendered thought and the breadcrumbs/footer. This is calculated such that there is a total of one viewport of height between the last rendered thought and the bottom of the document. This ensures that when the keyboard is closed, the scroll position will not change. If the caret is on a thought at the top edge of the screen when the keyboard is closed, then the document will shrink by the height of the virtual keyboard. The scroll position will only be forced to change if the document height is less than window.scrollY + window.innerHeight. */
  // Subtract singleLineHeight since we can assume that the last rendered thought is within the viewport. (It would be more accurate to use its exact rendered height, but it just means that there may be slightly more space at the bottom, which is not a problem. The scroll position is only forced to change when there is not enough space.)
  const spaceBelow = viewportHeight - navAndFooterHeight - CONTENT_PADDING_BOTTOM - singleLineHeight

  useLayoutTreeTop(ref, colorPickerHeight)

  // Scroll the cursor out from under the Color Picker when it opens. useScrollCursorIntoView does not, since opening the
  // Color Picker changes neither the y nor the height of the cursor. The open Color Picker is part of the toolbar, so
  // scrollCursorIntoView already clears it. This effect is declared after useColorPickerShift and useLayoutTreeTop so that it
  // runs after the thoughts have been shifted down to make room for the Color Picker and layoutTreeTop includes the shift.
  // The cursor is kept two lines below the Color Picker, so that a thought just below it is moved down as well, rather
  // than being left touching it.
  // The scroll waits two frames, until the counter-scroll in useColorPickerShift has been painted. WebKit applies a scroll on a
  // separate thread, and a smooth scroll requested in the same frame as an instant one jumps straight to its target
  // instead of animating.
  useEffect(
    () => {
      if (colorPickerHeight === 0 || !cursorThoughtPositioned) return
      const { y, height } = cursorThoughtPositioned
      const frameRef = { current: 0 }
      frameRef.current = requestAnimationFrame(() => {
        frameRef.current = requestAnimationFrame(() =>
          scrollCursorIntoView(y, height, { marginAbove: singleLineHeight * 2 }),
        )
      })
      return () => cancelAnimationFrame(frameRef.current)
    },
    // only scroll when the Color Picker opens, not every time the cursor moves while it is open
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [colorPickerHeight],
  )

  const treeThoughtsMemoized = useMemo(
    () =>
      treeThoughtsPositioned.map(thought => ({
        ...thought,
        style: {
          ...thought.style,
          // Ensure that transforming the thought's position by its indent level cannot push it off-screen.
          // The extra 17px is to make sure it doesn't get cut off under the scrollbar
          maxWidth: `calc(${window.innerWidth > 560 ? '90' : '100'}vw - ${CONTENT_BOX_PADDING_LEFT + thought.x}px - ${1.5 - indent}em)`,
        },
      })),
    [indent, treeThoughtsPositioned],
  )

  return (
    <div
      className={cx(
        css({
          marginTop: '0.501rem',
        }),
        fauxCaretTreeProvider(indent),
      )}
      style={{ transform: `translateY(${colorPickerHeight}px) ${scrollStyle.transform}` }}
      ref={ref}
    >
      <HoverArrow
        // Calculate the position of the arrow relative to the bottom of the container.
        bottom={totalHeight + spaceBelow - viewportHeight + navAndFooterHeight}
        hoverArrowVisibility={hoverArrowVisibility}
      />
      <div
        className={css({ transition: `transform {durations.layoutSlowShift} ease-out` })}
        style={{
          // Set a container height that fits all thoughts.
          // Otherwise scrolling down quickly will bottom out as virtualized thoughts are re-rendered and the document height is built back up.
          height: totalHeight + spaceBelow,
          // Use translateX instead of marginLeft to prevent multiline thoughts from continuously recalculating layout as their width changes during the transition.
          transform: `translateX(${1.5 - indent}em`,
          // Add a negative marginRight equal to translateX to ensure the thought takes up the full width.
          // Not animated for a more stable visual experience.
          marginRight: `${-indent + (isTouch ? 2 : -1)}em`,
        }}
      >
        {cursorThoughtPositioned && (
          <BulletCursorOverlay
            isTableCol1={cursorThoughtPositioned.isTableCol1}
            path={cursorThoughtPositioned.path}
            simplePath={cursorThoughtPositioned.simplePath}
            height={cursorThoughtPositioned.height}
            x={cursorThoughtPositioned.x}
            y={cursorThoughtPositioned.y}
            showContexts={cursorThoughtPositioned.showContexts}
            width={cursorThoughtPositioned.width}
            parentId={head(parentOf(cursorThoughtPositioned.path))}
          />
        )}
        <TransitionGroup>
          {treeThoughtsMemoized.map((thought, index) => (
            <TreeNode
              {...thought}
              index={index}
              // Strictly false: an unmeasured thought has no heights entry, and must still render so it can be measured.
              measuredHidden={heights[thought.key]?.isVisible === false}
              // Pass unique key for the component
              key={thought.key}
              // Pass the thought key as a thoughtKey and not key property as it will conflict with React's key
              thoughtKey={thought.key}
              editing={editing || false}
              {...{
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
              }}
            />
          ))}
        </TransitionGroup>
      </div>
    </div>
  )
}

export default LayoutTree
