import { useSelector } from 'react-redux'
import { token } from '../../styled-system/tokens'
import { isBrowser } from '../browser'
import viewportStore, { isTablet } from '../stores/viewportStore'

/**************************************************************
 * Width capacity
 *
 * Horizontal spacing is fixed px, so that a larger font size leaves the width of the screen to the
 * text rather than to padding and gutters. The values are what the rem values were at the default
 * font size. Columns are still sized in rem, so fewer of them fit as the font size grows.
 **************************************************************/
/** Smallest usable column width in rem. */
export const MIN_COLUMN_WIDTH_REM = 15.5

/** Horizontal space between columns in px. Also rendered by GestureMenu. */
export const COLUMN_GAP_PX = 32

/** Panel inset in px used when only one column fits. */
export const SINGLE_COLUMN_INLINE_PADDING_PX = 36

/** Panel inset in px used when multi columns fit with wide gutters. */
export const MULTI_COLUMN_INLINE_PADDING_PX = 80

/**************************************************************
 * Height capacity
 **************************************************************/

/** Reachable vertical portion of a tablet viewport. */
export const TABLET_AVAILABLE_HEIGHT_RATIO = 0.44

// These are the pixel values at the default font size. GestureMenu and GestureMenuItem use
// the same measurements as the row count below, including in the single-column layout.
export const SINGLE_COLUMN_BLOCK_PADDING_PX = 36
export const MULTI_COLUMN_BLOCK_PADDING_PX = 27.2
export const CAPACITOR_TOP_PADDING_PX = 12
export const ROW_GAP_PX = 19.2

export const HEADER_FONT_SIZE_REM = 0.9
export const HEADER_LINE_HEIGHT = 1.25
export const HEADER_TITLE_MARGIN_BOTTOM_PX = 7.104
export const HEADER_BLOCK_MARGIN_BOTTOM_PX = 22.224
export const HEADER_DIVIDER_HEIGHT_PX = 1

export const SELECTED_ITEM_PADDING_TOP_PX = 9.6
export const SELECTED_ITEM_PADDING_BOTTOM_PX = 1.6
export const SELECTED_ITEM_GAP_PX = 8
export const SELECTED_ITEM_DESCRIPTION_LINE_HEIGHT_REM = 1.1

// Most selected commands need at most two lines. Longer descriptions are an estimate.
const SELECTED_ITEM_DESCRIPTION_MAX_LINES = 2

/**
 * Calculates how many columns of at least `minColumnWidthPx` can fit within the
 * viewport after accounting for horizontal padding and gaps between columns.
 *
 * The gap is added back to the available width because the last column does not
 * have a trailing gap.
 */
const columnsFittingAtPadding = ({
  paddingPx,
  viewportWidth,
  columnGapPx,
  minColumnWidthPx,
}: {
  viewportWidth: number
  paddingPx: number
  columnGapPx: number
  minColumnWidthPx: number
}) => Math.max(1, Math.floor((viewportWidth - 2 * paddingPx + columnGapPx) / (minColumnWidthPx + columnGapPx)))

/**
 * How many command rows fit in a column height.
 * Each row has a gap below it except the last, so add one `rowGapPx` back
 * before flooring to avoid returning fewer rows than should fit.
 *
 * Always returns at least 1 row.
 */
const findNumOfRowsFittingIn = ({
  listHeightPx,
  rowGapPx,
  rowHeightPx,
}: {
  listHeightPx: number
  rowGapPx: number
  rowHeightPx: number
}) => Math.max(1, Math.floor((listHeightPx + rowGapPx) / rowHeightPx))

/** The computed multi-column Gesture Menu layout returned by {@link useGestureMenuLayout}. */
type GestureMenuLayout = {
  /** Number of columns to render. */
  columnCount: number
  /**
   * How many columns the viewport width can hold, independent of how many the commands actually need.
   * Column *width* is derived from this rather than from `columnCount` so that a column stays the same
   * width as the gesture narrows the command list — refining `r` → `rdl` drops columns without resizing
   * the ones that remain.
   */
  maxColumns: number
  /**
   * Width of a single column.
   */
  columnWidth: string
  /** Divider width under the "Gestures" header. It always spans exactly one column. Below `md` there is only ever one column and it fills the panel, so this collapses
   * to 100%. */
  dividerWidth: string
  /**
   * Horizontal panel padding per side, in px.
   */
  horizontalPaddingPx: number
  /**
   * Top panel padding, in px.
   */
  paddingTopPx: number
  /**
   * Vertical panel padding per side, in px.
   */
  verticalPaddingPx: number
  /** Rows per column (capped by available height so trimming has a defined capacity). */
  rowsPerColumn: number
  /** Number of commands actually rendered (may be trimmed when they overflow the grid). */
  visibleCommandCount: number
  /** True below the `md` breakpoint — the menu stays single-column and keeps its mobile-portrait behavior. */
  isMobilePortrait: boolean
  /** True when the menu renders more than one column (`columnCount > 1`). */
  isMultiColumn: boolean
}

/**
 * Compute the multi-column Gesture Menu layout: column count, rows per column, and how many commands
 * survive trimming. Every command is laid out identically — Cancel and Command Universe are ordinary
 * list items sorted to the end (see `useFilteredCommands`), so they flow, wrap, and trim like any
 * other. Reactively reads viewport dimensions (`viewportStore`) and the rem basis (`state.fontSize`).
 */
