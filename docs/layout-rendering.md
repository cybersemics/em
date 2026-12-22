# Layout Rendering Algorithm

Thoughts are not rendered as a nested DOM tree. Instead they are **a flat list of absolutely-positioned siblings** — every visible thought is a sibling `<div>` of every other visible thought, positioned via `transform: translate(x, y)`. The visual hierarchy is constructed by the x/y math, not by nesting.

This decoupling is what makes em's signature animation possible: a thought can move smoothly between any two states (different parent, different depth, different position in a context view) because no DOM hierarchy needs to be re-parented mid-animation. The same algorithm renders Normal view, Context view, and Table view.

The whole pipeline lives in [`src/components/LayoutTree.tsx`](../src/components/LayoutTree.tsx) and the hooks it composes.

## Two-pass render

Thoughts have variable heights — they wrap, they have notes, they are taller at cliffs. The browser is the only authority on their measured height. So rendering happens in two passes:

1. **Estimate pass.** The first render places every thought at a y position computed from `singleLineHeight` (an estimate based on `fontSize`, refined to the measured single-line height once any single-line thought has been rendered).
2. **Measurement pass.** Each [`VirtualThought`](../src/components/VirtualThought.tsx) measures its rendered height in a `useLayoutAnimationFrameEffect` and calls `onResize → setSize` with the actual value. [`useSizeTracking`](../src/hooks/useSizeTracking.ts) updates a `heights` map.
3. **Reposition.** The state change in `heights` triggers a re-render. [`usePositionedThoughts`](../src/hooks/usePositionedThoughts.ts) recomputes y positions using the measured heights. CSS transitions animate the y deltas into place smoothly.

The estimate is rarely far enough off to be visible, so the user almost never sees the intermediate position. The two-pass model is what lets the layout converge without snapping.

## Two lists, one ordering

Each render produces two parallel lists, both indexed by the same key:

- **`treeThoughts: TreeThought[]`** — produced by the [`linearizeTree`](../src/selectors/linearizeTree.ts) selector. An in-order traversal of all currently visible thoughts. Each entry carries depth, table-cell flags, autofocus state, the `Path` and `SimplePath`, accumulated styles, etc. Recalculated whenever Redux state changes.
- **`treeThoughtsPositioned: TreeThoughtPositioned[]`** — produced by `usePositionedThoughts`. Same shape but with `x`, `y`, `width`, `height`, `cliff`, `isLastVisible`. Recalculated when the `heights` or `widths` map changes.

The render walks `treeThoughtsPositioned`, wrapping each entry in a `TreeNode` (which mounts a `VirtualThought` plus the appropriate drop targets) inside a `TransitionGroup` so removed thoughts can fade out.

## Keys: `crossContextualKey`

A thought can be visible in multiple places simultaneously when context views are active — e.g. *cat* under both `Animals/m~/cat` and `Pets/m~/cat`. The same `ThoughtId` must produce different React keys at each occurrence, otherwise React will reuse the DOM node and animations break.

`linearizeTree` builds keys via:

```ts
const crossContextualKey = (contextChain, id) =>
  `${(contextChain || []).map(head).join('')}|${id}`
```

So the key is the concatenation of every context-view boundary's `id` plus the thought's own `id`. The `heights` map and TreeThought entries are both keyed this way.

## `linearizeTree` (the in-order traversal)

[`linearizeTree`](../src/selectors/linearizeTree.ts) recursively walks the visible tree. For each visit it produces a `TreeThought` with everything the second pass needs.

Important behaviors:

- **Sibling order comes from `rank`.** Children are read with [`getChildrenRanked`](../src/selectors/getChildren.ts), never re-sorted during the walk. A context's `=sort` preference is materialized into its children's ranks when the preference is set — see [data-model.md → Visibility and sorting](data-model.md#visibility-and-sorting).
- **Visibility gating.** A subtree is skipped entirely unless `state.expanded[hashPath(path)]` is set, so collapsed branches don't appear in `treeThoughts` at all. (The expansion model itself lives in [`expandThoughts`](../src/selectors/expandThoughts.ts).)
- **Context-view pivot.** When a thought has its context view active, the recursion pivots from "render this thought's children" to "render the *contexts* in which this thought appears" via [`getContextsSortedAndRanked`](../src/selectors/getContextsSortedAndRanked.ts). The `contextChain` accumulator is updated, which feeds `crossContextualKey`. A special early-return: if the context view has only one context, the `NoOtherContexts` placeholder is rendered instead. [`Subthought`](../src/components/Subthought.tsx) renders the placeholder outside of `linearizeTree`, so it applies the same visibility gating itself: a collapsed thought with its context view active shows nothing beneath it, like any other collapsed thought.
- **`belowCursor` propagation.** Once the cursor's `Path` is encountered during the walk, every subsequent `TreeThought` gets `belowCursor: true`. `LayoutTree` later uses this flag to exclude hidden-below-cursor thoughts from `totalHeight` so the document doesn't have a giant trailing dead zone.
- **Style inheritance.** `=children/=style` and `=grandchildren/=style` are merged into `styleAccum` (current level) and `styleFromGrandparent` (skips one level). Specific positioning properties (`marginLeft`, `paddingLeft`) accumulate down the tree so descendants stay aligned with their ancestors.
- **`=let` environment accumulation.** A context's `=let` bindings ([`parseLet`](../src/util/parseLet.ts)) are merged into the `env` that is passed down the recursion and carried on every `TreeThought`, so a descendant can name a binding defined by any ancestor and a nearer `=let` shadows an outer one. A level that defines no bindings passes the inherited `env` through by reference, so trees without `=let` never allocate one and `TreeNode`'s memoization is unaffected. See [metaprogramming.md → `=let`](metaprogramming.md#linking--cross-references).
- **Table cell flags.** Each thought is tagged with `isTableCol1` / `isTableCol2` / `isTableCol2Child` based on `=view/Table` on its parent / grandparent / great-grandparent, plus `visibleChildrenKeys` is populated on table parents so col1 width can later be computed from the children's measured widths.

The result is a flat array, in document order, with one entry per visible thought.

## `usePositionedThoughts` (x and y)

[`usePositionedThoughts`](../src/hooks/usePositionedThoughts.ts) walks `treeThoughts` once and produces the positioned list. It runs in a `useMemo` keyed on the inputs (heights, single-line height, viewport height, etc.).

Per thought:

```ts
const cliff = next ? Math.min(0, next.depth - node.depth) : -node.depth - 1
```

`cliff` is the number of levels dropped after this thought (negative). `cliff = 0` means the next thought is at the same depth or deeper; `cliff = -3` means the next thought is three levels shallower (the visible structure has fallen off a "cliff"). `cliff` drives both the cliff-padding (`cliffPadding = fontSize / 4` of extra height to make room for the trailing `DropCliff`) and how many `DropEnd`s to render between this thought and the next.

```ts
const height = heights[node.key]?.height ?? singleLineHeight + (cliff < 0 ? cliffPadding : 0)
```

Use the measured height; fall back to the estimate.

```ts
const x = fontSize * node.depth + ancestorTableWidths
```

`x` indents by 1em per level of depth, plus any table-col1 widths *above* this thought (so col2 is offset to clear col1).

`y` is accumulated from a running `yaccum`, with three special cases:

- **Table col1**: do *not* increment `yaccum`, so col2 starts at the same y as col1. Push `{ depth, y: yaccum + height }` onto `ycol1Ancestors`. This stack remembers the bottom of each col1 thought so a sibling that follows a tall col1 can clear it.
- **Returning out of a col2**: if the top of `ycol1Ancestors` is at or above the current depth, pop it and bump `yaccum` to its bottom y if needed (so the next sibling clears col1, even when col2 was shorter).
- **New-cliff anticipation**: when a brand-new thought (`!heights[node.key]`) appears at a cliff, the previous sibling is about to lose its cliff padding but hasn't been re-measured yet. Subtract `cliffPadding` from the new thought's y to anticipate the impending shift; otherwise the new thought renders at the wrong y for one frame and visibly slides up.

```ts
y = yaccum - (isNewCliff ? cliffPadding : 0)
yaccum += height (unless table col1)
```

After the loop:

- `tableCol1Widths: Map<ThoughtId, number>` — the widths of every table's col1, used as inputs to `ancestorTableWidths` further down the loop. A col1 is as wide as its widest thought, and a col1 thought that [virtualization](#virtualization) has unmounted still counts at its last measured width, since its width is kept until it leaves the tree (see [`useSizeTracking`](#usesizetracking-heights-and-widths)). Without that, the column would narrow whenever its widest thought fell below the cutoff, the col2 thoughts above it would unwrap and shorten, and the widest thought would move back above the cutoff and remount, widening the column again. That cycle never settles.
- `indentCursorAncestorTables` — captured when the cursor node is visited; drives the global horizontal autocrop (see [Indent](#indent-horizontal-autocrop)).
- `hoverArrowVisibility` — `'above' | 'below' | null`, set when the user is dragging into a sorted context and the drop position is outside the currently-rendered range. Drives the [`HoverArrow`](../src/components/HoverArrow.tsx) component.

## Scroll clamp for visible thoughts

When the cursor is deep, many ancestors and ancestor-siblings are hidden by autofocus. Their hidden heights still occupy the document's y-coordinate space, leaving large blank regions that native scrolling can move into.

`LayoutTree` keeps hidden heights in the document and computes the visible content extents. [`useClampScroll`](../src/hooks/useClampScroll.ts) receives those extents and owns scroll bounds, native scrolling, touch handling, and elastic return, and provides the temporary transform style applied by `LayoutTree`:

1. `usePositionedThoughts` provides `y` and `height` for each thought, and marks autofocus state (`show`, `dim`, `hide`, `hide-parent`).
2. `LayoutTree` reduces those positioned thoughts to the minimum top and maximum bottom among `show`/`dim` entries and passes them to `useClampScroll` as `visibleTop` and `visibleBottom`.
3. The clamp bounds are computed within the usable viewport between the toolbar bottom (`viewportTopBoundary`) and the sticky nav top (`viewportBottomBoundary`), including the navigation's bottom safe-area inset. When editing puts the nav below the viewport in normal flow, its height remains reserved at the viewport bottom. The tree's document origin is measured from its viewport rectangle plus `scrollY`, so outer safe-area padding is included; its elastic and fractional transforms are subtracted to keep the bounds stationary during animation. The bounds follow the entire displayed group, regardless of which thought is selected. A symmetric allowance (`viewportAllowance`) is measured within that usable height. The lower content extent is the greater of the last visible thought and the normal-flow footer, so the clamp does not prevent scrolling to footer controls and build information:
   - `minScrollY = max(0, layoutTreeTop + visibleTop - (viewportTopBoundary + viewportAllowance))`
   - `maxScrollY = max(minScrollY, visibleContentBottom - (viewportBottomBoundary - viewportAllowance))`
4. Both bounds are limited to the physical document's scroll range. Out-of-range scrolling is clamped immediately, except by touch on Apple devices (`hasElasticOverscroll`, true on iOS, iPadOS, and macOS). On Apple and Android touch devices, a content or footer-background swipe with an interior bound is controlled from its first `touchmove`: a non-passive listener prevents native panning, and finger travel scrolls the window within the band. On Apple devices with an interior bound, the tree sets `touch-action: none` on unfocused thought text so WebKit cannot start panning while the controller waits for 10 pixels of vertical travel. Leaving smaller moves uncancelled lets a tap focus the editor. The active editor, other editing controls and nested scrollers keep their native handling. Command gestures or multi-touch suspend the controller. When both bounds coincide with physical page edges, native scrolling remains in charge.
   - When the first move claimed for a fresh controlled Apple pan arrives at least 80 ms after touchstart, the controller waits for 10 CSS pixels of vertical travel. Then the recognition movement (up to 20 pixels) sets the origin for the rest of that drag. This avoids a jump when WebKit delivers several pixels of slow movement together. Faster starts use the full displacement. Interrupted animations and resumed stretches respond immediately. Release velocity always uses raw finger positions.
5. On Apple devices, for distance `x` beyond the visible boundary and viewport height `d`, the elastic displacement is `0.55 * x * d / (d + 0.55 * x)`. It keeps yielding with progressively greater resistance, without a hard cap. A controlled swipe keeps `window.scrollY` at the boundary during the stretch. Native pans outside that path retain their pan-recognition slop and compensate the temporary transform for the actual native scroll position; physical page edges retain their native bounce there.
6. Release velocity for a recognized pan is measured from recent touch positions over an 80 ms window ending at the latest input, using input-event timestamps. Release checks the age of that latest input separately so a short gap before lifting does not shrink the fitting window. A quadratic fit estimates the latest velocity while accounting for acceleration; two samples or nearly coincident timestamps use a linear fit. Reversing direction discards the previous direction's samples. A stationary release does not dilute the last moving velocity, and a pause of 80 ms stops momentum. This keeps handler-delivery delays from reducing release speed. Native momentum outside that path retains scroll-event velocity sampling. On Apple devices, release transfers elastic displacement and velocity to a critically damped 2 Hz spring. The derivative of the resistance curve converts finger velocity into the spring's initial visible velocity. For a controlled swipe, native scrolling is already at the boundary: the spring returns the transform to zero without a competing native return. An in-range controlled release starts inertia only after at least 10 CSS pixels (the touch slop) of finger travel in the latest direction within the recent input window. Smaller movements, including lift jitter delivered in either `touchmove` or `touchend`, preserve the release position and its fractional remainder without starting a coast. This launch threshold does not affect boundary springs or the low-speed tail of an existing coast. Eligible releases use Motion inertia with the normal UIScrollView decay (`0.998` per millisecond, approximately a 499.5 ms time constant). The coast checks fresh bounds each frame and hands off to a spring on Apple devices if it crosses a boundary. Native in-range pans outside the controlled path keep native momentum through measurements, and hand off if they reach an interior bound.
7. A new touch stops the animation at its current position. Inverting the resistance curve lets further finger travel continue from that stretch, including reversing direction. Bounds and viewport updates preserve active touches and valid animation anchors. Interrupted drags that return inside the range use the same Motion inertia. Wheel, keyboard, and deliberate viewport navigation cancel the custom animation. Window-directed drag edge autoscrolling emits the same `em-scroll` handoff so a suspended touch cannot pin that deliberate movement.

Android clamps the scroll position and momentum at the visible bounds. During a controlled pull past the top, the rows and navigation move together by 10% of the extra finger travel, up to 2.5% of the viewport height. Reversing direction takes up just that visible distance. Releasing the pull returns them with a critically damped 3.5 Hz spring. The bottom remains a hard stop. Controlling the drag from its first move prevents Chromium's compositor from repeatedly pushing past the boundary between JavaScript corrections. For swipes that stay native, such as on editing controls, the hook disables root vertical scrolling with inline `overflow-y: hidden` if released momentum crosses a visible boundary. A new touch, wheel input, keydown, deliberate `em-scroll` navigation, or hook cleanup restores the previous inline value and priority.

The hook publishes `--layout-tree-elastic-offset` on the document element. `LayoutTree` and the Android navigation bar follow the full offset. The footer and the navigation bar on Apple devices follow only negative offsets. This lets the page bottom bounce even after the thoughts have scrolled above the viewport and keeps navigation stationary during top overscroll on Apple devices. Footer and navigation measurements subtract their applied displacement so the animation cannot move its own destination. The transforms remain present at zero, and cleanup resets the shared offset.

Controlled dragging and inertia retain a precise logical scroll position. Native `window.scrollY` is set to the whole pixel below that position, and `--layout-tree-scroll-remainder` supplies the remaining upward fraction to `LayoutTree` and the normal-flow footer. The correction is always less than one CSS pixel and cannot grow the document's scrollable overflow. This avoids one-pixel steps separated by long pauses as inertia slows down. Repeated native scroll writes are skipped when that whole pixel has not changed. The sticky navigation does not receive the fraction. Footer measurements subtract both applied offsets so neither changes the bounds. A new touch preserves the precise position; a boundary spring incorporates the rounding difference into its initial offset and returns to a whole-pixel anchor. The fraction may remain at rest to avoid an end-of-coast snap; deliberate navigation and cleanup reset it.

The controller must prevent native panning at the beginning of a bounded content swipe, rather than trying to cancel it when the custom spring starts. Otherwise UIKit's native bounce can continue moving the page underneath the JS transform, while scroll-event corrections repeatedly restore the page position. These updates cross different rendering threads, and the hidden height above deeper selections increases the compensation between document and visible-boundary coordinates. Instant `scrollTo` cannot establish exclusive control: [iOS 27 preserves native momentum across those calls](https://github.com/WebKit/WebKit/commit/d390890aae723e08d30bff8afbf72785e7cbaa87), and WebKit also preserves an active negative bounce when asked to scroll to zero. No native plugin is used for this controller.

The resistance formula is the [observed UIScrollView curve reproduced with UIKit Dynamics](https://holko.pl/2014/07/06/inertia-bouncing-rubber-banding-uikit-dynamics/). The spring preserves position and velocity as recommended in [Apple's Designing Fluid Interfaces](https://developer.apple.com/videos/play/wwdc2018/803/). UIKit's complete bounce implementation and spring parameters are private: the 2 Hz return is an approximation, and Chrome device emulation cannot validate native Safari bounce or exact iOS feel.

Users can scroll to any displayed thought, the footer, and approximately `0.8 * usableViewportHeight` beyond the visible thought band.

## Color Picker shift

The open [`ColorPicker`](../src/components/ColorPicker.tsx) is rendered inside the toolbar and extends it down over the thoughts, below the fixed top padding of the content, so without extra room the first thought could never be scrolled out from under it ([#6057](https://github.com/cybersemics/em/issues/6057)). [`Toolbar`](../src/components/Toolbar.tsx) publishes the picker's height as `viewportStore.colorPickerHeight` while it is open (0 when closed or when the toolbar unmounts). `useColorPickerShift` in `LayoutTree` translates the tree down by that height, ahead of the clamp's transform, and scrolls by the same amount after emitting `em-scroll`, so the thoughts stay where they are. On close the counter-scroll cannot go above the top of the page: thoughts within the picker's height of the top return to their usual position. `useColorPickerShift` slides them there by animating the container's transform from where they were, rather than letting them jump.

## Indent (horizontal autocrop)

As the cursor descends, the entire tree slides left so the cursor stays roughly center-screen, and table-col1 widths are absorbed.

```ts
indent = indentDepth * 0.9 + indentCursorAncestorTables / fontSize
```

`indentDepth` is `cursor.length` minus 2 or 3 (depending on whether the cursor is on a leaf), so the indent only kicks in once the cursor has descended past the second level. The `0.9` multiplier is intentionally less than 1 — it under-shifts the tree by 10% per level so the user keeps a visual sense of depth. (Going to 1.0 makes deep navigation feel completely flat.)

`indentCursorAncestorTables` was captured during the position pass; it adjusts the indent based on whether the cursor is in col1 (extra 1em), col2 (offset by col1 width minus 3em), or a col2 child (offset by col1 width minus 4em).

The indent is applied as `transform: translateX(${1.5 - indent}em)` on the inner container with a slow CSS transition (`durations.layoutSlowShift`). A matching negative `marginRight` keeps thought widths from being clipped during the shift.

## Virtualization

`LayoutTree` computes `viewportBottomOffset = spaceAbove + singleLineHeight * 5` and passes it with `innerHeight`. Each `TreeNode` combines those stable values with the current `scrollTop` to get the bottom virtualization boundary:

```ts
viewportBottom = max(scrollTop, 0)
               + innerHeight
               + spaceAbove
               + (singleLineHeight * 5) // overshoot, so a small scroll doesn't reveal blanks
```

Each `TreeNode` subscribes to `scrollTopStore` with a selector that returns only whether that thought is beyond the boundary. Most scroll updates leave this boolean unchanged, so they do not rerender `LayoutTree`, `TransitionGroup`, or the full thought list. For viewport virtualization, a `TreeNode` returns `null` when it is below the cursor, is not the cursor itself, and its `y` is more than one estimated thought height beyond `viewportBottom`. A thought that was virtualized and then rendered again while `scrollTop` and `innerHeight` stayed the same is not virtualized again until one of them changes. That guard keeps a layout feedback loop from forming: when the layout above a thought depends on whether that thought is rendered, as a table's col1 width once did, unmounting it can move it back above the cutoff, and remounting it can push it back below, indefinitely, until React aborts with "Maximum update depth exceeded" (error #185). Every such cycle needs a second unmount at the same viewport, so the guard breaks it whatever closes it. It remains in `treeThoughtsPositioned` so crossing the boundary can render it without rebuilding the list, while the fixed container height keeps the document height stable.

Autofocus also lets `TreeNode` return `null` once a hidden thought has faded out and `heights` records its hidden measurement. This keeps WebKit from restyling hidden placeholders on each elastic scroll frame. The row keeps its measured height so the visible thoughts stay in place. Dragging and the cursor's uncle are exceptions that keep drop targets available.

## `useSizeTracking`, `heights` and `widths`

[`useSizeTracking`](../src/hooks/useSizeTracking.ts) keeps two state maps keyed by `crossContextualKey`: `heights` holds `{ height, isVisible, cliff }`, and `widths` holds the measured width of each thought. Widths are kept apart because only table col1 reads them, to size the column (see `tableCol1Widths` above), while every other consumer reads heights and treats an entry in `heights` as a measured thought. `setSize` is the entry point — it's passed into every `VirtualThought` as `onResize`.

Two details:

- **Height clipping by `fontSize / 8`.** Each measured height is reduced by `fontSize / 8` before storage. Why: thoughts use a `clipPath` to avoid accidental caret-snap to the line above/below when a click lands on a 1px boundary. The clipPath leaves a gap; the small height reduction overlaps thoughts by exactly that gap, eliminating it visually.
- **Size cleanup.** `TreeNode` calls `onResize` with `height: null` when the row crosses the bottom virtualization boundary or leaves the tree. `useSizeTracking.removeSize` then deletes its entry from `heights`. The width stays in `widths` until `TreeNode` unmounts and calls `removeWidth`. An `unmounted` ref prevents racing setState after the parent has already gone.

`useSingleLineHeight` (in `LayoutTree.tsx`) finds the smallest measured height in `heights` that's close to `fontSize * 2` and uses that as the canonical single-line height for unmeasured thoughts. Cached in a ref so it doesn't reset to the estimate when single-line thoughts scroll out of view.

## `VirtualThought` — when does it re-measure?

[`VirtualThought`](../src/components/VirtualThought.tsx) re-measures its height when:

- The thought first mounts.
- The `value` prop changes.
- The cursor moves (subscribed via `useSelectorEffect(updateSize, selectCursor, isEqual)`).
- The thought's style changes (subscribed via `useSelectorEffect`).
- The viewport's `innerWidth` changes.
- `autofocus`, `crossContextualKey`, `id`, or `isVisible` change.

`offsetHeight` is used on touch (avoids transform-induced fractional pixels); `getBoundingClientRect().height` on desktop.

## Render tree

```
div                                              (outer)
  HoverArrow                                     (drop arrow when dragging into a sorted context off-screen)
  div                                            (inner; translateX for indent, slow CSS transition)
    BulletCursorOverlay                          (rendered separately so cursor moves don't re-render every thought)
    TransitionGroup
      for each thought in treeThoughtsPositioned
        TreeNode                                 (absolute positioning via inline style)
          VirtualThought                         (measures height, calls onResize)
          DropChild | DropEnd | DropCliff | DropUncle  (drag-only)
```

## Table view

Tables are rendered by the same algorithm; the differences live in three places:

1. **`linearizeTree` flags each thought.** `isTableCol1` if the parent has `=view/Table`; `isTableCol2` if the grandparent does; `isTableCol2Child` for one level deeper. `visibleChildrenKeys` is populated on the table parent so col1 widths can later be computed from measured children.
2. **`usePositionedThoughts` does the column placement.** As above: col1 doesn't advance `yaccum` (so col2 starts at the same y); `ycol1Ancestors` stack keeps track of col1's bottom y so the next row clears it. `tableCol1Widths` is built per-table and consulted by descendants for `ancestorTableWidths` (which feeds `x`).
3. **`indentCursorAncestorTables` provides the cursor-aware horizontal shift.** When the cursor is in col1, col2, or a col2 child, the global `indent` is adjusted so the user stays oriented: a tap into col2 shifts the tree left by col1's width minus 3em, so col1 stays visible but col2 moves toward center.

Worked example:

```
- a
  - =view
    - Table
  - b
    - b1
    - b2
  - c
    - d
      - e
```

`isTable`: a; `isTableCol1`: b, c; `isTableCol2`: b1, b2, d; `isTableCol2Child`: e.

When `b` is positioned, `yaccum` is *not* incremented; `b1` is placed at `(x = fontSize * 2 + b.width, y = b.y)`; `b2` at `(x = fontSize * 2 + b.width, y = b1.bottom)`. When the loop reaches `c`, `ycol1Ancestors.pop()` returns `b`'s `{ y: b.bottom, depth: b.depth }`; if `b.bottom > yaccum` (i.e. col1 was taller than col2), `yaccum` is bumped to `b.bottom` so `c` clears the previous row. `c` is then positioned at `(x = c.depth * fontSize, y = yaccum)`. Nested col2 rendering (e.g. `d/e`) accumulates col1 widths via `tableCol1Widths`, allowing arbitrarily nested tables.

## `useNavAndFooterHeight` and `spaceBelow`

[`useNavAndFooterHeight`](../src/components/LayoutTree.tsx) measures the toolbar/breadcrumb nav and footer heights via `getBoundingClientRect` after every render, and sets state only when a height has changed, so an unchanged measurement does not schedule another render. The container reserves `spaceBelow = viewportHeight - navAndFooterHeight - CONTENT_PADDING_BOTTOM (153px) - singleLineHeight` so that closing the virtual keyboard doesn't force a scroll-position change — the document still has at least one viewport's worth of slack at the bottom.

## `useLayoutTreeTop`

A small layout effect that writes the LayoutTree's top y (offset + Color Picker shift) into `viewportStore.layoutTreeTop`. Used by `scrollCursorIntoView` to convert layout-local thought `y` coordinates into document coordinates. The offset is summed up the chain of offset parents, because the LayoutTree's own `offsetTop` is relative to a parent that starts below the safe-area inset at the top on iOS Capacitor. It is a layout effect so that the value is set before the cursor overlay, a child of LayoutTree, checks the cursor on mount: React runs a child's passive effects before its parent's, so a passive effect here would leave `layoutTreeTop` at 0 for that check, and a cursor in plain view would be measured as behind the toolbar and scrolled.

## Scrolling the cursor into view

[`scrollCursorIntoView`](../src/device/scrollCursorIntoView.ts) scrolls the minimum amount needed to clear the toolbar above and the navbar (or virtual keyboard) below. [`getVisibleBounds`](../src/device/getVisibleBounds.ts) measures that part of the viewport, and the find bar scrolls its current match into the same part. [`useScrollCursorIntoView`](../src/hooks/useScrollCursorIntoView.ts) calls it two ways: directly when the cursor's `y` or `height` changes, and through [`scheduleScrollCursorIntoView`](../src/device/scheduleScrollCursorIntoView.ts) when the editing value changes — the cursor's rank can move as it is edited, e.g. toggling bold in a long, sorted context.

Because the open Color Picker is part of the toolbar's rect, `scrollCursorIntoView` already clears it. Opening the picker does not change the cursor's `y` or `height`, though, so `LayoutTree` calls `scrollCursorIntoView` itself when `viewportStore.colorPickerHeight` becomes nonzero. It passes a `marginAbove` of two single-line heights, so the cursor is also scrolled when it is uncovered but within two lines of the picker, and lands that much further below it. The effect is declared after `useColorPickerShift` and `useLayoutTreeTop`, so it runs after the shift has been compensated and `layoutTreeTop` includes it. It then waits two animation frames before scrolling, because WebKit completes a smooth scroll requested in the same frame as the instant counter-scroll immediately instead of animating it. In Mobile Safari with the keyboard open, the toolbar's position is emulated by [`usePositionFixed`](../src/hooks/usePositionFixed.ts), and its rect lags behind a scroll until the next scroll event. In that case `scrollCursorIntoView` takes the toolbar's height as its bottom. Moving the cursor to a thought partly under the picker scrolls it out on mousedown, before the mouse is released, so the click is dispatched to the common ancestor of the press and release targets rather than to the thought. [`Content`](../src/components/Content.tsx) therefore records whether a press began on a thought, and does not treat its click as a click on empty space, which would close the dropdowns.

The scheduled path defers to the next tick before reading the cursor's size, because `editingValueStore` subscribers run synchronously and would otherwise close over a size from before the render ([#3083](https://github.com/cybersemics/em/issues/3083)), and then throttles to 400 ms. A cursor scroll can therefore be waiting in three places at once: the tick before it reaches the throttle, the throttle's trailing call, and the 10 ms retry that `scrollIntoViewIfNeeded` arms while `preventAutoscroll` is in progress (see [cursor-and-caret.md → `preventAutoscroll.ts`](cursor-and-caret.md#preventautoscrollts)). `scheduleScrollCursorIntoView.cancel()` clears all three; cancelling the throttle alone leaves a timer that has not fired yet free to re-arm it.

[`scrollTo`](../src/device/scrollTo.ts) cancels before it scrolls. Its callers — Escape, Home, opening a modal, the footer, the tutorial's scroll-up button — are all deliberate moves of the viewport, so a cursor scroll queued before one of them is stale; without the cancel it lands up to 400 ms later and undoes the scroll that was just asked for. Escape and Home are the sharp cases, since clearing the cursor is itself what schedules the pending scroll. New code that repositions the viewport on purpose should go through `scrollTo` for the same reason. Both `scrollTo` and an actual `scrollCursorIntoView` navigation emit `em-scroll` before moving the window, allowing an active elastic animation to yield instead of restoring its previous anchor. The visible-thought clamp in [`LayoutTree`](../src/components/LayoutTree.tsx) correctly bypasses that cancel path because it is not an intentful navigation command; it only corrects out-of-range native scrolling.
