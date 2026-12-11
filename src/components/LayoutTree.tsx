import { isEqual } from 'lodash'
import { RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useSelector } from 'react-redux'
import { TransitionGroup } from 'react-transition-group'
import { css, cx } from '../../styled-system/css'
import Index from '../@types/IndexType'
import ThoughtId from '../@types/ThoughtId'
import { isTouch } from '../browser'
import { CONTENT_BOX_PADDING_LEFT, LongPressState } from '../constants'
import testFlags from '../e2e/testFlags'
import usePositionedThoughts from '../hooks/usePositionedThoughts'
import useSizeTracking from '../hooks/useSizeTracking'
import fauxCaretTreeProvider from '../recipes/fauxCaretTreeProvider'
import { hasChildren } from '../selectors/getChildren'
import linearizeTree from '../selectors/linearizeTree'
import nextSibling from '../selectors/nextSibling'
import fontSizeAnchorStore from '../stores/fontSizeAnchorStore'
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

/** When navigating deep within the hierarchy, many ancestors and siblings of ancestors are hidden, resulting in a large blank space above the cursor. If the user scrolls up, the entire screen will be blank. To avoid this, crop the space above and simultaneously scroll up by the same amount so that the thoughts do not appear to move (relative to the viewport), but the empty space above is eliminated. Returns the number of pixels that all thoughts should be shifted off. */
const useAutocrop = (
  spaceAbove: number,
  /** The amount that useFontSizeAnchor scrolled in the current commit. */
  anchorScroll: RefObject<number>,
): number => {
  // get the scroll position before the render so it can be preserved
  const scrollY = window.scrollY

  const viewportHeight = viewportStore.useSelector(viewport => viewport.innerHeight)

  // extend spaceAbove to be at least the height of the viewport so that there is room to scroll up
  const spaceAboveExtended = Math.max(spaceAbove, viewportHeight)

  // add a full viewport height's space above to ensure that there is room to scroll by the same amount as spaceAbove
  const autocrop = -spaceAboveExtended + viewportHeight

  const autocropLast = useRef(autocrop)

  // When the thoughts are shifted, scroll by the same amount so that they appear to stay in the same place.
  // Track the shift itself rather than spaceAboveExtended, which also changes with the viewport height, e.g. on rotation (#3990).
  useEffect(
    () => {
      // scrollY is the position read during render, before this effect, so a scroll that happens in between is
      // overwritten. Logging it beside the target makes that visible. The font size anchor scrolls in between, in the
      // layout effects of the same commit, so its scroll is added back.
      const top = scrollY + anchorScroll.current + autocrop - autocropLast.current
      debugLog.log('scroll', () => ({
        source: 'autocrop',
        scrollY: Math.round(scrollY),
        anchorScroll: Math.round(anchorScroll.current),
        autocrop,
        autocropLast: autocropLast.current,
        top: Math.round(top),
      }))
      window.scrollTo({ top })
      autocropLast.current = autocrop
    },
    // do not trigger effect on scrollY change
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [autocrop],
  )

  return autocrop
}

/** The longest that a font size change is taken to still be laying out, in ms. The layout settles within a few frames. */
const FONT_SIZE_LAYOUT_TIMEOUT = 500

/** A font size change that is still being laid out. See: useFontSizeAnchor. */
interface FontSizeHold {
  /** What is held still in the viewport. */
  anchor: 'cursor' | 'footer'
  /** The time at which the hold ends, whether or not the layout has settled. */
  until: number
  /** The scroll position that the last commit left the page at. */
  scrollY: number
}