const useGestureMenuLayout = (
  /** Number of commands to lay out. */
  commandCount: number,
): GestureMenuLayout => {
  const innerWidth = viewportStore.useSelector(state => state.innerWidth)
  const innerHeight = viewportStore.useSelector(state => state.innerHeight)

  const isMobilePortrait = innerWidth < parseInt(token('breakpoints.md'))

  // Determine available height to render GestureMenu content (header + list).
  // On tablet, the command list is held to the safe zone rather than the whole screen: the hand holding the
  // device covers the bottom, so a long list is wrapped into the next column and the remainder trimmed.
  // Everywhere else this is the full viewport, leaving every phone and desktop budget unchanged.
  const availableHeightPx = isTablet() ? innerHeight * TABLET_AVAILABLE_HEIGHT_RATIO : innerHeight

  // Get the rem basis to convert rem-based measurements to pixels.
  const remPx = useSelector(state => state.fontSize)

  // Only text and the space needed to read it scale with the font setting.
  const minColumnWidthPx = MIN_COLUMN_WIDTH_REM * remPx
  const headerPx =
    HEADER_FONT_SIZE_REM * HEADER_LINE_HEIGHT * remPx +
    HEADER_TITLE_MARGIN_BOTTOM_PX +
    HEADER_DIVIDER_HEIGHT_PX +
    HEADER_BLOCK_MARGIN_BOTTOM_PX
  const approxRowHeightPx = remPx + ROW_GAP_PX

  // At this stage, compute how many columns can fit at each padding level.
  // If it render in tablet and more columns can fit with narrower padding, prefer the narrower inset.
  // This is useful on smaller tablets like the iPad mini, allowing more commands
  // to fit while still avoiding rendering the list in the hand-grip area.
  const columnsAtWidePadding = columnsFittingAtPadding({
    paddingPx: MULTI_COLUMN_INLINE_PADDING_PX,
    viewportWidth: innerWidth,
    columnGapPx: COLUMN_GAP_PX,
    minColumnWidthPx,
  })
  const columnsAtNarrowPadding = columnsFittingAtPadding({
    paddingPx: SINGLE_COLUMN_INLINE_PADDING_PX,
    viewportWidth: innerWidth,
    columnGapPx: COLUMN_GAP_PX,
    minColumnWidthPx,
  })

  const useNarrowMultiColumn = isTablet() && columnsAtWidePadding === 1 && columnsAtNarrowPadding > 1

  // List will be always single-column in mobile portrait,
  // Otherwise, use `useNarrowMultiColumn` to determine whether to use the maximum
  // num of columns that fit with narrow or wide padding.
  const maxColumns = isMobilePortrait ? 1 : useNarrowMultiColumn ? columnsAtNarrowPadding : columnsAtWidePadding

  const fitsMultiColumn = maxColumns > 1

  // Determine which inset values to use based on the column layout.
  const horizontalPaddingPx =
    fitsMultiColumn && !useNarrowMultiColumn ? MULTI_COLUMN_INLINE_PADDING_PX : SINGLE_COLUMN_INLINE_PADDING_PX
  const verticalPaddingPx = fitsMultiColumn ? MULTI_COLUMN_BLOCK_PADDING_PX : SINGLE_COLUMN_BLOCK_PADDING_PX

  // A single column in Capacitor needs less space under the status bar.
  const paddingTopPx = !fitsMultiColumn && !isBrowser ? CAPACITOR_TOP_PADDING_PX : verticalPaddingPx

  // Compute actual column width and divider width based on the number of columns that can fit in the viewport.
  const columnWidth = `calc((100% - ${(maxColumns - 1) * COLUMN_GAP_PX}px) / ${maxColumns})`
  const dividerWidth = isMobilePortrait ? '100%' : columnWidth

  const selectedRowExtraHeightPx =
    SELECTED_ITEM_PADDING_TOP_PX +
    SELECTED_ITEM_GAP_PX +
    SELECTED_ITEM_DESCRIPTION_MAX_LINES * SELECTED_ITEM_DESCRIPTION_LINE_HEIGHT_REM * remPx +
    SELECTED_ITEM_PADDING_BOTTOM_PX

  const rowsPerColumn = findNumOfRowsFittingIn({
    listHeightPx: availableHeightPx - headerPx - paddingTopPx - verticalPaddingPx - selectedRowExtraHeightPx,
    rowGapPx: ROW_GAP_PX,
    rowHeightPx: approxRowHeightPx,
  })

  // Find how many columns are currently needed to fit the commands, capped at maxColumns.
  // In multi-column, commands are filled top-to-bottom, left-to-right to keep the layout compact.
  const columnCount = Math.min(maxColumns, Math.max(1, Math.ceil(commandCount / rowsPerColumn)))

  // Cap the command count to the number of commands that can be displayed given the column and row constraints.
  const visibleCommandCount = Math.min(commandCount, columnCount * rowsPerColumn)

  return {
    columnCount,
    maxColumns,
    columnWidth,
    dividerWidth,
    horizontalPaddingPx,
    paddingTopPx,
    verticalPaddingPx,
    rowsPerColumn,
    visibleCommandCount,
    isMobilePortrait,
    isMultiColumn: columnCount > 1,
  }
}

export default useGestureMenuLayout
