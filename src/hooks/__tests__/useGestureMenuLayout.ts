import { renderHook } from '@testing-library/react'
import React, { act } from 'react'
import { Provider } from 'react-redux'
import { token } from '../../../styled-system/tokens'
import { fontSizeActionCreator } from '../../actions/fontSize'
import store from '../../stores/app'
import viewportStore from '../../stores/viewportStore'
import useGestureMenuLayout, {
  CAPACITOR_TOP_PADDING_PX,
  COLUMN_GAP_PX,
  MIN_COLUMN_WIDTH_REM,
  MULTI_COLUMN_BLOCK_PADDING_PX,
  MULTI_COLUMN_INLINE_PADDING_PX,
  SINGLE_COLUMN_BLOCK_PADDING_PX,
  SINGLE_COLUMN_INLINE_PADDING_PX,
} from '../useGestureMenuLayout'

/**
 * The real `isTablet` derives from `isTouch`, a module-level constant that jsdom always evaluates to
 * false, so it cannot be driven to true per test. A mock over a mutable holder lets most of this file
 * run as a non-tablet — which is what keeps the pre-existing cases exercising the untouched code path —
 * while the tablet cases flip it via `asTablet`.
 */
const mockBrowser = { isTablet: false, isBrowser: true }
vi.mock('../../browser', async importOriginal => {
  const actual = await importOriginal<typeof import('../../browser')>()
  return {
    ...actual,
    get isBrowser() {
      return mockBrowser.isBrowser
    },
  }
})
vi.mock('../../stores/viewportStore', async importOriginal => {
  const actual = await importOriginal<typeof import('../../stores/viewportStore')>()
  return {
    ...actual,
    isTablet: () => mockBrowser.isTablet,
  }
})

/** Evaluates fn as though the app were running under Capacitor rather than in a browser. */
const underCapacitor = <T>(fn: () => T): T => {
  mockBrowser.isBrowser = false
  try {
    return fn()
  } finally {
    mockBrowser.isBrowser = true
  }
}

/** Evaluates fn as though the app were running on a tablet. */
const asTablet = <T>(fn: () => T): T => {
  mockBrowser.isTablet = true
  try {
    return fn()
  } finally {
    mockBrowser.isTablet = false
  }
}

/** Redux Provider wrapper so the hook can read state.fontSize. */
const wrapper = ({ children }: { children: React.ReactNode }) => React.createElement(Provider, { store, children })

/** Sets the viewport dimensions the hook reads. */
const setViewport = (innerWidth: number, innerHeight: number) => {
  act(() => {
    viewportStore.update({ innerWidth, innerHeight })
  })
}

/** Renders the hook with the current store/viewport and returns the layout result. */
const layout = (commandCount: number) =>
  renderHook(() => useGestureMenuLayout(commandCount), { wrapper }).result.current

// Viewport heights chosen (at the 18px test root) to yield known per-column capacities above the
// two-column width breakpoint:
//   TALL  → rowsPerColumn 130 (a column never fills, so packing collapses to a single column)
//   MID   → rowsPerColumn 8
//   SHORT → rowsPerColumn 3
/** The root font size the beforeEach below installs, i.e. 1rem in px. */
const REM = 18

const TALL = 5000
const MID = 460
const SHORT = 290