/** Holds the viewport still while a font size change lays the thoughts out again. Every thought changes height, which moves the cursor and everything below it. Each time the layout moves the cursor, the page is scrolled by the same amount, so that the cursor stays where it is on the screen and nothing below it, such as the footer, drifts into view (#6273). When the footer's font size buttons made the change, the footer is held instead, so that the buttons stay under the pointer (#1152). Without a cursor the scroll position is left alone. */
const useFontSizeAnchor = ({
  tree,
  cursorY,
  footerY,
  autocrop,
  anchorScroll,
  thoughtsRef,
}: {
  /** The thoughts that are laid out. A change to them ends the hold, since the layout then moves for another reason. Compared by reference. */
  tree: unknown
  /** The y position of the cursor thought within the layout, if there is a cursor. */
  cursorY: number | undefined
  /** The y position of the footer, measured from the top of the layout. */
  footerY: number
  /** The amount that the layout is shifted up. See: useAutocrop. */
  autocrop: number
  /** Set to the amount scrolled in the current commit, for useAutocrop to keep. */
  anchorScroll: RefObject<number>
  /** The element that contains the thoughts. */
  thoughtsRef: RefObject<HTMLElement | null>
}) => {
  const fontSize = useSelector(state => state.fontSize)

  // Get the scroll position before the render, as useAutocrop does. Once the render is committed, the browser has
  // already moved a scroll position that a shorter document no longer reaches, e.g. at the bottom of the page when the
  // font size is decreased, and scrolling from there would count that part of the change twice.
  const scrollY = window.scrollY

  const last = useRef<{
    fontSize: number
    tree: unknown
    cursorY: number | undefined
    footerY: number
    autocrop: number
    hold: FontSizeHold | null
  }>({ fontSize, tree, cursorY, footerY, autocrop, hold: null })

  // Runs on every commit, since a font size change is laid out over several: the thoughts are measured at the new size
  // a frame after it is applied, and the footer after that.
  // A layout effect, so that the scroll is painted together with the layout that it answers, and so that the cursor
  // overlay's passive effect then finds the cursor where it was, rather than scrolling to it.
  useLayoutEffect(() => {
    const { current: prev } = last
    const fontSizeChanged = fontSize !== prev.fontSize

    // The footer's font size buttons name the footer as the anchor of the change they make. Take it, and leave the
    // cursor as the anchor of the next change.
    const started: FontSizeHold | null = fontSizeChanged
      ? { anchor: fontSizeAnchorStore.getState(), until: performance.now() + FONT_SIZE_LAYOUT_TIMEOUT, scrollY }
      : prev.hold
    if (fontSizeChanged) {
      fontSizeAnchorStore.update('cursor')
    }

    // Let go as soon as the layout can move for another reason, or something else moves the page: the thoughts or the
    // cursor change, the user scrolls, or the cursor is scrolled into view.
    const hold =
      started && performance.now() < started.until && tree === prev.tree && Math.abs(scrollY - started.scrollY) < 1
        ? started
        : null

    // The footer does not move with the autocrop, whose own scroll would otherwise carry it away.
    const [y, yPrev] =
      hold?.anchor === 'footer' ? [footerY - autocrop, prev.footerY - prev.autocrop] : [cursorY, prev.cursorY]
    const delta = hold && y !== undefined && yPrev !== undefined ? y - yPrev : 0

    if (delta !== 0) {
      debugLog.log('scroll', () => ({
        source: 'fontSize',
        anchor: hold?.anchor,
        scrollY: Math.round(scrollY),
        top: Math.round(scrollY + delta),
      }))
      window.scrollTo({ top: scrollY + delta })

      // The scroll is instant, while the thoughts take layoutNodeAnimation to move to their new positions, so they
      // would jump by the amount scrolled and then slide back. Start them from where they were on the screen instead,
      // so that the anchor stays put and the thoughts around it glide into place.
      const duration = durations.get('layoutNodeAnimation')
      const thoughts = thoughtsRef.current
      if (duration > 0 && thoughts) {
        const glide = thoughts.animate([{ translate: `0 ${delta}px` }, { translate: '0 0' }], {
          duration,
          easing: 'ease-out',
        })
        // An animation started from script takes the time of the last frame, while the thoughts' top transitions start
        // in the next frame, when they are first rendered. The glide would run a frame ahead of them, and the anchor
        // would dip by a few pixels and come back. Hold the glide at its first keyframe until that frame instead.
        glide.pause()
        requestAnimationFrame(() => {
          glide.startTime = document.timeline.currentTime
        })
      }
    }

    anchorScroll.current = delta
    last.current = {
      fontSize,
      tree,
      cursorY,
      footerY,
      autocrop,
      // useAutocrop scrolls by the change in autocrop after this effect
      hold: hold && { ...hold, scrollY: scrollY + delta + autocrop - prev.autocrop },
    }
  })
}

