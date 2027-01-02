import { useLayoutEffect, useMemo, useState } from 'react'
import { useSelector } from 'react-redux'
import Index from '../@types/IndexType'
import ThoughtId from '../@types/ThoughtId'
import TreeThought from '../@types/TreeThought'
import TreeThoughtPositioned from '../@types/TreeThoughtPositioned'
import { CONTENT_BOX_PADDING_LEFT, HOME_TOKEN, LongPressState } from '../constants'
import testFlags from '../e2e/testFlags'
import scrollTopStore from '../stores/scrollTopStore'
import viewportStore from '../stores/viewportStore'
import head from '../util/head'
import parentOf from '../util/parentOf'
import useSortedContext from './useSortedContext'

/** Calculates the x,y position of each thought, from top to bottom. Initially renders each thought with y based on estimated height, then re-renders each thought after the actual heights are measured in the DOM. Returns a list of TreeThoughtPositioned, which extends TreeThought with x,y and width,height. */
const usePositionedThoughts = (
  treeThoughts: TreeThought[],
  {
    maxVisibleY,
    singleLineHeight,
    heights,
    widths,
  }: {
    maxVisibleY: number
    singleLineHeight: number
    heights: Index<{ height: number; isVisible: boolean; cliff?: number }>
    /** Measured thought widths, keyed like heights. Used to size table col1. */
    widths: Index<number>
  },
): {
  indentCursorAncestorTables: number
  treeThoughtsPositioned: TreeThoughtPositioned[]
  hoverArrowVisibility: 'above' | 'below' | null
} => {
  // Height of toolbar element
  const [toolbarHeight, setToolbarHeight] = useState(0)
  const dragInProgress = useSelector(state => state.longPress === LongPressState.DragInProgress)

  const fontSize = useSelector(state => state.fontSize)
  const cliffPadding = fontSize / 4

  // Available screen width, used to cap table col1 widths so that col1 and col2 share the available
  // horizontal space instead of a long col1 consuming it all and pushing col2 off the right edge.
  const innerWidth = viewportStore.useSelector(state => state.innerWidth)

  // set the bullet width only during drag or when simulateDrop is true
  useLayoutEffect(() => {
    if (dragInProgress || testFlags.simulateDrop) {
      const toolbar = document.querySelector('#toolbar')
      if (toolbar) setToolbarHeight(toolbar.getBoundingClientRect().height)
    }
  }, [dragInProgress])

  const { isHoveringSorted, newRank } = useSortedContext()

  /** The value of scrollTop. Only enabled when there is a drag in progress for performance reasons. */
  const scrollTopIfDragging = scrollTopStore.useSelector(scrollTop => (dragInProgress ? scrollTop : null))

  // Accumulate the y position as we iterate the visible thoughts since the heights may vary.
  // We need to do this in a second pass since we do not know the height of a thought until it is rendered, and since we need to linearize the tree to get the depth of the next node for calculating the cliff.
  const {
    indentCursorAncestorTables,
    treeThoughtsPositioned,
    hoverArrowVisibility,
  }: {
    // the global indent based on the depth of the cursor and how many ancestors are tables
    indentCursorAncestorTables: number
    treeThoughtsPositioned: TreeThoughtPositioned[]
    hoverArrowVisibility: 'above' | 'below' | null
  } = useMemo(() => {
    // y increases monotically, so it is more efficent to accumulate than to calculate each time
    // x varies, so we calculate it each time
    // (it is especially hard to determine how much x is decreased on cliffs when there are any number of tables in between)
    let yaccum = 0
    let indentCursorAncestorTables = 0

    // Arrow visibility based on the rank of drop target in sorted context.
    let hoverArrowVisibility: 'above' | 'below' | null = null

    // The rank of the first and last thoughts in sorted context.
    let firstThoughtRank = 0
    let lastThoughtRank = 0
    // The rank of the first and last visible thoughts in sorted context.
    let firstVisibleThoughtRank = 0
    let lastVisibleThoughtRank = 0

    /** A stack of { depth, y } that stores the bottom y value of each col1 ancestor. */
    /* By default, yaccum is not advanced by the height of col1. This is what positions col2 at the same y value as col1. However, if the height of col1 exceeds the height of col2, then the next node needs to be positioned below col1, otherwise it will overlap. This stack stores the minimum y value of the next node (i.e. y + height). Depth is used to detect the next node after all of col1's descendants.

    e.g. The height of Boston with its long note exceeds the height of b, c, and d combined. Therefore, the next node, x, needs to be positioned below Boston.

    - a
      - =view
        - Table
      - Boston
        - =note
          - What to do when the thought extends onto two or three lines or four lines if we keep going
        - b
          - c
            - d

    */
    const ycol1Ancestors: { depth: number; y: number }[] = []

    // cache table column 1 widths so they are only calculated once and then assigned to each thought in the column
    // key thoughtId of thought with =table attribute
    const tableCol1Widths = new Map<ThoughtId, number>()

    // The set of keys of thoughts that are themselves tables (i.e. have =view/Table, so linearizeTree populated
    // visibleChildrenKeys). Used to detect nested tables: a col1 cell whose thought is also a table means the tables
    // form a multi-level chain, so the column band is shared across up to three visible levels rather than two.
    const tableThoughtKeys = new Set(treeThoughts.filter(node => node.visibleChildrenKeys).map(node => node.key))

    // The number of table levels that the available horizontal band is shared among. This does not fix the column
    // proportions: col1 is always as wide as its widest visible thought, so a table with short col1 thoughts stays
    // narrow and gives the rest of the band to col2. It only sets the upper bound at which an overlong col1 is
    // clamped so that it cannot consume the entire band.
    // For a standalone table the bound is half the band. When tables are nested across multiple levels, bounding each
    // level at half the remaining band would compound and crush the deeper columns toward zero (one character per
    // line, off the right edge), so the bound is a third of the band, keeping up to three table levels legible at
    // once. Deeper levels are revealed as the cursor descends via the global translateX shift
    // (see indentCursorAncestorTables / indent in LayoutTree).
    const maxVisibleTableColumns = 3

    // The rightmost extent a thought may occupy, mirroring the maxWidth boundary in LayoutTree (90vw on wider screens,
    // 100vw otherwise, minus the left content padding).
    const availableTableWidth = (innerWidth > 560 ? 0.9 : 1) * innerWidth - CONTENT_BOX_PADDING_LEFT

    // The root context can also be a table (e.g. toggling Table View while the cursor is on a top-level thought sets =view/Table on the root).
    // Unlike other tables, the root is never rendered as a node in linearizeTree, so it never gets visibleChildrenKeys and its col1 width is never registered below.
    // Register it here, keyed by HOME_TOKEN, from the measured widths of the visible top-level col1 thoughts, so its col2 descendants can be shifted right (see ancestorTableWidths).
    const homeTableCol1Width = treeThoughts.reduce(
      // A note wraps within the column, so it does not count towards its width.
      (accum, node) =>
        node.depth === 0 && node.isTableCol1 && !node.isNote ? Math.max(accum, widths[node.key] || 0) : accum,
      0,
    )
    if (homeTableCol1Width > 0) {
      // If the root table's col1 thoughts are themselves tables, the tables are nested, so share the band across up to
      // three levels; otherwise bound col1 at half the band. The root's col1 thoughts sit at depth 0 with no ancestor
      // tables, so there is no indentation to subtract here.
      const homeCol1IsNested = treeThoughts.some(
        node => node.depth === 0 && node.isTableCol1 && node.visibleChildrenKeys,
      )
      const homeColumns = homeCol1IsNested ? maxVisibleTableColumns : 2
      const col1MaxWidth = Math.max(availableTableWidth / homeColumns, fontSize)
      tableCol1Widths.set(HOME_TOKEN, Math.min(homeTableCol1Width, col1MaxWidth))
    }

    // The y and height of the last thought in table col1, so that its note can continue the col1 cell beneath it.
    let col1Cell: { y: number; height: number } | null = null
    // The row of the thought that the notes being positioned belong to. A thought's notes follow it (see linearizeTree).
    let ownerNode: TreeThought | undefined

    const treeThoughtsPositioned = treeThoughts.map((node, i) => {
      // A note is laid out at the place of the thought it belongs to (see linearizeTree), which is two levels up its path.
      const layoutPath = node.isNote ? parentOf(parentOf(node.path)) : node.path
      const prev = treeThoughts[i - 1] as TreeThought | undefined
      if (!node.isNote) ownerNode = node
      const prevCliff = prev ? heights[prev.key]?.cliff : 0
      const next = treeThoughts[i + 1] as TreeThought | undefined

      // cliff is the number of levels that drop off after the last thought at a given depth. Increase in depth is ignored.
      // This is used to determine how many DropEnd to insert before the next thought (one for each level dropped).
      // TODO: Fix cliff across context view boundary
      const cliff = next ? Math.min(0, next.depth - node.depth) : -node.depth - 1

      // The single line height needs to be increased for thoughts that have a cliff below them.
      // For some reason this is not yielding an exact subpixel match, so the first updateHeight will not short circuit. Performance could be improved if th exact subpixel match could be determined. Still, this is better than not taking into account cliff padding.
      const singleLineHeightWithCliff = singleLineHeight + (cliff < 0 ? cliffPadding : 0)
      const height = heights[node.key]?.height ?? singleLineHeightWithCliff

      // sum ancestor table widths
      // ignore thought and parent since horizontal shift should begin with col 2, and tableCol1Widths is keyed by the thought with =table
      // Prepend HOME_TOKEN so that a table on the root context (which is never rendered as a node and thus never appears in a Path) is treated as a virtual ancestor and still shifts its col2 descendants right.
      const pathWithHome = [HOME_TOKEN, ...layoutPath]
      const ancestorTableWidths = pathWithHome.reduce(
        (accum, id, i) => accum + (tableCol1Widths.get(pathWithHome[i - 2]) || 0),
        0,
      )

      // set the width of table col1 to the minimum width of all visible thoughts in the column
      if (node.visibleChildrenKeys) {
        const tableCol1Width = node.visibleChildrenKeys?.reduce(
          (accum, childKey) => Math.max(accum, widths[childKey] || 0),
          0,
        )
        if (tableCol1Width > 0) {
          // Detect whether this table is part of a nested chain: either it has an ancestor table, or its own col1
          // cells are themselves tables. A standalone table's col1 is bounded at half the band; a nested table's col1
          // is bounded at a third so deeper columns stay legible instead of compounding toward zero at each level
          // (which pushed them off the right edge — see maxVisibleTableColumns).
          const nodeAncestorIds = [HOME_TOKEN, ...parentOf(node.path)]
          const ancestorTableCount = nodeAncestorIds.reduce((count, id) => count + (tableCol1Widths.has(id) ? 1 : 0), 0)
          const col1CellsAreTables = node.visibleChildrenKeys.some(childKey => tableThoughtKeys.has(childKey))
          const columns = ancestorTableCount > 0 || col1CellsAreTables ? maxVisibleTableColumns : 2
          // Subtract only this table's own indentation (not the ancestor table widths), so the cap does not shrink
          // with nesting depth. The col1 cells sit one level below this table thought.
          const col1Indent = fontSize * (node.depth + 1)
          // Never cap below 1em so col1 remains usable even on very narrow or deeply nested layouts.
          const col1MaxWidth = Math.max((availableTableWidth - col1Indent) / columns, fontSize)
          tableCol1Widths.set(head(node.path), Math.min(tableCol1Width, col1MaxWidth))
        }
      }

      // Calculate the cursor ancestor table width when we are on the cursor node.
      // This is used to animate the entire tree to the left as the cursor moves right.
      if (node.isCursor) {
        // With the caret in a note, the tree shifts as it does with the cursor on the thought the note belongs to, which
        // is the last row above the note that is not a note (see linearizeTree). The note's own path is two levels deeper,
        // and it is always a leaf, so neither would locate the table column.
        const cursorNode = node.isNote && ownerNode ? ownerNode : node
        indentCursorAncestorTables =
          ancestorTableWidths +
          // table col1: shift left by an additional 1 em so that the shift at the next depth does not feel so extreme
          (cursorNode.isTableCol1
            ? fontSize
            : // table col2: shift right by the width of table col1 to offset ancestorTableWidths, since col1 is still visible
              // then shift left by 3 em, which is about the most we can do without col1 getting cropped by the left edge of the screen
              // fall back to HOME_TOKEN when the table is on the root context (its col1 is not present in the Path)
              cursorNode.isTableCol2
              ? -(tableCol1Widths.get(cursorNode.path[cursorNode.path.length - 3] ?? HOME_TOKEN) || 0) + fontSize * 3
              : // table col2 child: if the child is a leaf, shift right by the width of table col1 again since col1 is still visible
                // otherwise, shift by 3 em since col1 is now hidden, but we don't want too much of a jump
                cursorNode.isTableCol2Child && cursorNode.leaf
                ? -(tableCol1Widths.get(cursorNode.path[cursorNode.path.length - 4] ?? HOME_TOKEN) || 0) + fontSize * 4
                : 0)
      }

      const x =
        // indentation
        fontSize * node.depth +
        // table col2
        ancestorTableWidths

      // A note of a thought in table col1 continues the col1 cell beneath the thought, which col2 is positioned beside.
      const isCol1Note = node.isNote && node.isTableCol1 && !!col1Cell

      // Set yaccum to the bottom of the previous row's col1 if it is higher than col2.
      // See: ycol1Ancestors
      if (!isCol1Note && ycol1Ancestors[ycol1Ancestors.length - 1]?.depth >= node.depth) {
        const ycol1 = ycol1Ancestors.pop()!
        if (ycol1.y > yaccum) {
          yaccum = ycol1.y
        }
      }

      /* 
        Anticipate cliff change on new thought

        There is a special case for the y position when creating a new thought at the end of a context. The former last thought (what will become the new thought's previous sibling) loses its cliff, e.g. cliff changes from -1 to 0. This causes it to lots its cliffPaddingStyle, and thus its height will decrease slightly. However, when the new thought is rendered, its y position is determined by the previous thought's cached height. The height is only re-measured after the nxet render. This causes the new thought's y position to decrease by the cliff padding over a single frame. It will appear to slide up as it animates into the correct y position (based on the updated previous sibling's measurement).

        Solution: Check if a new thought is being rendered at the cliff, and anticipate the updated y position by subtracting cliffPadding. This does not apply if the previous thought's depth is greater than the new thought's depth, as it will not be losing its cliff. It only applies if the prevous thought is a sibling or parent and is losing its cliff.

        (It may have been better to directly check if the previous thought is losing its cliff, however that would require persisting the last cliff for each thought in a ref. The additional state is less than ideal, but it can be pursued if it is discovered that this simple condition has any false positives/negatives.)

        e.g. `a` will lose its cliff but its height will not be re-measured until after [empty] has been rendered with the wrong y
          - a
          - [empty]
      */
      const isNewCliff =
        !heights[node.key] &&
        cliff < 0 &&
        prev &&
        node.depth >= prev.depth &&
        (prevCliff === undefined || prevCliff < 0)

      // Capture the y position of the current thought before it is incremented by its own height for the next thought.
      const y = isCol1Note ? col1Cell!.y + col1Cell!.height : yaccum - (isNewCliff ? cliffPadding : 0)

      // In the normal case, increase yaccum by the height of the current thought so that the next thought is positioned below it.
      if (!node.isTableCol1) {
        yaccum += height
      }

      // If the current thought is in table col1, do not increment yaccum since col2 is positioned at the same y value as col1.
      // Push the col1 thought's y and depth onto the ycol1Ancestors stack so that its next sibling fully clears the height of the col1 thought in case col2 is shorter.
      // This is used to position the next thought below the col1 thought if it has a greater height than col2.
      // See: ycol1Ancestors
      if (isCol1Note) {
        // the next row clears the thought and its notes
        const top = ycol1Ancestors[ycol1Ancestors.length - 1]
        if (top) top.y = Math.max(top.y, y + height)
        // the thought's next note continues the col1 cell beneath this one
        col1Cell = { y: col1Cell!.y, height: y + height - col1Cell!.y }
      } else if (node.isTableCol1) {
        ycol1Ancestors.push({ y: yaccum + height, depth: node.depth })
        col1Cell = { y, height }
      }

      const isLastVisible =
        (node.autofocus === 'dim' || node.autofocus === 'show') &&
        !(next?.autofocus === 'dim' || next?.autofocus === 'show')

      if (scrollTopIfDragging !== null && node.isInSortedContext) {
        // Get first and last thought ranks in sorted context
        if (!firstThoughtRank) {
          firstThoughtRank = node.rank
        }
        lastThoughtRank = node.rank

        // Check if the current thought is visible
        if (y < maxVisibleY && y > scrollTopIfDragging - toolbarHeight) {
          // Get first and last visible thought ranks in sorted context
          if (!firstVisibleThoughtRank) {
            firstVisibleThoughtRank = node.rank
          }
          lastVisibleThoughtRank = node.rank
        }
      }

      return {
        ...node,
        cliff,
        height,
        singleLineHeightWithCliff,
        width: tableCol1Widths.get(head(parentOf(layoutPath)) ?? HOME_TOKEN),
        isLastVisible,
        x,
        y,
      }
    })

    // Determine hoverArrowVisibility based on newRank and the visible thoughts
    if (isHoveringSorted) {
      if (newRank > lastVisibleThoughtRank && lastVisibleThoughtRank !== lastThoughtRank) {
        hoverArrowVisibility = 'below'
      } else if (newRank < firstVisibleThoughtRank && firstVisibleThoughtRank !== firstThoughtRank) {
        hoverArrowVisibility = 'above'
      } else {
        hoverArrowVisibility = null
      }
    }

    return { indentCursorAncestorTables, treeThoughtsPositioned, hoverArrowVisibility }
  }, [
    cliffPadding,
    fontSize,
    innerWidth,
    isHoveringSorted,
    maxVisibleY,
    newRank,
    scrollTopIfDragging,
    singleLineHeight,
    heights,
    toolbarHeight,
    treeThoughts,
    widths,
  ])

  return {
    indentCursorAncestorTables,
    treeThoughtsPositioned,
    hoverArrowVisibility,
  }
}

export default usePositionedThoughts