describe('useGestureMenuLayout', () => {
  beforeEach(() => {
    store.dispatch({ type: 'clear', full: true })
    // Test root font size: 1rem = 18px. Min column 279px, gap 32px → stride 311px.
    act(() => {
      store.dispatch(fontSizeActionCreator(REM))
    })
  })

  // --- Width cap: columns never exceed what fits the viewport ---------------------------------
  // Each case supplies enough commands to overflow the columns, so the packed column count is bounded
  // by the width cap rather than by the command count.

  it('caps at one column just below the two-column width threshold', () => {
    // maxColumns is measured against the WIDE multi-column padding — a second column opens only if it
    // still fits at the gutters the panel renders once it has opened. Two columns need 590px of content
    // (2 × 279px columns, the rem minimum at an 18px root, + a 32px gap), reached at 590 + 160 = 750px,
    // so 749px is the last single-column width.
    setViewport(749, SHORT)
    expect(layout(10).columnCount).toBe(1)
  })

  it('allows two columns just above the width threshold', () => {
    // 750px − 160px wide padding = 590px inner width, the first width holding two columns.
    setViewport(750, SHORT)
    expect(layout(10).columnCount).toBe(2)
  })

  it('caps at two columns at desktop-820 geometry', () => {
    setViewport(820, SHORT)
    expect(layout(10).columnCount).toBe(2)
  })

  it('caps at two columns at desktop-854 geometry', () => {
    // 854px panel − 160px wide padding = 694px, two minimum-width columns (590px) with room to spare
    // but short of a third (901px). Matches mockup 6586:107957.
    setViewport(854, SHORT)
    expect(layout(10).columnCount).toBe(2)
  })

  it('caps at three columns at iPad-1177 geometry', () => {
    // 1177px frame − 160px wide padding = 1017px, three minimum-width columns (901px) and not a fourth
    // (1212px). Matches mockup 6585:107093.
    setViewport(1177, SHORT)
    expect(layout(15).columnCount).toBe(3)
  })

  it('falls back to one column on a narrow landscape viewport', () => {
    // 600px − 160px wide padding = 440px, fits fewer than two minimum-width columns.
    setViewport(600, SHORT)
    expect(layout(10).columnCount).toBe(1)
  })

  it('forces one column below the md breakpoint', () => {
    setViewport(390, TALL)
    const { columnCount, isMobilePortrait } = layout(12)
    expect(columnCount).toBe(1)
    expect(isMobilePortrait).toBe(true)
  })

  // --- Horizontal panel padding: the wide gutters are a multi-column value ------------------------

  it('narrows the panel padding when only one column fits', () => {
    // 404px is 4px above the md breakpoint. At the wide 80px gutters it would leave 244px of
    // content — under the 279px minimum column — so maxColumns floors to 1. A single-column panel takes
    // the narrow padding instead: 36px per side, 332px of content.
    setViewport(404, TALL)
    const { maxColumns, horizontalPaddingPx, isMobilePortrait } = layout(12)
    expect(isMobilePortrait).toBe(false)
    expect(maxColumns).toBe(1)
    expect(horizontalPaddingPx).toBe(SINGLE_COLUMN_INLINE_PADDING_PX)
  })

  it('keeps the wide padding once a second column fits', () => {
    setViewport(854, SHORT)
    const { maxColumns, horizontalPaddingPx } = layout(10)
    expect(maxColumns).toBe(2)
    expect(horizontalPaddingPx).toBe(MULTI_COLUMN_INLINE_PADDING_PX)
  })

  it('keeps the narrow padding below the md breakpoint', () => {
    setViewport(390, TALL)
    expect(layout(12).horizontalPaddingPx).toBe(SINGLE_COLUMN_INLINE_PADDING_PX)
  })

  it('stays single-column when a second column would not fit the wide padding', () => {
    // The reported case. 729px could physically hold two columns — 657px of content at the narrow
    // padding — but a two-column panel renders the wide gutters, leaving only 569px, short of the 590px
    // two minimum-width columns need. Measuring maxColumns against the padding the panel
    // would actually render is what keeps a column from opening at a width it cannot honour: the
    // menu stays at one column, which then takes the narrow padding.
    setViewport(729, SHORT)
    const { maxColumns, columnCount, horizontalPaddingPx } = layout(10)
    expect(maxColumns).toBe(1)
    expect(columnCount).toBe(1)
    expect(horizontalPaddingPx).toBe(SINGLE_COLUMN_INLINE_PADDING_PX)
  })

  it('never opens a column narrower than the minimum width', () => {
    // The invariant the wide-padding basis buys, and the reason the 662–749px band stays single-column:
    // whenever more than one column opens, the content left by the wide gutters divides into columns
    // that are each at least MIN_COLUMN_WIDTH_REM. Mirrors the hook's own columnWidth:
    // calc((100% − (maxColumns−1) × gap) / maxColumns), resolved against the padded content box.
    //
    // Sampled every 10px across the whole range, then every 1px around the two- and three-column
    // thresholds (749/750 and 1060/1061) — an off-by-one in the basis surfaces there and nowhere else.
    // A full 1px sweep of the range renders the hook 1000× and exceeds the 5s test timeout.
    const rem = 18
    const coarse = []

    const mdBreakpoint = parseInt(token('breakpoints.md'))

    for (let w = mdBreakpoint; w <= 1400; w += 10) coarse.push(w)
    const fine = []
    for (const threshold of [750, 1061]) {
      for (let w = threshold - 8; w <= threshold + 8; w += 1) fine.push(w)
    }
    let multiColumnWidths = 0
    for (const innerWidth of [...coarse, ...fine]) {
      setViewport(innerWidth, SHORT)
      const { maxColumns } = layout(30)
      if (maxColumns === 1) continue
      multiColumnWidths++
      const contentPx = innerWidth - 2 * MULTI_COLUMN_INLINE_PADDING_PX
      const columnPx = (contentPx - (maxColumns - 1) * COLUMN_GAP_PX) / maxColumns
      expect(columnPx).toBeGreaterThanOrEqual(MIN_COLUMN_WIDTH_REM * rem)
    }
    // Guards the sweep against passing vacuously: a regression pinning maxColumns to 1 would skip every
    // assertion above and still report green.
    expect(multiColumnWidths).toBeGreaterThan(0)
  })

  it('keeps the padding fixed as a narrowing gesture drains columns', () => {
    // Rule 2: the padding depends on maxColumns (a property of the viewport), never on columnCount. At
    // 854×MID a long list occupies both columns and a short one only the first; the padding is the same.
    setViewport(854, MID)
    const many = layout(16)
    const few = layout(3)
    expect(many.columnCount).toBe(2)
    expect(few.columnCount).toBe(1)
    expect(few.horizontalPaddingPx).toBe(many.horizontalPaddingPx)
    expect(few.maxColumns).toBe(many.maxColumns)
  })

  // --- Vertical panel padding: rendered must equal budgeted ---------------------------------------
  // The component renders `verticalPaddingPx` straight from the hook instead of re-deriving it, so
  // these also pin what the panel paints. Regression guard: the value was briefly derived twice, and
  // the render silently fell back to the roomier single-column padding while the row budget kept
  // spending the tighter multi-column one — costing the column ~0.5 row it had already been given.

  it('tightens the vertical padding once a second column fits', () => {
    setViewport(854, SHORT)
    const { maxColumns, verticalPaddingPx } = layout(10)
    expect(maxColumns).toBe(2)
    expect(verticalPaddingPx).toBe(MULTI_COLUMN_BLOCK_PADDING_PX)
  })

  it('keeps the roomier vertical padding when only one column fits', () => {
    // 404px is above md but holds one column, so it takes the single-column value on both axes.
    setViewport(404, TALL)
    const { maxColumns, verticalPaddingPx, isMobilePortrait } = layout(12)
    expect(isMobilePortrait).toBe(false)
    expect(maxColumns).toBe(1)
    expect(verticalPaddingPx).toBe(SINGLE_COLUMN_BLOCK_PADDING_PX)
  })

  it('keeps the roomier vertical padding below the md breakpoint', () => {
    setViewport(390, TALL)
    expect(layout(12).verticalPaddingPx).toBe(SINGLE_COLUMN_BLOCK_PADDING_PX)
  })

  it('budgets the row count against the vertical padding it reports', () => {
    // The invariant the regression broke: a full column plus the header, BOTH reported vertical
    // paddings and the selected-row reserve must fit the viewport. Spends verticalPaddingPx itself
    // rather than a hardcoded constant, so the budget and the rendered padding cannot diverge again.
    setViewport(854, MID)
    const { rowsPerColumn, verticalPaddingPx } = layout(30)
    // At size 18 the header takes about 50.58px and the selected description adds 58.8px.
    const columnPx = rowsPerColumn * 18 + (rowsPerColumn - 1) * 19.2
    expect(columnPx + 50.58 + 58.8 + 2 * verticalPaddingPx).toBeLessThanOrEqual(MID)
  })

  it('holds the vertical padding fixed as a narrowing gesture drains columns', () => {
    // Same rule as the horizontal padding: keyed on maxColumns, never on columnCount. A gesture that
    // empties a column must not change the panel's vertical padding — or its row budget.
    setViewport(854, MID)
    const many = layout(16)
    const few = layout(3)
    expect(many.columnCount).toBe(2)
    expect(few.columnCount).toBe(1)
    expect(few.verticalPaddingPx).toBe(many.verticalPaddingPx)
    expect(few.rowsPerColumn).toBe(many.rowsPerColumn)
  })

  // --- Packed layout: use as many columns as needed, not as many as fit --------------------------

  it('stays single-column when every command fits one column (tall viewport)', () => {
    // 854 fits two columns by width, but 8 commands fit one column's height, so it stays single.
    setViewport(854, TALL)
    const { columnCount, isMultiColumn } = layout(8)
    expect(columnCount).toBe(1)
    expect(isMultiColumn).toBe(false)
  })

  it('opens a second column only once the first is full', () => {
    // MID → rowsPerColumn 8. 8 commands fit one column; 9 overflow into a second.
    setViewport(854, MID)
    expect(layout(8).columnCount).toBe(1)
    const { columnCount, rowsPerColumn } = layout(9)
    expect(columnCount).toBe(2)
    // Fixed capacity, not a balanced average (which would be ceil(9/2) = 5): column 0 fills to 8,
    // column 1 holds the remaining 1.
    expect(rowsPerColumn).toBe(8)
  })

  it('drains the last column as the list narrows instead of rebalancing', () => {
    // The first column stays pinned at capacity (8) while the last column shrinks.
    setViewport(854, MID)
    expect(layout(10).rowsPerColumn).toBe(8)
    expect(layout(9).rowsPerColumn).toBe(8)
  })

  // --- Trimming and edges: the grid never overflows (no cropping) --------------------------------

  it('gives every column row to a command, reserving nothing at the bottom', () => {
    // Cancel and Command Universe are ordinary end-of-list commands, so no bottom row is reserved for
    // them: capacity is columnCount × rowsPerColumn exactly. MID → rowsPerColumn 8, so 16 commands fill
    // 2 × 8 with nothing held back (the old persistent bottom row reserved ≈1 row per column, capping
    // this at 14).
    setViewport(854, MID)
    const { columnCount, rowsPerColumn, visibleCommandCount } = layout(16)
    expect(columnCount).toBe(2)
    expect(rowsPerColumn).toBe(8)
    expect(visibleCommandCount).toBe(16)
    expect(visibleCommandCount).toBe(columnCount * rowsPerColumn)
  })

  it('trims commands to the grid capacity so nothing crops', () => {
    // 854×MID → 2 columns, rowsPerColumn 8. 30 commands can't fit, so the list trims to 2 × 8 = 16.
    // The trimmed tail includes Cancel and Command Universe — they are not exempt.
    setViewport(854, MID)
    const { columnCount, rowsPerColumn, visibleCommandCount } = layout(30)
    expect(columnCount).toBe(2)
    expect(rowsPerColumn).toBe(8)
    expect(visibleCommandCount).toBe(16)
    expect(visibleCommandCount).toBeLessThan(30)
  })

  it('budgets short viewports with the real multi-column padding', () => {
    // Two columns use 27.2px above and below the list.
    setViewport(854, 400)
    const { columnCount, rowsPerColumn, visibleCommandCount } = layout(15)
    expect(columnCount).toBe(2)
    expect(rowsPerColumn).toBe(6)
    expect(visibleCommandCount).toBe(12)
  })

  it('reserves the panel bottom padding in the multi-column row budget', () => {
    // Nine rows need 162px of text and eight 19.2px gaps. Including the header,
    // selected description and both insets brings the total to 479.378px.
    setViewport(854, 479)
    expect(layout(30).rowsPerColumn).toBe(8)
    setViewport(854, 480)
    expect(layout(30).rowsPerColumn).toBe(9)
  })

  it('keeps the same inset and gaps when the user enlarges the text', () => {
    setViewport(393, 460)
    const regular = layout(20)
    expect(regular.verticalPaddingPx).toBe(36)
    expect(regular.rowsPerColumn).toBe(8)

    act(() => {
      store.dispatch(fontSizeActionCreator(30))
    })
    const large = layout(20)
    expect(large.verticalPaddingPx).toBe(36)
    expect(large.rowsPerColumn).toBe(5)
  })

  it('never trims below zero', () => {
    setViewport(390, 300)
    expect(layout(30).visibleCommandCount).toBeGreaterThanOrEqual(0)
  })

  it('handles zero commands', () => {
    setViewport(1177, TALL)
    const { columnCount, visibleCommandCount } = layout(0)
    expect(columnCount).toBe(1)
    expect(visibleCommandCount).toBe(0)
  })

  it('scales the column count with the runtime font size', () => {
    // At the test font size, 10 commands on a short 2-column viewport use both columns. At 2×
    // font the 279px minimum column doubles, dropping desktop-854 to a single column.
    setViewport(854, SHORT)
    expect(layout(10).columnCount).toBe(2)
    act(() => {
      store.dispatch(fontSizeActionCreator(36))
    })
    expect(layout(10).columnCount).toBe(1)
  })

  describe('narrow-tablet second column', () => {
    /** The rendered width of one column, in px, for a layout the hook has just returned. */
    const columnPx = (innerWidth: number, { maxColumns, horizontalPaddingPx }: ReturnType<typeof layout>) =>
      (innerWidth - 2 * horizontalPaddingPx - (maxColumns - 1) * COLUMN_GAP_PX) / maxColumns

    it('opens a second column on a tablet the wide gutters hold to one', () => {
      // iPad mini portrait: 744 − 2×80px leaves 584px and two minimum columns need 590px, but
      // 744 − 2×36px leaves 672px, which fits them. The padding refuses the column, not the screen.
      setViewport(744, 1133)
      const result = asTablet(() => layout(28))
      expect(result.maxColumns).toBe(2)
      expect(result.horizontalPaddingPx).toBe(SINGLE_COLUMN_INLINE_PADDING_PX)
    })

    it('keeps a retried column at least the minimum column width', () => {
      setViewport(744, 1133)
      const result = asTablet(() => layout(28))
      expect(columnPx(744, result)).toBeGreaterThanOrEqual(MIN_COLUMN_WIDTH_REM * REM)
    })

    it('tightens the vertical padding on a retried tablet, like any other multi-column viewport', () => {
      setViewport(744, 1133)
      expect(asTablet(() => layout(28)).verticalPaddingPx).toBe(MULTI_COLUMN_BLOCK_PADDING_PX)
    })

    it('does not retry on a tablet that already fits two columns at the wide padding', () => {
      setViewport(834, 1194)
      const result = asTablet(() => layout(28))
      expect(result.maxColumns).toBe(2)
      expect(result.horizontalPaddingPx).toBe(MULTI_COLUMN_INLINE_PADDING_PX)
    })

    it('does not retry at 12.9-inch geometry in either orientation', () => {
      setViewport(1024, 1366)
      const portrait = asTablet(() => layout(28))
      expect(portrait.maxColumns).toBe(2)
      expect(portrait.horizontalPaddingPx).toBe(MULTI_COLUMN_INLINE_PADDING_PX)

      setViewport(1366, 1024)
      const landscape = asTablet(() => layout(28))
      expect(landscape.maxColumns).toBe(3)
      expect(landscape.horizontalPaddingPx).toBe(MULTI_COLUMN_INLINE_PADDING_PX)
    })

    it('does not retry when the device is not a tablet', () => {
      // the same geometry as the first case, so only isTablet distinguishes them
      setViewport(744, 1133)
      const result = layout(28)
      expect(result.maxColumns).toBe(1)
      expect(result.horizontalPaddingPx).toBe(SINGLE_COLUMN_INLINE_PADDING_PX)
    })

    it('leaves a tablet too narrow for two columns at either padding on one column', () => {
      setViewport(600, 1000)
      expect(asTablet(() => layout(28)).maxColumns).toBe(1)
    })
  })

  describe('tablet safe zone', () => {
    // The hand holding a tablet covers the bottom of the screen, so a tablet's list is capped at 44% of
    // innerHeight and the overflow is trimmed. Expected values are the full ~28-command list at an 18px
    // root; shorter lists trim less or not at all.
    const DEVICES = [
      { name: 'iPad mini portrait', w: 744, h: 1133, maxColumns: 2, rows: 9, columns: 2, visible: 18 },
      { name: 'iPad mini landscape', w: 1133, h: 744, maxColumns: 3, rows: 4, columns: 3, visible: 12 },
      { name: 'iPad 11 portrait', w: 834, h: 1194, maxColumns: 2, rows: 10, columns: 2, visible: 20 },
      { name: 'iPad 11 landscape', w: 1194, h: 834, maxColumns: 3, rows: 5, columns: 3, visible: 15 },
      { name: 'iPad 12.9 portrait', w: 1024, h: 1366, maxColumns: 2, rows: 12, columns: 2, visible: 24 },
      { name: 'iPad 12.9 landscape', w: 1366, h: 1024, maxColumns: 3, rows: 8, columns: 3, visible: 24 },
    ]

    DEVICES.forEach(({ name, w, h, maxColumns, rows, columns, visible }) => {
      it(`caps the column at the safe zone on ${name}`, () => {
        setViewport(w, h)
        const result = asTablet(() => layout(28))
        expect({
          maxColumns: result.maxColumns,
          rows: result.rowsPerColumn,
          columns: result.columnCount,
          visible: result.visibleCommandCount,
        }).toEqual({ maxColumns, rows, columns, visible })
      })
    })

    it('budgets the rows against 44% of the viewport height, not the whole viewport', () => {
      // At 44%, 1366px leaves 601.04px for the menu. The thirteenth row would need 628.178px.
      setViewport(1024, 1366)
      expect(asTablet(() => layout(28)).rowsPerColumn).toBe(12)
    })

    it('does not trim a list that already fits inside the safe zone', () => {
      setViewport(1024, 1366)
      const result = asTablet(() => layout(8))
      expect(result.visibleCommandCount).toBe(8)
    })

    it('leaves non-tablet geometry on the full viewport height', () => {
      // The same three viewports as above. Only isTablet distinguishes them, so any change here means
      // the cap has leaked off tablets.
      setViewport(744, 1133)
      expect(layout(28).rowsPerColumn).toBe(26)

      setViewport(1024, 1366)
      expect({ rows: layout(28).rowsPerColumn, visible: layout(28).visibleCommandCount }).toEqual({
        rows: 32,
        visible: 28,
      })

      setViewport(1366, 1024)
      expect({ rows: layout(28).rowsPerColumn, visible: layout(28).visibleCommandCount }).toEqual({
        rows: 23,
        visible: 28,
      })
    })

    it('uses the full phone height in both orientations', () => {
      setViewport(402, 874)
      expect(layout(28).rowsPerColumn).toBe(19)

      setViewport(874, 402)
      const landscape = layout(28)
      expect({ columns: landscape.columnCount, rows: landscape.rowsPerColumn }).toEqual({ columns: 2, rows: 6 })
    })
  })

  describe('top padding', () => {
    it('takes the tighter Capacitor top padding when only one column fits', () => {
      setViewport(393, 852)
      expect(underCapacitor(() => layout(28)).paddingTopPx).toBe(CAPACITOR_TOP_PADDING_PX)
    })

    it('uses the ordinary vertical padding in a browser at the same size', () => {
      setViewport(393, 852)
      expect(layout(28).paddingTopPx).toBe(SINGLE_COLUMN_BLOCK_PADDING_PX)
    })

    it('does not move when a narrowing gesture drains a column under Capacitor', () => {
      // The regression: paddingTop was keyed on columnCount, so an iPad Air dropping from two columns
      // to one used to move the header mid-gesture.
      setViewport(820, 1180)
      const twoColumns = underCapacitor(() => layout(28))
      const oneColumn = underCapacitor(() => layout(2))
      expect(twoColumns.columnCount).toBeGreaterThan(1)
      expect(oneColumn.columnCount).toBe(1)
      expect(oneColumn.paddingTopPx).toBe(twoColumns.paddingTopPx)
    })

    it('matches the vertical padding wherever more than one column fits', () => {
      setViewport(820, 1180)
      const result = underCapacitor(() => layout(28))
      expect(result.paddingTopPx).toBe(result.verticalPaddingPx)
    })
  })
})