/** A hook that returns a ref to the content div and updates the viewport store's layoutTreeTop property on mount. */
const useLayoutTreeTop = (
  ref: RefObject<HTMLElement | null>,
  /** The amount that the layout tree is shifted up is needed to produce the correct layoutTreeTop value. See: useAutocrop. */
  autocrop: number,
) => {
  // A layout effect, so that layoutTreeTop is set before the cursor overlay's scrollCursorIntoView effect runs on mount.
  // Child effects run before their parent's, so a passive effect here would leave layoutTreeTop at 0 for that first
  // check, and a cursor in plain view would be measured as behind the toolbar and scrolled.
  useLayoutEffect(() => {
    if (!ref.current) return
    viewportStore.update({ layoutTreeTop: (ref.current?.offsetTop || 0) + autocrop })
  }, [ref, autocrop])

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
    // the total amount of space above the first visible thought that will be cropped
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

  // compare between state.cursor and the position of the thought
  const cursorThoughtPositionedIndex = treeThoughtsPositioned.findIndex(thought => thought.isCursor)
  const cursorThoughtPositioned = treeThoughtsPositioned[cursorThoughtPositionedIndex]

  // The indentDepth multipicand (0.9) causes the horizontal counter-indentation to fall short of the actual indentation, causing a progressive shifting right as the user navigates deeper. This provides an additional cue for the user's depth, which is helpful when autofocus obscures the actual depth, but it must stay small otherwise the thought width becomes too small.
  // The indentCursorAncestorTables multipicand (0.5) is smaller, since animating over by the entire width of column 1 is too abrupt.
  // (The same multiplicand is applied to the vertical translation that crops hidden thoughts above the cursor.)
  const indent = indentDepth * 0.9 + indentCursorAncestorTables / fontSize

  const anchorScroll = useRef(0)
  const thoughtsRef = useRef<HTMLDivElement>(null)
  const autocrop = useAutocrop(spaceAbove, anchorScroll)

  /** The space added below the last rendered thought and the breadcrumbs/footer. This is calculated such that there is a total of one viewport of height between the last rendered thought and the bottom of the document. This ensures that when the keyboard is closed, the scroll position will not change. If the caret is on a thought at the top edge of the screen when the keyboard is closed, then the document will shrink by the height of the virtual keyboard. The scroll position will only be forced to change if the document height is less than window.scrollY + window.innerHeight. */
  // Subtract singleLineHeight since we can assume that the last rendered thought is within the viewport. (It would be more accurate to use its exact rendered height, but it just means that there may be slightly more space at the bottom, which is not a problem. The scroll position is only forced to change when there is not enough space.)
  const spaceBelow = viewportHeight - navAndFooterHeight - CONTENT_PADDING_BOTTOM - singleLineHeight

  useFontSizeAnchor({
    tree: treeThoughts,
    cursorY: cursorThoughtPositioned?.y,
    footerY: totalHeight + spaceBelow,
    autocrop,
    anchorScroll,
    thoughtsRef,
  })

  useLayoutTreeTop(ref, autocrop)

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
      style={{ transform: `translateY(${autocrop}px)` }}
      ref={ref}
    >
      <HoverArrow
        // Calculate the position of the arrow relative to the bottom of the container.
        bottom={totalHeight + spaceBelow - viewportHeight + navAndFooterHeight}
        hoverArrowVisibility={hoverArrowVisibility}
      />
      <div
        ref={thoughtsRef}
        className={css({ transition: `transform {durations.layoutSlowShift} ease-out` })}
        style={{
          // Set a container height that fits all thoughts.
          // Otherwise scrolling down quickly will bottom out as virtualized thoughts are re-rendered and the document height is built back up.
          height: totalHeight + spaceBelow,
          // Use translateX instead of marginLeft to prevent multiline thoughts from continuously recalculating layout as their width changes during the transition.
          // Instead of using spaceAbove, we use -min(spaceAbove, c) + c, where c is the number of pixels of hidden thoughts above the cursor before cropping kicks in.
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
