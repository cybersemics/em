# Drag and Drop

**em** uses [react-dnd](https://github.com/react-dnd/react-dnd) for drag-and-drop, plus a thin layer of Redux state and React hooks that coordinate long press, multicursor selection, drop-zone disambiguation, hover feedback, and a quick-delete gutter. The drag-and-drop subsystem touches almost every visible thought: every `Thought` is both a drag source and a drop target, plus there are several specialized drop targets for end-of-list, child-of, cliff, and uncle insertion.

This doc covers the architecture (backend selection, state machine, zones), the hooks and components, multicursor drag, and the patches we apply to the touch and HTML5 backends.

## Architecture overview

### Backend selection

[`DragAndDropContext`](../src/components/DragAndDropContext.tsx) wraps the app in `DndProvider` and selects the backend by `isTouch`:

| Platform | Backend | Library |
|---|---|---|
| Touch (mobile, tablet) | `TouchBackend` | [`react-dnd-touch-backend`](https://github.com/react-dnd/react-dnd) |
| Desktop | `HTML5Backend` | [`react-dnd-html5-backend`](https://github.com/react-dnd/react-dnd) |

Both backends are configured with:

- `delayTouchStart: TIMEOUT_LONG_PRESS_THOUGHT` (400 ms) — how long a touch must be held before a drag begins.
- `touchSlop: TOUCH_SLOP` (10 px) — how far a touch can move before it's interpreted as a scroll instead of a drag.
- `preview: true` — render a drag preview.

The values come from [`constants.ts`](../src/constants.ts).

#### Tauri desktop shell

The desktop app runs the same web build inside a Tauri (wry) webview, so it selects `HTML5Backend` like any other desktop browser. That only works because [`desktop/tauri.conf.json`](../desktop/tauri.conf.json) sets `dragDropEnabled: false` on the window.

Left at its default of `true`, Tauri installs a native drag-and-drop handler on the webview so it can surface OS file drops as `tauri://drag-*` events. On macOS that handler overrides the webview's `NSDraggingDestination` methods (`draggingEntered:`, `draggingUpdated:`, `performDragOperation:`, `draggingExited:`) and unconditionally reports every drag as consumed, so the `WKWebView` superclass implementation never runs and WebKit never dispatches the corresponding DOM `dragenter` / `dragover` / `drop` events. Only the destination side is intercepted — `dragstart` still fires, so `beginDrag` runs and the drag appears to start, but nothing can ever be hovered or dropped. Windows (WebView2) and Linux (WebKitGTK) intercept drops the same way.

Disabling it removes that handler, so drag events reach the page normally. Nothing is lost: em never listened for the `tauri://drag-*` events, and OS file drops go back to arriving as react-dnd's `NativeTypes.FILE`, which is what the app already handles.

#### Native text drag on Android

On Android — in the Capacitor app and in Android Chrome — long-pressing selected text starts a native text drag: the browser shows the selected text under the finger and carries the drag through to `drop` and `dragend`. Left alone, the drag image is the bare glyphs of the selected text, which Android draws translucent, so they are barely visible over the text behind them. The Android System WebView also keeps the native selection menu (Cut, Copy, …) on screen over the dragged text for the whole drag, keeps the selection's caret at the dragged text, and draws its own drop caret under the finger, where the finger hides it.

`useNativeTextDrag` in [`NativeTextDragCaret`](../src/components/NativeTextDragCaret.tsx) handles this without cancelling the drag, for every Android browser (`isAndroid`), with listeners on `window` that the component attaches once on mount:

- **`dragstart`** saves the dragged text as its thought and plain-text offsets in its editable, and sets `data-native-text-drag` on the body, which the `nativeTextDrag` Panda condition uses to make every caret transparent while the drag lasts. It replaces the drag image with `dataTransfer.setDragImage`: an offscreen copy of the selected text on an opaque `bg` background in the `fg` color, which the browser paints at full opacity, offset so the finger holds it where it held the selected text. It then collapses the selection on a timeout, which dismisses the menu because Android draws it for the range ([`selection.collapse`](../src/device/selection.ts), as in [Cursor and Caret](cursor-and-caret.md)). The collapse and the removal of the copy both wait because the browser paints the drag image after `dragstart` returns. A drag of text that is not in a thought's `Editable`, such as a note, is left to the browser; a drag out of a thought that cannot be edited — one with `=readonly` or `=uneditable`, or under a context with `=options` — is cancelled.
- **`contextmenu`** (capture) is cancelled and stopped before it reaches [`useLongPress`](../src/hooks/useLongPress.ts) while the long press is on selected text. That handler blurs the editable and closes the keyboard on the way into a thought drag, which a press on selected text never becomes (`canDrag` rejects it), and doing so interrupts the native drag. The context menu can arrive just before or just after `dragstart`, so the check covers a drag in progress as well as a ranged selection that is unchanged since the touch began, which the `touchstart` listener saves with [`selection.saveRange`](../src/device/selection.ts). The selection has to be compared rather than merely present: a long press on text that is not selected makes the browser select the word under the finger before it dispatches `contextmenu`, and that press must reach `useLongPress`, which clears the word so the press can become a thought drag.
- **`dragover`** (capture) is cancelled, which clears the browser's drop caret. It is registered in the capture phase because [`ContentEditable`](../src/components/ContentEditable.tsx) stops `dragover` from propagating on a device without a coarse pointer. The drop point is taken `NATIVE_TEXT_DRAG_CARET_OFFSET` px above the finger with `document.caretRangeFromPoint`, and its rect is held in the component's state, from which it draws the drop caret, so the drop caret is the only caret on screen and the finger does not cover it. Over a thought that cannot be edited there is no drop caret, and the drop effect is `none`.
- **`drop`** (capture) is cancelled, since the browser would drop under the finger rather than at the drop caret, and would edit the editables behind Redux's back. Instead the text is moved as an edit of the thoughts' values, as [`formatSelection`](../src/actions/formatSelection.ts) does: the dragged range is extracted from a detached copy of the source thought's value and inserted at the drop offset in a copy of the target thought's value. The extracted range is wrapped in copies of the formatting elements that wholly contain it at the source (bold, italic, color, …), which extraction leaves behind, so the dragged text keeps its formatting ([`wrapInFormattingAncestors`](../src/util/wrapInFormattingAncestors.ts), as copying the selection does). A formatting tag (bold, italic, …) that the drop point is already in is unwrapped from the dragged text rather than nested inside itself, since the toolbar would not recognize the nested copy as applied and could not toggle it off. A color is resolved after the text is inserted, since the nearest color is the one that applies: a dragged color dropped into the same color is unwrapped, and one dropped into a different color is moved out of it, splitting that color around it as coloring a selection does, so the dragged text keeps its color. Since text has a single color — a text color or a background, never both — a dragged color is also moved out of a different color that enclosed it at the source, so a blue word on a yellow background keeps only the blue. Dragged text without a color takes the color at the drop point. When the dragged text sat between two spaces, one of them is removed from the source, so a dragged word does not leave a double space. The spaces at the drop point are not adjusted. The new values are written to the live editables and dispatched with `editThought`, followed by `setCursor` when the text moved to another thought. The source edit carries `mergeNext`, so the undo enhancer merges the deletion and the insertion, which are edits in opposite directions, into a single undo step. A drop outside a thought that can be edited, or onto the dragged text itself, reselects the text instead.
- **`dragend`** reselects the text if the drag was abandoned, and clears the attribute and the drop caret. The next `touchstart` clears them too, in case the browser never delivers `drop` or `dragend`.

Thought drags are unaffected. `TouchBackend` never uses native drag events, and it announces a drag with its own `dragStart` `CustomEvent` (see [react-dnd patches](#react-dnd-patches)).

### State machine: `state.longPress`

The whole subsystem is orchestrated by a single Redux state field, [`state.longPress`](../src/@types/State.ts), which is a `LongPressState` enum with these values (see [`constants.ts`](../src/constants.ts)):

- `Inactive` — no press in progress.
- `DragHold` — the user has held a thought past the long-press threshold without moving more than `TOUCH_SLOP` px. Bullet is highlighted; an alert is shown.
- `DragInProgress` — react-dnd has emitted `beginDrag` and the drag is live.
- `DragCanceled` — the drag has been aborted (e.g. user shake gesture). Hover handlers ignore further movement.

Transitions happen in:

- [`useDragHold`](../src/hooks/useDragHold.ts) → `Inactive` → `DragHold` on long-press start, back to `Inactive` on long-press end.
- The `beginDrag` handler in each drag source → `DragHold` → `DragInProgress`.
- The `endDrag` / drop / abort handlers → back to `Inactive`.

Three companion fields ride alongside it:

- `state.draggingThoughts: SimplePath[]` — the paths currently being dragged. Populated by `beginDrag`. Multi-element when multicursor is active (see [Multicursor drag](#multicursor-drag)).
- `state.hoveringPath: Path | null` — the most recent drop-target path being hovered.
- `state.hoverZone: DropThoughtZone` — `ThoughtDrop` (insert before this thought) or `SubthoughtsDrop` (drop as a child).

These are what `DropHover` and other UI components subscribe to.

Dragging near a screen edge starts frame-driven autoscrolling in [`initEvents`](../src/util/initEvents.ts), even while long press prevents native touch scrolling. When the target is the window, each edge scroll emits `em-scroll` first so the iOS elastic controller yields instead of pinning the viewport. Scrolling a nested container leaves the window's elastic controller alone.

Each drop target element (the thought rows, `DropChild`, `DropEnd` and `DropUncle`) renders `data-drop-over`: react-dnd's `isOver({ shallow: true })` for that target, which is true even on a target that rejects the drop. It names the target a drop lands on, and it is set in the same commit as the target's `isHovering`, from which `DropChild`, `DropEnd` and `DropUncle` draw their drop hover. A thought row's drop hover also needs `state.hoveringPath`, which the same hover writes first, but only when the pointer has moved (`throttleByMousePosition`). react-dnd itself moves its hover only on a `dragover`, and a drag driven by Puppeteer dispatches `dragover` only when the pointer moves. So when a hover changes the layout under a stationary pointer, e.g. by expanding a thought, the drop target that ends up under the pointer is not hovered until the pointer moves again. The Puppeteer helper [`dragAndDropThought`](../src/e2e/puppeteer/helpers/dragAndDropThought.ts) therefore records `data-drop-over` on the drop target under the pointer as it is rendered, and waits for that record before it holds or drops.

### Drag sources

There are four drag sources in the app, each implemented as a hook:

| Source | Hook | Drag item |
|---|---|---|
| Thought row | [`useDragAndDropThought`](../src/hooks/useDragAndDropThought.tsx) | `DragThoughtItem[]` (one entry per thought, supports multicursor) |
| Toolbar button | [`useDragAndDropToolbarButton`](../src/hooks/useDragAndDropToolbarButton.ts) | `{ command, zone: 'Toolbar' }` |
| Favorite | [`useDragDropFavorites`](../src/hooks/useDragDropFavorites.ts) | `[{ path, simplePath, zone: 'Favorites' }]` |
| File from OS | (handled by react-dnd-html5-backend's `NativeTypes.FILE`) | the dropped files |

All thought-source drags carry the array shape, so a single drag and a multicursor drag use the same drop logic with different array sizes.

### Drop zones

[`DropThoughtZone`](../src/@types/DropThoughtZone.ts) distinguishes the two main thought-drop semantics:

- **`ThoughtDrop`** — drop *before* the target thought (i.e. insert as the previous sibling).
- **`SubthoughtsDrop`** — drop *as a child* of the target thought.

The drop targets in the UI are:

- **Each Thought row** — a `ThoughtDrop` zone, wired by `useDragAndDropThought`.
- [`DropChild`](../src/components/DropChild.tsx) — a `SubthoughtsDrop` zone rendered inside a thought when it's empty or collapsed.
- [`DropEnd`](../src/components/DropEnd.tsx) — a `SubthoughtsDrop` zone at the end of a subthought list.
- [`DropCliff`](../src/components/DropCliff.tsx) — renders one `DropEnd` per cliff level when depth decreases by more than 1, so a thought can be dropped at any of the intermediate levels exposed by the cliff.
- [`DropUncle`](../src/components/DropUncle.tsx) — a `SubthoughtsDrop` zone for inserting before the next hidden uncle, when the immediate parent is hidden by autofocus.
- [`Favorites`](../src/components/Favorites.tsx) — its own zone, handled by `useDragDropFavorites`.

A literal note is drawn as a row of its own (see [Layout and Rendering](layout-rendering.md)), but it is never dropped into and cannot be dragged, and a drop on it is a drop on the thought it belongs to, as with a note drawn inside its thought's row by [`Note`](../src/components/Note.tsx). Its row's `ThoughtDrop` takes the path of that thought, so a thought dropped on the note is placed before it, and the note hands its hover to that thought through [`noteDropHoverStore`](../src/stores/noteDropHoverStore.ts), so the drop hover is drawn above the thought rather than between the thought and its note. The thought's `DropChild` is drawn by the note's row instead of its own, below the note, so dropping into the thought takes the place it has below the note, and a note's `canDrag` is false. These are keyed on `isNote`. Its text gets no long press props either, so a long press on a note neither starts `DragHold` nor selects the note, and is left to the browser, which on touch selects a word. The `DropCliff` below a note takes the path of the thought the note belongs to, so the drops at the end of each list after it go into that thought's contexts rather than into its `=note`. Drag and drop for notes is deferred until notes are first-class thoughts ([issue #5491](https://github.com/cybersemics/em/issues/5491)).
- [`DropGutter`](../src/components/DropGutter.tsx) — the right-edge invisible quick-archive panel; see [Quick drops](#quick-drops).

## Hooks

### `useDragAndDropThought`

Used by the [`Thought`](../src/components/Thought.tsx) component. Wires up *both* a drag source and a drop target on every visible thought. Two `useDrag` hooks (`dragSourceBullet`, `dragSourceEditable`) are returned because the bullet and the editable text need separately-stable refs.

Notable behavior in [`useDragAndDropThought.tsx`](../src/hooks/useDragAndDropThought.tsx):

- **`canDrag`** rejects drags from immovable / readonly thoughts (checked via `=immovable` / `=readonly` attributes on the thought *or its parent*) and from non-editable documents. On touch it also rejects while the multitouch latch is set, so that a two-finger trace over a thought does not begin a drag: react-dnd's `TouchBackend` initiates a drag from the primary touch and has no multi-touch rejection of its own. See [Multi-touch rejection](commands.md#multi-touch-rejection). It also rejects a press that landed on the caret, via [`pressOnCaret`](../src/stores/touchStore.ts), so native caret repositioning is not turned into a drag — the text magnifier on iOS Safari, and the paste menu on an empty thought elsewhere. On iOS 27 it also rejects a press near the start of an empty thought being edited, via [`pressInEmptyThought`](../src/stores/touchStore.ts) (see [`useLongPress`](#usedraghold-and-uselongpress) below). The backend's long-press timer fires independently of `canDrag`, so that gate and the one in `useLongPress` are both needed. It deliberately does *not* infer legitimacy from `state.longPress === DragHold`: react-dnd is not part of that state machine, the reducer explicitly permits `Inactive` → `DragInProgress` when react-dnd outruns the long press, and `DragHold` additionally waits on a React render that `beginDrag` does not — so keying on it would fail drags intermittently.
- **`canDrop`** rejects the drop if `state.longPress !== DragInProgress` (so it short-circuits when the drag has been canceled), if the parent path has the context view active (you can't drop into a context view), or if the destination is a descendant of any dragged thought (use of [`canDropPath`](../src/hooks/useDragAndDropThought.tsx), a [moize](https://github.com/planttheidea/moize)-cached helper with `maxSize: 50`, since `canDrop` runs every frame during hover). The checks live in `dropRejection`, which names the check that failed so that the [Debug Log](debug-log.md#reading-a-log) can record it when the target is hovered; `canDrop` is its negation.
- **`drop`** validates each item separately (root/EM contexts can't move out of their root; can't drop on self), animates the dragged thought's flight to a collapsed destination via [`animateDroppedThought`](../src/util/animateDroppedThought.ts), and then dispatches either `moveThought` (default) or `createThought` (when in the context view, dropping creates a new entry under the dragged context). Wraps multicursor drops in `setIsMulticursorExecuting` so undo coalesces them.
- **`hover`** is throttled by mouse position via [`throttleByMousePosition`](../src/util/throttleByMousePosition.ts) to update `state.hoveringPath` and `state.hoverZone` only when the pointer moves relative to the document, including when the page scrolls under a still pointer.
- **`endDrag`** restores scrolling and clears the drag hint synchronously, then resets `state.longPress` on the next task. Keeping the existing drag protections active through the current task prevents a click synthesized from the drag's release from moving the cursor to the dragged thought; a separate user click occurs later and is handled normally.

### `useDragAndDropSubThought`

Used by `DropChild` and `DropEnd`. Drop-only — there is no drag source. See [`useDragAndDropSubThought.tsx`](../src/hooks/useDragAndDropSubThought.tsx).

Distinguishing rules from `useDragAndDropThought`:

- `canDrop` accounts for autofocus visibility: a thought hidden by autofocus is *not* droppable, except when it's the closest hidden parent of the cursor (which gets a dedicated drop zone). Uses [`visibleDistanceAboveCursor`](../src/selectors/visibleDistanceAboveCursor.ts) to compute distance. Its checks live in the same file's `dropRejection`, as in `useDragAndDropThought`.
- The `drop` handler honors the `=drop` attribute on the parent: if `=drop/top`, the dropped thought is inserted as the *first* child instead of the last (see [Metaprogramming](metaprogramming.md)).
- Calls [`useDragLeave`](../src/hooks/useDragLeave.ts) to debounce the clear of `state.hoveringPath` (so brief flickers between adjacent drop zones don't blank the UI).

### `useDragAndDropToolbarButton`

Used by toolbar buttons in the Customize Toolbar modal. Drag source + drop target in one. The drag item carries a `Command` object plus `zone: 'Toolbar'`. The drop logic dispatches `initUserToolbar` to materialize `[EM, Settings, Toolbar]` if it doesn't exist, then either inserts the dragged command (`newThought`) or moves it (`moveThought`) to its new rank. See [`useDragAndDropToolbarButton.ts`](../src/hooks/useDragAndDropToolbarButton.ts).

### `useDragDropFavorites`

Used inside [`Favorites`](../src/components/Favorites.tsx). Each entry is both a drag source and a drop target. Drops within Favorites reorder via the `=favorite` Lexeme's contexts list (mutated in-place via `updateThoughts`). See [`useDragDropFavorites.ts`](../src/hooks/useDragDropFavorites.ts).

Drops *from* Favorites *to* the main thoughts area are handled by the regular thought drop targets, since the dragged item carries `zone: 'Favorites'` which propagates through.

### `useDragHold` and `useLongPress`

The long-press → drag coupling is subtle because both react-dnd-touch-backend and the app want to track when the user has held long enough.

[`useDragHold`](../src/hooks/useDragHold.ts) is the "make the bullet glow" / "show the alert" hook. It just wraps [`useLongPress`](../src/hooks/useLongPress.ts) and dispatches `longPress({ value: DragHold })` on start, `longPress({ value: Inactive })` on end.

[`useLongPress`](../src/hooks/useLongPress.ts) does the actual timing, but **on touch devices it does not run its own timer** — it listens for the custom `dragStart` event emitted by our patched touch backend (see [Patches](#react-dnd-patches)). This was an explicit design decision: when there were two competing timers (the backend's `delayTouchStart` and `useLongPress`'s own `setTimeout`), they could fall out of sync and produce buggy behavior. Now there is exactly one timer (the backend's), and `useLongPress` is downstream of it.

On desktop, `useLongPress` runs its own `setTimeout(delay)` because the HTML5 backend doesn't have a long-press concept.

On desktop a press ends on `mouseup`, but a native context menu takes that `mouseup`. So `start` never begins a press for a click that opens the menu: a right-click (`button === 2`), or on macOS a Ctrl+click, which is a left click there. Filtering in `start` matters because Safari 27 dispatches a Ctrl+click's `mousedown` after its `contextmenu`. `useLongPress` also ends any press in progress on `contextmenu`, which covers a press already held when a menu opens. Without these, `DragHold` outlived the click, and since [`useEditMode`](../src/components/Editable/useEditMode.ts) does not place the caret during `DragHold`, a new thought got no caret: typing went into the previous thought, and Space indented the empty new one ([issue #6406](https://github.com/cybersemics/em/issues/6406)).

`useLongPress` also calls [`allowTouchToScroll(false)`](../src/device/allowTouchToScroll.ts) on long-press start to prevent iOS Safari from initiating a scroll before drag-and-drop kicks in (see [issue #3141](https://github.com/cybersemics/em/issues/3141)). The lock blocks every `touchmove` on the page until the press ends, so an element that cannot be dragged opts out with `lockScroll: false`. [`ToolbarButton`](../src/components/ToolbarButton.tsx) does so outside customize mode, where its buttons are not drag sources, so the toolbar can still be swiped after a long press ([issue #3461](https://github.com/cybersemics/em/issues/3461)). Because the backend emits `dragStart` without consulting `canDrag`, the lock would otherwise engage for any held press on any element using `useLongPress`.

On start it bails out entirely while the multitouch latch is set. That is a second, independent guard rather than a duplicate of `canDrag`: the patched backend arms its drag timer from the primary touch and emits `dragStart` without consulting react-dnd's `canDrag`, so without it a two-finger trace would still glow the bullet and enter `DragHold`. See [Multi-touch rejection](commands.md#multi-touch-rejection).

A touch that lands on the caret never becomes a long press at all: the capture-phase touchstart listener in [`initEvents`](../src/util/initEvents.ts) latches [`pressOnCaret`](../src/stores/touchStore.ts), and `start` reads it and simply does not mark the press, so the `dragStart` event finds nothing pressed and none of the downstream effects — haptics, the scroll lock, `DragHold` — run. That press belongs to native caret repositioning — on iOS Safari the text magnifier, for any caret; elsewhere the context menu, and only on an empty thought, since a long press on a thought with text selects a word and reaches the menu that way ([issue #3763](https://github.com/cybersemics/em/issues/3763)). The check requires the point to fall *inside* the editable, so a press on the bullet still starts a drag even when the caret sits at the start of the text, and a press elsewhere on the thought's text is far enough from the caret to drag as usual. See [Cursor and Caret](cursor-and-caret.md#selectionrangestore).

On WebKit 27 that is not enough. Once a tab has shown a selection, WebKit withholds the `touchmove` and `touchend` of any touch within its 44pt hit-test padding around the caret, for the life of the tab and across reloads, so a long press there can start a drag that nothing ends: a moved finger gets no `mouseup` at the lift ([#5895](https://github.com/cybersemics/em/issues/5895)). So `initEvents` records in `sessionStorage` that the tab has shown a selection on WebKit 27, and from then on also latches `pressOnCaret` for a touch anywhere within 44px of the caret ([`selection.isInWithheldCaretZone`](../src/device/selection.ts)), editable or not. In such a tab a press on the bullet or the text near the caret no longer starts a drag.

`useLongPress` also calls `preventDefault` on the `contextmenu` event when it carries a `pointerType` of `touch` and arrives while a press is in progress, so a long press starts a drag instead of opening the native menu. Chrome for Android dispatches the same touch `contextmenu` to open its text selection menu after a double tap selects a word, and when the caret's teardrop handle is tapped. No press is in progress then, since the finger has lifted or its touch never reached the page, so `useLongPress` leaves that event alone, and the selection and the keyboard stay ([issue #6581](https://github.com/cybersemics/em/issues/6581)). A press on the caret of an *empty* thought is exempt, reading the same `pressOnCaret` latch, because there the menu is the only way to reach paste: every other route to it goes through selecting a word — a long press highlights one, and a double tap selects one and thereby sets `hasSelectionRange`, which makes [`Thought`](../src/components/Thought.tsx) withhold `longPressProps` entirely — and an empty thought has no word to select. A caret press on a thought with text (which only latches on iOS Safari) keeps the menu suppressed but skips the cleanup that follows `preventDefault` — `selection.clear` and closing the keyboard — since that cleanup exists to close the keyboard on the way into a drag, and a caret press never becomes one; running it would blur the editable and destroy the caret the press was aimed at.

When the press ends, `useLongPress` defers `onLongPressEnd` by 10 ms so that the browser's click event fires first. This lets click handlers short circuit while `state.longPress` is still `DragHold` — [`BulletPositioner`](../src/components/BulletPositioner.tsx) uses this to avoid collapsing a thought that was only being held. The ending event is forwarded to `onLongPressEnd`, so handlers can also inspect the modifier keys that were held and the event type. `useDragHold` uses it for the reverse case: with `toggleMulticursorOnLongPress` (set by [`Thought`](../src/components/Thought.tsx)) a long press ending in `DragHold` toggles the multicursor, except in two cases: when Shift or Cmd (Ctrl on non-Mac) was held, since `Thought`'s click handler has already updated the multiselect and a second toggle would deselect the thought; and when the press ended in `touchcancel` rather than `touchend`, since a cancelled touch means the system claimed the gesture — e.g. the iOS bottom-edge app switcher swipe, which delivers a `touchstart` with no `touchmove` and would otherwise falsely activate multiselect (and with it the Command Center) right before the app suspends. A press ended by a desktop `contextmenu` counts as cancelled in the same way, since the user opened a menu rather than releasing the press.

The press can outlive the element it began on. The page can scroll while a thought is held, such as to bring the cursor into view, and [virtualization](layout-rendering.md#virtualization) unmounts a thought that ends up below the viewport. The touch's `touchend` still goes to the element it began on, but once that element is detached the event no longer reaches React, so `onTouchEnd` never runs and `DragHold` outlives the finger. `start` therefore keeps the touch's target, and if the component unmounts mid-press, `useLongPress` listens for `touchend` and `touchcancel` on that detached target itself and ends the press from there. The release then selects the thought as usual.

On iOS 27, after a double tap on a focused editable, later touches on it get no `touchend`, `pointerup`, `touchmove`, `touchcancel` or `pointercancel` when the finger lifts; the `touchend` alone is flushed immediately before the next `touchstart` ([#5660](https://github.com/cybersemics/em/issues/5660), WebKit [bug 322561](https://bugs.webkit.org/show_bug.cgi?id=322561)). The second tap of a double tap is itself often never ended, wherever it lands, including on a different thought. The stuck state survives blur, refocus, backgrounding the app and reloading the page. Without a lift, a withheld tap reaches the long-press delay, the backend's timer fires `dragStart` on a lifted finger, and the next touch ends the false `DragHold`, toggling the multicursor.

Most withheld touches still get a `mouseup` when the finger lifts, tap or hold alike, so on WebKit 27 or later ([`osVersionStore`](../src/stores/osVersionStore.ts)) `useLongPress` ends a press on a `mouseup` that arrives while the press is still in progress, exactly as the `touchend` would have: before the delay the tap never becomes a long press, and after it the release selects the thought. A held finger never gets a `mouseup`. `mousedown` is no substitute, because iOS also fires it partway through a hold, and `click` is later and rarer: iOS omits it for a quick tap onto another thought. Mouse events can be retargeted to another thought (see [rapid taps](cursor-and-caret.md#rapid-taps-between-thoughts)), so the `mouseup` is heard on `window` and marks only when the press ended. Some withheld taps get no mouse event at the lift at all — seen for a tap onto another word of the thought being edited — but iOS still moves the caret when they lift, so before `DragHold` begins `useLongPress` also ends a press on `selectionchange`. A finger still down does not move the caret within the long-press delay, and once `DragHold` begins em blurs the editable itself, which is why the listener stops there. A tap inside an empty thought being edited gets neither signal: no mouse events at all, and a caret with nowhere to move. So on WebKit 27 or later the capture-phase touchstart listener in [`initEvents`](../src/util/initEvents.ts) latches [`pressInEmptyThought`](../src/stores/touchStore.ts) for a touch inside the editable that holds the caret of an empty thought, no more than `3 * DEFAULT_FONT_SIZE` right of the caret (the start of its placeholder), and `start` and `canDrag` read it just as they read `pressOnCaret`, while the `contextmenu` exemption above extends to it so a long press there opens the paste menu. Unlike `pressOnCaret` it does not cancel gestures, which commonly start over a new thought's placeholder. The zone is kept narrow so that the rest of the placeholder can still start a drag, at the cost that a stuck tap there can still activate one. Safari reports WebKit 27 only as `Version/27`, since its OS token is frozen at 18; the Capacitor app's WKWebView reports no `Version/`, so [`initialize`](../src/initialize.ts) reads the iOS version from the [Device](https://capacitorjs.com/docs/apis/device) plugin there.

### `useDragLeave`

[`useDragLeave`](../src/hooks/useDragLeave.ts) tracks how many drop targets are currently being deep-hovered (a module-level ministore, `hoverCountStore`, which `resetStores` clears between tests). When the count drops to zero, it debounces a 50 ms clear of `state.hoveringPath`. This prevents flicker when the cursor briefly leaves one drop zone before entering an adjacent one.

Because the count is shared across every drop target, only a change in `isDeepHovering` may adjust it. The hook's effect also re-runs on mount and when `canDropThought` or `hoverZone` change, and treating those as hover transitions would let a thought mounting mid-drag decrement the count to zero and blank the drop indicator while a target is still hovered. A separate unmount-only effect releases a target's contribution to the count, so a thought the layout unmounts mid-drag doesn't leak one.

### `useDropHoverColor`

[`useDropHoverColor`](../src/hooks/useDropHoverColor.ts) — small UI hook that maps the drop zone's depth to its hover color. Used by the various Drop* components.

## Components

### Thought (built-in drop target)

The `Thought` component itself is the primary `ThoughtDrop` zone. There's no dedicated "DropThought" component — the drop target wires itself onto the Thought row via `useDragAndDropThought`.

### `DropChild`

[`DropChild`](../src/components/DropChild.tsx) — drop-as-subthought target rendered inside a thought when it's empty or collapsed. Won't render for the dragged thought itself. Wrapped in [`DragOnly`](../src/components/DragOnly.tsx) so it's only present in the DOM during a drag.

### `DropEnd`

[`DropEnd`](../src/components/DropEnd.tsx) — drop-as-final-subthought target. Renders at the end of every Subthoughts list. Calculates extra height when at a cliff via [`calculateCliffDropTargetHeight`](../src/util/calculateCliffDropTargetHeight.ts), so the click target stays generous when there are no thoughts below.

`DropEnd` has special handling for sorted contexts: when the parent is `=sort/Alphabetical`, the drop hover only renders if the dragged thought would actually be sorted to the end of the list — otherwise the insertion point is shown via `DropHover` between siblings instead.

### `DropCliff`

[`DropCliff`](../src/components/DropCliff.tsx) — when the visible depth decreases by more than 1 (a "cliff" — e.g. moving from the deepest descendant of one branch back up two levels to the next sibling), a single `DropEnd` isn't enough; the user could mean to drop at any of the intermediate levels. `DropCliff` renders one `DropEnd` per cliff level, positioned by the path's depth.

### `DropUncle`

[`DropUncle`](../src/components/DropUncle.tsx) — when autofocus has hidden the immediate parent of a thought, the next visible thought may be a hidden uncle. `DropUncle` renders the drop target that lets the user drop *before* that uncle, effectively inserting after the hidden parent.

### Favorites

[`Favorites`](../src/components/Favorites.tsx) — the favorites panel; uses `useDragDropFavorites` for drag and drop within the panel.

When [`useDragHold`](../src/hooks/useDragHold.ts) recognizes a hold, the favorite marks its row until the next press. [`SidebarDrawer`](../src/components/Sidebar/SidebarDrawer.tsx) checks that mark in click capture, before its right-edge tap-to-close handler or the favorite's link can act. A browser can deliver the click after `state.longPress` has already reset, so the mark survives that transition ([#3693](https://github.com/cybersemics/em/issues/3693)). On touch the next `touchstart` clears the mark, since a release can produce a compatibility `mousedown` before its click. On desktop the next `mousedown` clears it. Desktop hold recognition also starts in capture because [`Link`](../src/components/Link.tsx) stops `mousedown` from bubbling.

### Quick drops

[`DropGutter`](../src/components/DropGutter.tsx) — an invisible 2em-wide panel pinned to the right edge of the screen, mounted only while a drag is in progress (the file's default export is `QuickDropController`, which subscribes to `state.longPress === DragInProgress` and conditionally mounts `DropGutter`).

When a thought is dropped on the gutter:

- If dragged from the main thoughts area (`zone: Thoughts`), the thought is archived via [`archiveThought`](../src/actions/archiveThought.ts) with a haptic vibration of `DELETE_VIBRATE_DURATION` (80 ms). A thought with `=readonly` is skipped. `canDrag` prevents it from being dragged itself, but it can be part of a multiselect that is dragged by another thought.
- If dragged from favorites (`zone: Favorites`), the `=favorite` attribute is toggled off via `toggleAttribute`.

When the user hovers the gutter without dropping, a contextual alert is shown (e.g. *"Drop to archive "cat""*, or *"Drop to remove cat from favorites"* when dragged from favorites). An empty thought is named *"Empty thought"* when archiving, and *empty thought* when removing from favorites. After the drop, the alert says what happened: *"Archived "cat""* for one thought, *"Archived 2 thoughts"* for several, or *"Removed 1 thought from favorites"*. When the archived thoughts have subthoughts, it counts them at all levels, e.g. *"Archived "cat" and 2 subthoughts."* If some of them are not loaded yet, it leaves out the number: *"Archived "cat" and its subthoughts."* For an already archived thought, the hint says *Drop to delete "cat"* and the alert says *Deleted 1 thought.* If the selection includes an existing `=archive`, the gutter deletes it before archiving its siblings. Mixed drops count archives and deletions separately in the hint, confirmation, and undo history. Merging into an existing archive entry counts as archiving. A single empty thought without children is reported as *Deleted empty thought*. Read-only thoughts keep their normal text and bullet styling during hover. They are left out of the count in both alerts, and the alert after the drop adds that they were not archived: *"Archived "o". "n" is read-only and cannot be archived."*

The previous `QuickDropIcon` / `DeleteDrop` / `CopyOneDrop` / `ExportDrop` icon stack has been removed; only the archive gutter remains.

### Helpers

- [`DragAndDropContext`](../src/components/DragAndDropContext.tsx) — `DndProvider` wrapping the app; selects backend by `isTouch`.
- [`DragOnly`](../src/components/DragOnly.tsx) — a fragment that only renders its children when `state.longPress === DragInProgress` (or a test flag is set). Used to skip mounting drop targets and overlays when not dragging.
- [`DropHover`](../src/components/DropHover.tsx) — the blue-bar visual indicator. Subscribes to `state.hoveringPath` and `state.hoverZone` and decides whether *this* particular drop target should render the bar. For sorted contexts, additionally compares the dragging value's `compareReasonable` order against neighbors to choose which gap to highlight.
- [`usePinDropHover`](../src/hooks/usePinDropHover.ts) — test-only latch used by `DropHover`, `DropEnd`, `DropChild`, and `DropUncle`. When `testFlags.pinDropHovers` is set, a drop hover that has been shown during the current drag stays visible until the drag ends, so e2e snapshot tests can compare multiple drop hovers in a single screenshot (see [Testing](testing.md#drag-and-drop-visualization)).

## Multicursor drag

When a user has multiple thoughts selected via the multicursor (`state.multicursors`), dragging *any* selected thought drags the entire selection. `useDragAndDropThought.beginDrag` does the assembly:

1. If a multicursor is active and the dragged thought is outside it, add it via `addMulticursor` and clear selected thoughts at other depths.
2. Build the drag item array from the resulting selection, or from the dragged thought alone when there is no selection.
3. Sort the array by document order with [`documentSort`](../src/selectors/documentSort.ts) so drops apply in the correct order.
4. Set `state.draggingThoughts` to the simple paths and dispatch `longPress({ value: DragInProgress })`.

The drop handler iterates the array and dispatches `moveThought` per item. Since drag-and-drop is not executed through the command dispatcher, it wraps the dispatch in `setIsMulticursorExecuting({ value: true, undoLabel: 'Dragging Thoughts' })` and clears it afterward. The enhancer coalesces the moves into one action-metadata patch whose label is used by Undo and Redo. Each `moveThought` rebases every stored Path that runs through the thought it moves (the cursor, the multicursors, and the Select Between range and anchor) from the old path onto the new one. On touch, the selection's paths are therefore already at the drop position when the drop ends the multiselect and the cursor lands on its first thought (see [Multicursor](commands.md#multicursor)). Otherwise the cursor would land on a dropped thought's old path, whose parent no longer contains it, and nothing below that parent would render.

A selected thought that would be a no-op at the drop position (dropping a thought on or immediately before itself — e.g. dropping the first child `b` above itself) is a valid drop target, so the drop indicator still shows and the drop is *not* aborted; that item is simply skipped while the remaining selected thoughts still move. To keep the selection in document order, the first dragged item is placed before the drop target and each subsequent item is placed after the previous one (via `getRankAfter`), so the skipped no-op still anchors the position of the items that follow it.

## Performance considerations

Drag-and-drop runs hot — `canDrop` and `hover` fire many times per second during a drag. The codebase uses several techniques to keep this cheap:

- **`DragOnly`** wraps every component that exists only to show drop targets / hover bars during a drag, so they don't mount when no drag is in progress.
- **`canDropPath`** in `useDragAndDropThought` is `moize`-memoized with `maxSize: 50` because the same `(from, to)` pair gets re-checked on every animation frame.
- **`throttleByMousePosition`** wraps the hover handlers so dispatches only happen when the pointer actually moves relative to the document, not on every event. A pointer held still while the page scrolls under it counts as moving.
- **`useDragLeave`** debounces the clear of `state.hoveringPath` by 50 ms via a module-level `hoverCountStore` so brief gaps between drop zones don't blank the UI.

## react-dnd patches

Eight patches live under [`.yarn/patches/`](../.yarn/patches), seven for the touch backend and one for the HTML5 backend. Patches stack: each patch is applied on top of the previous one's output. To create a new touch-backend patch, you must specify the correct candidate package (because there are already several layered patches):

```
$ yarn patch -u react-dnd-touch-backend
Usage Error: Multiple candidate packages found; explicitly choose one of them
```

`yarn patch` lists the candidates. Take the *last* one (the most-layered one) and pass it back in single quotes:

```
yarn patch -u 'react-dnd-touch-backend@patch:react-dnd-touch-backend@patch%3Areact-dnd-touch-backend@npm%253A16.0.1...'
```

### `react-dnd-touch-backend-npm-16.0.1-2b96ba84be.patch`

Combines two earlier efforts into one base patch:

1. Backports [react-dnd PR #3664](https://github.com/react-dnd/react-dnd/pull/3664) — fixes a bug where two taps in quick succession were collapsed into one.
2. From [em PR #3119](https://github.com/cybersemics/em/pull/3119) — restructures the touch-backend timing to remove a race condition between its internal long-press timer and a competing timer that used to live in `useLongPress`.

The substantive changes:

1. [Don't cancel a pending drag](../.yarn/patches/react-dnd-touch-backend-npm-16.0.1-2b96ba84be.patch) when `touchmove` deltas are within `this.options.touchSlop`. Logic was lifted up from later in the same function and copied from sibling functions that already respected `touchSlop`.
2. Reset `_mouseClientOffset` when a touch ends, regardless of whether drag-and-drop had started. (Previously only reset after a successful drag, which threw off the next drag's distance calculation.)
3. Emit a custom `dragStart` event on the root element when the long-press timer fires. This is what `useLongPress` listens for on touch — it lets us delete the competing timer in `useLongPress` entirely.

### `react-dnd-touch-backend-patch-0040823149.patch`

From [em PR #3138](https://github.com/cybersemics/em/pull/3138) — fixes another tap-collapse edge case: a missing `clearTimeout` was causing multiple quick taps to be interpreted as a single tap.

### `react-dnd-touch-backend-patch-2c3a2052b6.patch`

The third layered touch-backend patch. It adds **scroll-to-cancel**: if a `scroll` event fires before the drag has started, cancel the pending drag; if scroll fires *during* a drag, end the drag. Specifically:

- Adds a `handleScroll` arrow-method to `TouchBackendImpl` that clears the pending-drag timer (or calls `endDrag` if a drag is already live), then unbinds itself.
- Registers `handleScroll` on `window` from `handleTopMoveStartDelay` (the backend's "you started touching, here comes the long-press timer" handler) so the scroll listener is only active during the relevant window.
- Sets a `scrollHasBegun` flag on touchmove if the timer is still pending.
- Cleans up `this.timeout = 0` after the timer fires and at touchSlop, so the scroll handler can distinguish "drag pending" from "drag started".

This addresses the iOS Safari edge case where a vertical scroll begins before `touchSlop` is exceeded — once Safari starts scrolling, it can't be cancelled programmatically, so the drag has to bow out. The seventh patch keeps the app's own scroll-at-edge from ending the drag.

### `react-dnd-touch-backend-patch-03e51a5757.patch`

The fourth layered touch-backend patch registers capture-phase `pointerup` and `pointercancel` fallbacks for iOS WKWebView. A dragged source can be removed before its terminating `touchend` reaches the document, so these pointer events ensure the backend still drops and ends the drag instead of leaving `state.longPress` stuck at `DragInProgress`.

### `react-dnd-touch-backend-patch-3f966b38ad.patch`

The fifth layered touch-backend patch coordinates the `pointerup` fallback with the canonical `touchend` handler. `pointerup` prevents its default action immediately but defers drag completion to the next task. If `touchend` arrives normally, it cancels the fallback and ends the drag while the app's drag protections are still active; if `touchend` is missing, the fallback ends the drag on the next task. `pointercancel` continues to end immediately. The pending fallback is also canceled during backend teardown.

When a touch drag ends, application cleanup returns `state.longPress` to `Inactive` immediately so scrolling, gestures, alerts, and multicursor cleanup are restored without a timer. Before that transition, `useDragAndDropThought` sets `suppressCursorAfterTouch` in the [`touchStore`](../src/stores/touchStore.ts) store. `Editable` ignores cursor-producing compatibility events while the flag is set, and the next capture-phase `touchstart` clears it. This ties suppression to the completed touch gesture rather than assuming that the browser will dispatch its trailing click or focus before a zero-delay timer.

### `react-dnd-touch-backend-patch-12405e04e1.patch`

The sixth layered touch-backend patch makes the long-press delay honour the `DragHold` definition (held past the threshold without moving more than `TOUCH_SLOP` px), so a swipe that starts on a thought is not mistaken for a long press ([#5973](https://github.com/cybersemics/em/issues/5973)):

1. **Slop is measured from where the press began.** `handleTopMoveStartDelay` sets `_mouseClientOffset` from the `touchstart`. Otherwise the first delivered `touchmove` became the origin. The browser suppresses moves within its own slop, so that first move is already well away from the press point.
2. **The long press commits on the next animation frame.** When the delay expires, the timer schedules `handleTopMoveStart` with `requestAnimationFrame`, and it bails if `this.timeout` no longer holds its id. Touch moves are dispatched at the start of a frame, so a move the browser received before the deadline is handled before the commit and can still cancel it, as can a scroll or a `touchend`. A long press therefore starts up to one frame after `delayTouchStart`.

### `react-dnd-touch-backend-patch-21865b140f.patch`

The seventh layered touch-backend patch makes the drag work with scroll-at-edge ([#6281](https://github.com/cybersemics/em/issues/6281)). Scroll-at-edge, in [`initEvents`](../src/util/initEvents.ts), scrolls the page while the finger is held near the top or bottom edge of the screen during a drag. It stops while the finger is over the quick-delete gutter, even if the finger stays still as the delete hint appears.

1. **Scroll-at-edge does not end the drag.** A press with any movement during the long-press delay, which iOS Safari delivers on nearly every press, sets `scrollHasBegun`, so `handleScroll` would end the drag on the first scroll from scroll-at-edge. Two changes prevent this:
   - When `handleTopMove` handles a cancelable `touchmove` during a drag, it prevents its default and unbinds `handleScroll`. A cancelable move means the browser has not started a native scroll, and preventing it keeps one from starting, so every later `scroll` event is the app's own.
   - iOS can also deliver the moves of a finger that moves quickly as the drag begins as non-cancelable, so `handleScroll` first asks the app whether the scroll is its own, through an `ignoreScroll` option that [`DragAndDropContext`](../src/components/DragAndDropContext.tsx) passes to the backend. Each time scroll-at-edge scrolls the window, it records where the window landed in the [`scrollContainerStore`](../src/stores/scrollContainerStore.ts) store, and `ignoreScroll` is true for a scroll that leaves the window exactly there. A native scroll moves the window elsewhere, so it still ends the drag.
2. **The drop target follows the thoughts that scroll under the finger.** The backend finds the drop target only from a `touchmove`'s coordinates. While the finger is held still at the edge, no move arrives, so the drop target would stay on the thought the finger was over when it last moved. A `scroll` listener on `window`, `handleDragScroll`, replays the last move during a drag, at the same coordinates, through the same handlers in the order the move reaches them: the capture on the root, each drop target's handler (kept in `targetMoveHandlers`), then `handleTopMove`. `handleTopMove` keeps a copy of each real move's coordinates and target for the replay rather than the event itself, since the browser owns the event's touch lists and they are not guaranteed to still describe the finger after the event is handled. `throttleByMousePosition` compares positions relative to the document, so it lets the replayed hover through to `state.hoveringPath`.

Anything drawn over the thoughtspace during a drag would hide the thoughts beneath it from the drop target search, which uses `elementFromPoint`. The drag-and-drop alert sits at the top edge, where scroll-at-edge scrolls. [`Alert`](../src/components/Notifications/Alert.tsx) tells its `NotificationSurface` to let pointer events through for as long as a long press or drag is active, so a drag passes through it. [`PopupBase`](../src/components/PopupBase.tsx) does the same for popups by setting `pointer-events: none` for both `DragHold` and `DragInProgress`. The strips along the screen edges that disable Mobile Safari's swipe navigation also let a drag through, so the drop target at the right edge that removes a dragged favorite stays reachable beneath them (see [The cursor in the URL](cursor-and-caret.md#the-cursor-in-the-url)).

The drop hover of a thought beneath a popup at the bottom of the screen would still be hidden behind it, though. So `PopupBase` marks a popup anchored to the bottom of the screen (and not full screen) with `data-drop-above`, and [`DragAndDropContext`](../src/components/DragAndDropContext.tsx) passes the backend a `dropPoint` option. While the finger is over a marked popup, the backend searches for the drop target `DROP_ABOVE_POPUP_MARGIN` px above the popup's top edge instead of under the finger. The drop hover is drawn across the top of the hovered thought, so it always lands above the popup. Everywhere else the drop target is the one under the finger. No popup is anchored to the bottom at present: the alert was the only one, and it now sits at the top.

### `react-dnd-html5-backend-npm-16.0.1-754940d855.patch`

Single change to the HTML5 backend: removes a `e.preventDefault()` call inside the native-item drop handler. Removing it lets native drag sources (e.g. external file drops) proceed without their default behavior being suppressed at the wrong moment.
