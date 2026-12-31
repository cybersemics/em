# Commands

There are about 80 commands within the app that are available to the user for editing, navigating, and other activities. Each can be activated with a toolbar button, keyboard shortcut, and/or gesture. The Command Universe brings up a list of all commands on desktop (Command/Ctrl + P).

Source of truth: [`../src/commands/`](../src/commands).

## Architecture

Every command is a single object that implements the [`Command`](../src/@types/Command.ts) interface, exported from a file under [`src/commands/`](../src/commands). The barrel file [`src/commands/index.ts`](../src/commands/index.ts) re-exports all of them, and [`src/commands.ts`](../src/commands.ts) imports the barrel as `* as commandsObject`. There is no registration step — adding a `*.ts` file to `src/commands/` and exporting it from the barrel is enough for the new command to participate in keyboard, gesture, toolbar, and Command Universe activation.

### Command shape

The minimal shape ([`Command.ts`](../src/@types/Command.ts)):

```ts
interface Command {
  // required
  id: CommandId
  label: string
  exec: (dispatch, getState, e, { type }) => void | Promise<void>
  multicursor: boolean | { /* see below */ }

  // optional
  description?: string | (state) => string
  keyboard?: Key | Key[] | string
  gesture?: Gesture | Gesture[]
  canExecute?: (state) => boolean
  isActive?: (state) => boolean
  svg?: (icon) => React.ReactNode
  // ...and more
}
```

A real example, abridged from [`pin.ts`](../src/commands/pin.ts):

```ts
const pinCommand = {
  id: 'pin',
  label: 'Pin' as const,
  labelInverse: 'Unpin',
  description: 'Pins open a thought so its subthoughts are always visible.',
  keyboard: { key: 'p', meta: true, alt: true },
  svg: PinIcon,
  canExecute: state => !!state.cursor || hasMulticursor(state),
  multicursor: {
    onComplete(filteredCursors, dispatch) {
      dispatch(alert(`Pinned ${pluralize('thought', filteredCursors.length, true)}.`))
    },
  },
  exec: (dispatch, getState, e, { type }) => {
    /* dispatch pin() */
  },
  isActive: state => !!isPinned(state, head(/* ... */)),
} satisfies Command
```

The `satisfies Command` and the `as const` on the label are load-bearing rather than stylistic. Annotating the constant `: Command` instead would type it as the interface, discarding what each command actually says about itself; `satisfies` checks the object against the interface while keeping the inferred type. The label needs `as const` on top of that, because the interface types `label` as `string` and that contextual type widens the literal even under `satisfies`. Together they let [`CommandLabel`](../src/@types/CommandLabel.ts) be derived as the union of every command's label, the same way [`CommandId`](../src/@types/CommandId.ts) is derived from the barrel's keys, so neither type has to repeat what the commands already declare. A command that skips either one widens its label to `string` and collapses that union. Rather than let that pass silently, `CommandLabel` resolves to a message naming the fix, so every call site that passes a label fails to compile and reports it.

`exec` receives the Redux `dispatch`, a `getState` thunk, the event that triggered the command, and a `{ type }` field that is `'keyboard'`, `'gesture'`, `'toolbar'`, `'commandUniverse'`, `'commandCenter'`, or `'systemMenu'` so the command can adapt its behavior (e.g. `pin` shows an alert only when triggered via keyboard, since the toolbar already gives visual feedback).

A command bound to an array of keyboard shortcuts also receives `keyboardIndex`, the index within that array of the shortcut that was pressed (`undefined` when the command was not activated by one of its own keyboard shortcuts). This lets one command cover a family of related shortcuts: `applyColor` maps Command/Ctrl + Option/Alt + *n* and Option/Alt + *n* to the *n*th text and background swatch of the [`ColorPicker`](../src/components/ColorPicker.tsx). Since only the first shortcut of an array is displayed, such a command can set `keyboardDisplay` to a single `Key` representing the whole range (`applyColor` displays `Cmd + Option + 0-8`).

### Discovery and indexing

At startup, [`commands.ts`](../src/commands.ts) flattens the barrel into `registeredCommands: Command[]`. Everything that lists commands or matches input against them reads `globalCommands` instead, which is the registered commands unless a test has stubbed them (see [Stubbing the global commands](#stubbing-the-global-commands)). `index()` builds three indices:

- **`commandKeyIndex`** — `hash(keyboard) → Command`. Used by `keyDown` for O(1) shortcut lookup.
- **`commandIdIndex`** — `id → Command`. Used by `commandById(id)`. Use this only when the id is dynamic; otherwise prefer a static import.
- **`commandGestureIndex`** — `gestureSequence → Command`. Used by `handleGestureEnd` for O(1) gesture lookup.

The key and gesture indices are built from `globalCommands`. The id index is built from the registered commands, since `commandById` is only called with the ids of registered commands.

If two commands share the same keyboard hash, `index()` logs a `console.error` at startup naming both — so collisions surface early.

### Stubbing the global commands

A snapshot of a command list, such as the Gesture Menu, would otherwise change whenever a command is added, removed, or renamed. A Puppeteer test can replace the global commands with a fixed list by preloading [`testFlags.stubCommands`](../src/e2e/testFlags.ts) with plain data (`label`, `gesture`, `keyboard`, `description`), from which `commands.ts` builds inert commands. An icon is a component and cannot be preloaded, so a stub with `icon: true` is drawn with the Favorites icon, a real icon so that the snapshot covers the standard icon layout, and the same one for every stub so that redrawing any other icon does not change the snapshot. An entry can instead be the id of a registered command to keep, such as `cancel` and `openMobileCommandUniverse`, which the Gesture Menu always lists after the commands that match the gesture. `globalCommands` is computed once when `commands.ts` loads, so the flag must be set before the app starts; [`useTestFlags`](../src/e2e/puppeteer/helpers/useTestFlags.ts) preloads it for every test in a describe block, before shared setup opens the page. The stubs replace the registered commands everywhere `globalCommands` is read: the Gesture Menu, Command Universe search results, keyboard shortcuts, and gestures. The Command Universe's default views, grouped by category or sorted by label, are built from `COMMAND_DIFFICULTIES` at startup and still show the registered commands.

Two readers keep using the registered commands: `commandById`, as above, and the guard in [`useCommandList`](../src/hooks/useCommandList.ts) that every registered command with a current-platform shortcut belongs to a group in `COMMAND_DIFFICULTIES` unless it is hidden from Help, since it checks the code rather than what a test displays.

### Keyboard activation

The global `keyDown` handler (registered by [`initEvents.ts`](../src/util/initEvents.ts)) hashes the event with `hashKeyDown(e)`:

```
((mac ? meta : meta|ctrl) ? 'META_' : '') + (alt ? 'ALT_' : '') + (mac && ctrl ? 'CONTROL_' : '') + (shift ? 'SHIFT_' : '') + key.toUpperCase()
```

Hashes are uppercased, modifier-prefixed strings — so `Cmd+Shift+P` becomes `META_SHIFT_P`. On Mac only Command sets `META_`, since Control has its own `CONTROL_`: otherwise Control + E alone would hash as Command + Control + E and run Extract Subthought. `commandKeyIndex[hash]` resolves the command in O(1).

The key itself is resolved from `e.keyCode` first, falling back to `e.code` and then `e.key`. The indirection exists because macOS composes Option + N, E, I, U, and `` ` `` as dead keys, which corrupts `e.key` (`'Dead'` in Chrome, `'~'` in Safari) and `e.keyCode` (192, the tilde key) alike — so the Option chords, and only those, consult `e.code` for the physical key. `e.keyCode` stays ahead of it so that a layout reporting a letter's keyCode faithfully keeps resolving through it, as AZERTY does in reporting keyCode 65 for the physical `KeyQ`.

`Key.control` is the only modifier whose physical key differs by platform beyond the usual Command/Ctrl and Option/Alt substitution: on non-Mac platforms Ctrl already serves as `meta`, so `control` falls back to Shift and `hashCommand` emits `SHIFT_` for it. `heading0`–`heading5` are therefore Command + Option + Control + *n* on Mac and Ctrl + Alt + Shift + *n* elsewhere, which keeps them distinct from the text color shortcuts (Command/Ctrl + Option/Alt + *n*). `parseCommandShortcut`, which lets the Command Universe be searched by shortcut, applies the same platform mapping, so typing a command's shortcut exactly as it is displayed always resolves to that command.

The handler also:

- Skips while the Command Universe is open (`state.showCommandUniverse`).
- Skips when a modal is showing, *unless* the command has `allowExecuteFromModal: true` (e.g. navigation commands that should still work).
- Calls `e.preventDefault()` before dispatching, *unless* `command.permitDefault` is set. (`command.preventDefault` forces a preventDefault even when `canExecute` returns false.)
- Routes through `executeCommandWithMulticursor`, which short-circuits to `executeCommand` if no multicursor is active.

`keyDown` is a `window` listener, so a React handler that calls `stopPropagation` shadows every command bound to that key. [`Note`](../src/components/Note.tsx) does exactly that for the keys that navigate its own contenteditable — Escape and ArrowUp exit the note, Backspace deletes an empty one and only edits the text of a non-empty one, ArrowDown moves the cursor down — so it only claims a keypress that carries no command modifier. A chord that includes Command/Ctrl or Option belongs to a command rather than to the note, and is left to propagate ([issue #4954](https://github.com/cybersemics/em/issues/4954)). Keeping Backspace in a non-empty note is what stops `deleteEmptyThoughtOrOutdent`, which only checks that the caret is at offset 0, from merging, deleting, or outdenting the note's thought ([issue #6345](https://github.com/cybersemics/em/issues/6345)).

The [find bar](../src/components/FindBar.tsx) claims its keys the same way. Its input stops the keys that operate it: Enter and Shift + Enter without other modifiers, which step through the matches, Escape, which moves the cursor to the current match, and Command/Ctrl + F, which selects the query. It also stops every key that edits the query or moves its caret as it would in any text field, since most of them are bound to commands: a typed character, including one typed with Option on macOS or AltGr elsewhere, so that Space does not Indent; Backspace and Delete, so that Backspace does not Delete Empty Thought; the arrow keys with any modifiers; the text field's own Select All, Cut, Copy, Paste, Undo, and Redo, so that Command + C does not Copy Cursor; and on macOS, Control with a letter, which a text field binds to moving the caret and deleting. In the desktop app the text field's own shortcuts then reach the Edit menu, which performs them in the query: its native Select All, Cut, Copy, and Paste, and em's Undo and Redo, which undo and redo a text field while it has the focus (see [System menu](#system-menu)). A key of an input method's composition is stopped whole, so that the Enter that confirms a composition does not step and the Escape that cancels it does not close the find bar. Any other keystroke propagates to `keyDown`. Once `keyDown` has decided to execute a command, after its checks for a modal and a Command Universe, it triggers `commandEmitter`'s `command` event, on which the find bar moves the cursor to the current match and closes, synchronously, so that the command's `canExecute` and `exec` read the new cursor. The same event moves the cursor before a command chosen from the toolbar or the system menu executes. A command that cannot execute on the match, such as Indent on a first child, still moves the cursor there. The input also stops its `beforeinput` events, which the global `beforeInput` would otherwise treat as Space to Indent on an empty thought.

There's a special case in `beforeInput` for `newThought` and `indent` to handle iOS auto-capitalization: the Enter / space character is prevented in the `beforeinput` event rather than `keydown` ([issue #3707](https://github.com/cybersemics/em/issues/3707)). Another branch in `beforeInput` handles Android: soft keyboards report the space keydown as `keyCode 229` (`'Unidentified'`), so it never matches the `indent` command in `keyDown` and `keyCommandId` is never set — the branch catches the `beforeinput` `insertText` of a single space over an empty thought and dispatches `indent` directly ([issue #4178](https://github.com/cybersemics/em/issues/4178)). Space-to-indent reads the thought's emptiness from `editingValueStore`, which holds the cursor thought's value even while the caret is in its note, so a space typed in a note must be told apart by `state.noteFocus`: `keyDown` returns before executing `indent` under `noteFocus`, and both `beforeInput` branches require `!state.noteFocus`, so the space is always inserted into the note ([issue #5969](https://github.com/cybersemics/em/issues/5969)). The check cannot live in `indent`'s `exec`, because `executeCommandWithMulticursor` sets the cursor on each selected thought before calling it, and `setCursor` clears `noteFocus`.

Native undo/redo is intercepted before `beforeInput` sees it: `initEvents` hands every `beforeinput` to `nativeHistory.beforeInput` in [`device/nativeHistory.ts`](../src/device/nativeHistory.ts) first. That module owns all of em's handling of WebKit's history, and delegates to `handleNativeHistory` in `commands.ts` to dispatch em's own undo/redo. It leaves the history events of a text field, such as the search box of the Command Universe, to the browser: a text field keeps its own undo history, so undo there undoes the text field rather than the thoughtspace behind it ([issue #6214](https://github.com/cybersemics/em/issues/6214)). The webview keeps one undo history for the whole page, though, so once the text field has nothing of its own left to undo, its undo reaches the typing of a thought. While a text field has the focus, such a history event is prevented and em's history is left as it is. iOS shake-to-undo and the three-finger swipe fire a cancelable `beforeinput` with `inputType` `historyUndo` / `historyRedo` rather than a `keydown`, so the Cmd+Z path never sees them. Left to run natively, the browser mutates the contenteditable directly and bypasses em's undo, leaving the DOM out of sync with Redux ([issue #3954](https://github.com/cybersemics/em/issues/3954)). The branch prevents the native operation and dispatches em's `undo` / `redo` instead. WebKit dispatches that `beforeinput` only while *its own* undo stack has a step, and it registers a step only for edits it performed itself; since em applies most edits by re-rendering the editable from Redux rather than through the browser's editing commands, that stack holds far fewer steps than em's history. Preventing the event does not stop WebKit from advancing its position through the stack either, so the gestures would run out while em still had plenty to undo, and iOS would handle the gesture itself and report "Nothing to Undo" ([issue #4984](https://github.com/cybersemics/em/issues/4984)). Advancing that position is reversible, so the branch replays the gesture and immediately inverts it — both replays prevented, and neither routed to em a second time — which leaves a step on either side of the position for as long as WebKit holds any step at all, and undo and redo gestures keep arriving. Unlike anchoring a step with an `insertHTML` as `formatSelection` does ([issue #4637](https://github.com/cybersemics/em/issues/4637)), the replay mutates no DOM and discards no redo steps. It has nothing to recycle when the step the gesture consumed belonged to an editable that em's undo has since unmounted — undoing the last thought does exactly that, and WebKit drops such a step rather than making it redoable — so the replay dispatching no `beforeinput` of its own is the signal to anchor a fresh step in the editable that is focused now, by typing a space and deleting it again under `suppressChange` in the [`editableSyncStore`](../src/stores/editableSyncStore.ts) store so that the thought is left as it was. A second replay then makes the anchored step redoable as well as undoable. It is skipped outside iOS Safari, the only place a native history gesture arrives as a `beforeinput` at all. Like `keyDown`, it first triggers `commandEmitter` to flush the pending throttled edit — editing dispatches `editThought` on a throttle, so without the flush a native undo mid-edit would undo the *previous* step and let the in-progress edit commit afterwards, duplicating text ([issue #4477](https://github.com/cybersemics/em/issues/4477)). It also dispatches them with `cursorAtEnd`, which makes `undoReducer` / `redoReducer` set `cursorOffset` to the end of the restored thought instead of restoring the offset captured before the undone action — that offset is wherever the cursor was placed when the thought was entered (the tap position, or `0`), which would leave the caret away from the restored word, typically at the beginning of the thought. Only the native path opts in; Cmd+Z and the toolbar keep the word-processor behavior of restoring the cursor to where it was. Placing the caret in the DOM is left to `useEditMode`, which re-runs on the `editableNonce` bump that the undo triggers — the re-render replaces the editable's `innerHTML` and destroys the caret, and the hook sets it again from `cursorOffset`. This is why the hook's `editMode` condition must reflect the *real* keyboard state; see [Edit mode across a momentary blur](cursor-and-caret.md#edit-mode-across-a-momentary-blur).

The replay keeps undo gestures arriving, but it cannot be relied on for redo: any step it leaves on the redo side belongs to the editable that em's undo has just re-rendered, and the native redo gesture is not delivered without a live step there — iOS confirms the gesture with its own "Redo" overlay while nothing is restored ([issue #5575](https://github.com/cybersemics/em/issues/5575)). `nativeHistory` puts a fresh step there: it inserts an empty marker into the editable and immediately undoes it natively, moving that step onto the redo stack. The DOM effect is immaterial — the insert is undone before the function returns, and `suppressChange` in the [`editableSyncStore`](../src/stores/editableSyncStore.ts) store hides both mutations from the Editable change handler, so no edit is recorded and the editable is not re-rendered. It does so after every native gesture em handles in Mobile Safari, whichever route the gesture arrived by, because a step is not only missing after the first prevented undo but goes *stale* after every one: em's undo re-renders the editable the step points at, and WebKit silently discards a step whose DOM the re-render replaced, dispatching nothing when the next gesture arrives. For the same reason the call is deferred past the re-render, by `SWIPE_REGISTER_DELAY` on the touch route — which runs at `touchend`, long before it — and by a bare task on the `beforeinput` route, which already arrives late enough. Registration needs a focused editing host, and em's editing hosts are the thoughts themselves, so undoing the creation of the only thought would leave the route with nowhere to register and nowhere to be delivered. `nativeHistory` supplies one that always exists: a 1px transparent `contenteditable` appended to the body, focused only when the insert finds no editable selection. `inputmode=none` keeps the software keyboard shut when it takes focus and `pointer-events: none` keeps it out of reach of taps; it carries no `data-editable`, so `selection.isThought` is false for it and the [`clearSelection`](../src/redux-middleware/clearSelection.ts) middleware leaves its focus alone. The replay is scheduled before the registration, so that it never moves WebKit's position across the freshly registered redo step, and it is skipped for a gesture the touch route has already applied.

That step is what a **shake** depends on, since a shake reaches em through `beforeinput` alone. The **three-finger swipe** does not depend on it, because iOS delivers the swipe to the page as ordinary touch events before it reports any `beforeinput` — so [`device/nativeHistory.ts`](../src/device/nativeHistory.ts) recognizes the gesture itself in Mobile Safari, from three touches travelling further horizontally than vertically, and calls `handleNativeHistory` directly. That reads no browser state, so it holds whether or not a step was successfully registered. A swipe handled that way leaves no `beforeinput` to arrive at all — with no editing host focused, WebKit dispatches nothing — which is why the step is refreshed after a gesture from either route rather than only from the `beforeinput` route: otherwise a shake taken after a swipe would find only a stale step and do nothing. When both signals do arrive for one swipe, the touch route records the time and `nativeHistory.beforeInput` skips any `historyUndo` / `historyRedo` within `SWIPE_BEFOREINPUT_TIMEOUT` of it — still preventing the default, so WebKit cannot mutate the contenteditable, but not applying the gesture a second time.

In the iOS Capacitor app the same gesture arrives by a second route, `nativeHistory`, and never reaches `beforeInput` at all, so it does not depend on WebKit's undo stack holding a step. The gestures are driven by the responder chain's `undoManager`, so `NativeHistoryWebView` (a `WKWebView` subclass supplied by `DevServerViewController`) returns an undo manager that, instead of performing undo and redo, emits the plugin's `nativeHistory` event. `src/device/nativeHistory.ts` subscribes to it from `initEvents` and calls the same `handleNativeHistory`, so both routes behave identically. Because the native manager consumes the gesture, only one route fires per gesture. That manager has no history of its own to answer from, so `nativeHistory` also reports em's `isUndoEnabled` / `isRedoEnabled` back to it through the plugin's `setHistoryAvailability` whenever they change. iOS reads them to decide whether to deliver the gesture at all, and confirms the gestures it does deliver with an "Undo"/"Redo" overlay — so a manager that claims an availability em cannot honor has iOS confirming an undo or redo that does nothing.

### Gesture activation

A gesture is a string of swipe directions, where each character is one of `'l'`, `'r'`, `'u'`, `'d'` (left/right/up/down). For example, `'rdru'` is right → down → right → up. Multiple sequences can map to the same command — the first one is the canonical gesture shown in the UI.

`MultiGesture` adds a direction once the finger has traveled `minDistance` (10px) from where the last swipe was recognized, measuring the first swipe from where the finger landed. Its recognizer runs in `onPanResponderMove`, which React Native Web only calls once the responder is granted, a few `touchmove`s into the touch, and on iOS the first `touchmove` can itself arrive over 100ms after `touchstart`. A short first swipe can be over before either happens, so the `document.body` `touchmove` listener buffers the first finger's points until the recognizer engages, which then replays them before the current move. Without the replay, a quick ← ↓ ← (Archive) was read as ↓ ← (New Uncle).

Each swipe's direction is the nearest axis to the angle the finger moved, within 45° of each axis. Once the sequence has two swipes, the recognizer favours the axis of the last one: after a `←` or `→` a move counts as horizontal within 65° of horizontal, and after a `↑` or `↓` as vertical within 65° of vertical, leaving the other axis 25° either side. A direction is appended as soon as it is detected, so the last swipe is usually the one still being drawn, and the bias keeps a stroke that drifts from being split into an extra swipe. This holds for a reversal such as Outdent (`←→←`) as much as for a zigzag such as Archive (`←↓←`). Favouring the axis the next swipe would take in a zigzag instead would read an Outdent whose `→` drifts down, or whose last `←` begins with a downward curl, as `←→↓←`, an Archive alias ([issue #6508](https://github.com/cybersemics/em/issues/6508)). The cost is that a turn onto the other axis, such as the final `→` of Prose View (`→↑↓→`), has to come within 25° of that axis, as the last `←` of Archive does.

A gesture can only *start* inside the gesture zone ([`isInGestureZone`](../src/util/isInGestureZone.ts), enforced by [`MultiGesture`](../src/components/MultiGesture.tsx)): the screen minus the scroll zone (a strip on the right, or on the left for left-handed users), the toolbar at the top, and — on devices with a home indicator (nonzero `safe-area-inset-bottom`) — a strip at the bottom where the OS recognizes system gestures. Without the bottom exclusion, the upward app switcher swipe is committed as the Open Command Center gesture right before the app suspends. Single-finger touches that start outside the zone scroll the page as usual; multi-finger touches are inert everywhere (see [Multi-touch rejection](#multi-touch-rejection)).

`shouldCancelGesture` in [`AppComponent`](../src/components/AppComponent.tsx) abandons a gesture that starts on the toolbar or one of its open dropdowns, on a selected text range, on the caret (see [Cursor and Caret](cursor-and-caret.md#selectionrangestore)), on the [Redo chooser](#redo-branches), or while a press, modal, sidebar, or the Mobile Command Universe is active. The one exception is a dry run: over the Mobile Command Universe, a gesture that starts on the open pinned command tooltip is allowed (see [learning.md](learning.md#dry-run-over-the-command-universe)). It is evaluated with the touch point at touchstart and again without one during the gesture, so only the point-dependent checks are limited to the first call. The abandoned state is per touch: `MultiGesture` clears it when the first finger of the next touch lands, rather than relying only on its window `touchend` listener, because a control that stops the propagation of its `touchend` — such as a toolbar dropdown option — keeps that listener from running, and the next gesture would otherwise be abandoned too ([issue #5850](https://github.com/cybersemics/em/issues/5850)). Dropdowns remain inside `#toolbar` for native scrolling and scroll range. [`Popover`](../src/components/Popover.tsx) clips the empty area beside a dropdown, using bounds measured on open/resize and a CSS scroll variable. Gesture cancellation checks the hit element instead of the toolbar's full rectangle, so thoughts beside the dropdown receive taps and gestures ([issue #5977](https://github.com/cybersemics/em/issues/5977)).

An abandoned touch in the gesture zone scrolls the document, unless `shouldBlockScroll` returns true. `AppComponent` returns true for a press on the caret, which belongs to native caret repositioning but should not scroll the document from the gesture zone ([issue #5844](https://github.com/cybersemics/em/issues/5844)). That touch is held still two ways, because neither is enough alone. `overflow: hidden` on the root element holds it until it ends, which covers the drag that follows the magnifier but takes effect too late for a quick drag. Preventing `touchmove` stops a quick drag, but cannot last the whole press: once the magnifier appears it no longer stops the scroll on a physical iPhone or iPad, and on BrowserStack's devices, preventing the small moves of a held press before the magnifier appears keeps it from appearing at all. (Preventing moves after it has appeared does not stop it from moving the caret.) So `touchmove` is prevented as it is for a gesture only until `MAGNIFIER_DELAY` into the press, about when the magnifier appears. The delay runs from when the `touchstart` handler runs, not from the `touchstart`'s `timeStamp`, which records when the finger landed. iOS can deliver a touch well after it began, when the main thread is busy or Touch Accommodations' Hold Duration is on, and the first move it then delivers would already be stamped past the delay. Letting the first moves through hands the touch to iOS as a pan, which neither the overflow lock nor later `preventDefault` calls can stop.

A gesture is also always a **single finger**. `MultiGesture` follows only the finger that began the gesture, by its touch identifier, and ends the gesture when that finger lifts, even if other fingers are still down. A finger that touches down before the gesture's first swipe is recognized latches multi-touch, and `MultiGesture` then ignores movement until every finger is up again, because iOS reports its own multi-finger system gestures to the page as ordinary touch events: tracking the first finger of a three-finger undo swipe would commit it as `cursorForward`, and the redo swipe as `cursorBack`. Both are undoable, so each would clear the redo stack and leave the redo half of the gesture with nothing to restore ([issue #5575](https://github.com/cybersemics/em/issues/5575)).

`MultiGesture`'s `reset()` runs when a gesture is released, which can come before the `window` `touchend` listener runs. State that `touchend` reads, such as the Debug Log's `moves` count, is therefore reset on the first finger's `touchstart` rather than in `reset()`.

`handleGestureSegment` is called incrementally as the user swipes; it triggers a haptic for each new segment and, after `COMMAND_PALETTE_TIMEOUT`, opens the gesture menu so the user can see all commands reachable from the current sequence. The menu is not opened while the pinned command tooltip is open (see [learning.md](learning.md)), since the user is then practicing the gesture the tooltip shows. The menu ignores pointer events. It closes once the gesture ends, so the next touch can begin over it just before it unmounts, and the browser pins a touch to its `touchstart` target: a touch that began on the menu would lose its remaining `touchmove` and `touchend` events to the detached tree and its swipe would never be recognized. Touches go to the content beneath instead, which is inside `MultiGesture`. While that tooltip is open, `handleGestureEnd` also rejects any other gesture except Open Command Universe's instead of executing it, including a sequence that matches no command, so the tooltip can blink its diagram. It executes nothing over the Mobile Command Universe; during a dry run it only reports whether the gesture matched the pinned command.

`handleGestureEnd` runs when the gesture finishes. It looks up the final sequence in `commandGestureIndex`, with three special cases:

- **Download Debug Log.** While Debug Logging is on, the secret gesture →↓←↓↑ saves the [debug log](debug-log.md) instead of running a command. It is not a command, so it appears nowhere a command does — Command Universe, gesture menu, help, or tutorial.

- **Command Universe.** If the sequence ends with the `openMobileCommandUniverse` gesture, that command runs.
- **Chained commands.** If the sequence *starts* with a gesture for a command that has `isChainable` and continues with another command's gesture, and that command's `isChainable` accepts the second command, the two are chained and executed together. The canonical example: `selectAll` chains into any multicursor command, so `<selectAll-gesture><archive-gesture>` archives all selected thoughts in one motion. `newThought` chains only into `outdent`, so New Thought followed by any other command's gesture runs nothing. The gesture menu applies the same check, so it offers exactly the chains that run on release. When the second command's gesture starts with the swipe the first one ends with, the shared swipe is collapsed, so a sequence can name two chains: `ldrdr` is both Select All + Uncategorize (`ldr` + `dr`) and Select All + New Subthought (`ldr` + `rdr`, collapsed). The chain that spells the whole gesture of its second command takes precedence, so `ldrdr` runs Select All + Uncategorize, and the collapsed chain is not listed in the gesture menu. The collapsed match is used only when the uncollapsed one is not a command the first command chains into, as for Select All + New Thought (`ldrd`). The same rule gives `ldrul` to Select All + Swap Parent rather than Select All + New Thought (above), `ldrdrd` to Bump Thought Down rather than New Grandchild, `ldrdlr` to Split Sentences rather than Note, and `ldrdu` to Merge Duplicates rather than New Subthought (above). `chainCommand(c1, c2)` synthesizes a `Command` whose gesture and label combine both. Both commands execute inside one command transaction whose metadata identifies the combined command, so they produce one undo patch. The chaining code is general; what a chain does around the second command is declared on the first:
  - **`chainedState`** is the state the first command leaves behind, as a pure function. The chained command's `canExecute` evaluates the second command against it, since the gesture menu previews the chain before the first command has run. For `selectAll` it is `addAllMulticursor`, so a chain that cannot do anything with every sibling selected, such as Select All + Indent, is listed in the gesture menu as disabled and runs neither command on release. A chain is disabled only through the second command's own `canExecute`: a command whose behavior makes no sense with every sibling selected, such as Indent, rejects that state whether Select All or a manual selection produced it. A command that acts on the parent of the selection, such as Sort, Table View or Merge Duplicates, is not disabled: its `first-sibling` multicursor filter runs it once on the parent, as if only one thought were selected.
  - **`isActive`** skips the first command when it is already active, since running it again would toggle it off — Select All with every sibling already selected would Deselect All on touch.
  - **`afterChain`** runs after the second command, inside the transaction. `selectAll` clears the multicursor there.

In training mode, an alert briefly confirms the command's `label`, unless the command has `hideAlert: true`. The label is shown just before the command executes, so an alert the command raises itself — such as an error explaining why it cannot be executed — replaces the label rather than being hidden by it.

### Multi-touch rejection

Gestures are single-finger input. Two-finger tracing and pinch-to-zoom are inert: they draw no trace, open no gesture menu, execute no command, begin no drag, do not move the cursor, and neither zoom nor pan the page ([issue #4233](https://github.com/cybersemics/em/issues/4233)). A finger that touches down once a single-finger gesture has begun is ignored for the rest of the touch instead, whether it is the second finger or a later one: it is not traced, does not change the sequence or the gesture menu, and does not cancel the gesture, which executes when the first finger lifts ([issue #5966](https://github.com/cybersemics/em/issues/5966)).

Multi-touch is tracked by [`multitouchStore`](../src/stores/multitouchStore.ts), a latch set as soon as a second finger touches down and reset only when a fresh interaction begins — the `touchstart` of the next single-finger touch, or a `pointerdown` from a mouse or pen, neither of which can be part of a multi-touch gesture. Without the pointer case the latch would survive indefinitely on a device that has both a touchscreen and a pointer, such as a touchscreen laptop or an iPad with a trackpad, leaving every subsequent click rejected and the cursor unmovable. It is wired to the window touch events in [`initEvents`](../src/util/initEvents.ts), in the capture phase so that it is set before any subsystem reads it. A latch rather than a live touch count is essential: during a two-finger trace one finger routinely lifts before the other, so a count would momentarily drop to 1 and let the remaining finger begin a drag; and the terminating tap of a multi-touch gesture must still read as multi-touch so that it does not move the cursor.

Each subsystem rejects multi-touch at its own entry point, since they do not share one:

- [`MultiGesture`](../src/components/MultiGesture.tsx) abandons the sequence when another finger touches down before the first swipe of a gesture has been recognized. Once the first swipe is recognized, every other finger is ignored, however many there are: the sequence follows only the first finger's touch identifier, since React Native Web's `moveX` and `moveY` are the centroid of every finger that moved. Waiting for the first swipe rather than the first `touchmove` matters because the first finger of a two-finger trace, or of the iOS three-finger undo swipe, can move slightly before the other fingers land. [`TraceGesture`](../src/components/TraceGesture.tsx) likewise draws only the first finger, replacing signature_pad's touch move and end handlers, which draw whichever finger changed first and stop drawing when two fingers are on the same element.
- Drag-and-drop rejects it in `canDrag` and again in `useLongPress`; see [Drag and Drop](drag-and-drop.md#usedraganddropthought).
- Tap handling and caret placement ignore it; see [Cursor and Caret](cursor-and-caret.md#mobile).

Native browser behavior is suppressed in `initEvents`. While the latch is set and at most two fingers are down, `touchmove` is preventDefaulted so the native caret and text selection do not follow the fingers and the page does not scroll; and the Safari-only `gesturestart`/`gesturechange`/`gestureend` events are preventDefaulted, because iOS Safari ignores the viewport `user-scalable=no` / `maximum-scale=1` settings and would otherwise pinch-zoom or pan the page. Gestures of three or more fingers belong to the OS rather than to em — notably the iOS three-finger swipe that drives [undo and redo](#keyboard-activation) — so their default is left alone rather than fighting the system gesture recognizer for touches em has no use for. The two-finger bound still covers the tail of a two-finger gesture, when one finger has lifted and the caret would otherwise follow the remaining one. Both listeners are registered on touch devices only. macOS Safari fires the same gesture events for a trackpad pinch, where zooming the page is legitimate browser behavior; and a non-passive `touchmove` listener on `window` marks the whole viewport as a blocking touch-handler region, which changes how Chrome composites the page — invisible to the user, but enough to shift the subpixel anti-aliasing that the Puppeteer image snapshots compare.

### Toolbar and Command Universe

The Toolbar renders a configurable subset of commands as buttons. The user's customization lives at `[EM, Settings, Toolbar]`. Toolbar-relevant fields on a Command:

- **`svg`** — icon component.
- **`isActive(state)`** — returns true if the command should be highlighted (e.g. `pin` is active when the cursor thought is pinned).
- **`labelInverse`** — the label while `isActive`, e.g. Unpin or Close Portal. The button's tooltip and accessible name use it, as do the Command Palette, Gesture Menu, Command Universe, pinned command tooltip, and system menu.
- **`isDropdownOpen(state)`** — renders a small dropdown indicator beneath the icon. It also marks the command as the owner of a toolbar dropdown: tapping a button whose command has no `isDropdownOpen` closes any open toolbar dropdown before the command executes, while a dropdown command toggles its own dropdown and closes the others itself through `toggleDropdown`. The Command Center and the multiselect survive the tap, since the command may act on the selected thoughts. Undo and Redo also leave the [Undo Slider](#undo-history-and-the-undo-slider) open, since they move through the history it shows.
- **`overlay.gesture` / `overlay.keyboard`** — alternative shortcuts shown in the toolbar long-press overlay.
- **`longPress(dispatch)`** — runs when a toolbar button is long-pressed.

The **Command Universe** is the searchable command palette: [`CommandUniverse`](../src/components/dialog/CommandUniverse.tsx), a responsive dialog opened by Cmd/Ctrl+P or the Open Command Universe gesture, both bound to the `openMobileCommandUniverse` command. Cmd/Ctrl+P or Escape closes it. Below `lg`, it presents the mobile command grid. At `lg` and above, it presents a keyboard-driven list with search and sorting in the header and navigation hints in its footer. Enter or a row click executes a command; Tab opens its details, and Shift+Tab navigates back. Unavailable commands remain inspectable.

In the grid, cells are native buttons, so Enter and Space open details. Every detail page has a Pin Command row that pins the command to the corner widget without executing it; see [learning.md](learning.md).

Each grid cell reserves a square for its gesture diagram but mounts the original SVG only near the grid scroller's viewport. An `IntersectionObserver` updates those cells as the user scrolls and holds the last visible diagrams through a page zoom, so Back reveals them immediately. This keeps offscreen SVGs out of the retained grid's DOM during the zoom without changing the diagrams themselves.

The grid uses Motion’s `useInView` with `once: false` to render diagrams near its scroll viewport. Already rendered diagrams are retained while the page is hidden or transitioning.

The pinned-command gesture tooltip opens the pinned command's detail page directly through `commandUniverseNavigate`, after opening a fresh dialog session. This visit settles the detail page immediately without the Command Universe entry zoom, while retaining the grid in Back history and the usual animated Back and Forward navigation. A previous search cannot hide the target, and this navigation never executes the command. On pointer activation, the ring captures the editor selection before it can take focus; the dialog's open action keeps that snapshot instead of replacing it with the tooltip selection.

The Command Universe has Redux-owned session navigation with separate routing and presentation layers:

- `state.commandUniverseNavigation` owns the history entries, each recording how it was arrived at, and the active index. [`commandUniverseNavigate`](../src/actions/commandUniverseNavigate.ts), [`commandUniverseBack`](../src/actions/commandUniverseBack.ts), and [`commandUniverseForward`](../src/actions/commandUniverseForward.ts) mutate it through the app's filename-routed Redux reducer. Opening the Command Universe starts a fresh session: [`toggleCommandUniverse`](../src/actions/toggleCommandUniverse.ts) replaces the history with the root page as it opens. These actions are non-undoable and can be dispatched by the Command system.
- [`commandUniversePages`](../src/components/CommandUniverse/commandUniversePages.ts) maps page ids to components. [`CommandUniversePage`](../src/@types/CommandUniversePage.ts) derives both the ids and the corresponding props from that registry. A history entry wraps a page with its own `entryId`, so two visits to the same page remain distinct. The navigation state stores opaque page props and has no command-specific fields.
- [`CommandUniversePageRouter`](../src/components/CommandUniverse/CommandUniversePageRouter.tsx) selects the active entry from Redux, resolves its registered component, and forwards its props. It does not own history, read command data, or size the dialog. The modal composition sizes the outer non-scrolling viewport. Each page uses [`DialogContent`](../src/components/dialog/DialogContent.tsx) for its independent scroller, padding, and custom scrollbar.
- [`CommandUniversePageTransitions`](../src/components/CommandUniverse/CommandUniversePageTransitions.tsx) gives each retained surface a declarative target and lets Motion move it there, with `useReducedMotion` skipping the zoom when requested. Because the target is declarative, navigating while a zoom is running simply re-targets: Motion continues from wherever the surface got to rather than restarting. The running transition is local presentation state, derived from the change of active entry: Back reverses the arrival of the entry being left, and Forward and new visits replay the destination's own arrival. A visit requesting `transition: 'none'`, or using zero-duration motion, settles before paint. Completion otherwise comes from Motion rather than a parallel timer, and clears the transition only if it is still the one that animation started, so a late completion from an abandoned animation is ignored. Inactive pages are inert, while the active destination and the header remain usable throughout a zoom. At zoom start, the view restores the destination's last focused element or focuses its designated heading without changing scroll position. Animation completion does not move focus.

Each history entry records the zoom direction, optional animation type, and source point relative to the page of the navigation that created it. The point is measured before the destination mounts, avoiding another layout-measurement render. Back reverses that entry's zoom and Forward replays it, so a new entry can zoom either inward or outward. Navigation is never blocked by a running animation: Back and Forward stay enabled throughout, so a mistaken tap can be undone without waiting the zoom out. Reachable history entries remain mounted with their independent scroll positions. Starting a new branch discards its abandoned redo pages. Closing unmounts the page surfaces after the dialog fade, and reopening starts a fresh session even during an unfinished close fade. This history is independent of browser history and the editor's undo/redo.

Motion defaults live in [`commandUniverseMotion`](../src/components/CommandUniverse/commandUniverseMotion.ts), using the shared duration utility. The transition view reads them directly, and an enclosing Motion `MotionConfig` overrides them where one is present, which is how tests run the animation at zero duration. Page zooms use complete `transform: scale(...)` targets so Motion can run them through native Web Animations alongside opacity and blur; Motion's independent `scale` value depends on the JavaScript frame loop and can stall when navigation finishes.

For a future docked presentation, keep the router's rendered page tree mounted in the same React position while changing the shell's layout. Redux preserves navigation history across presentations, but replacing the router subtree would still remount page-local state and scroll containers. The current app renders the modal presentation; docking controls are separate work.

#### Rich command descriptions

`Command.longDescription` is a `ReactNode`, rendered directly by [`CommandUniverseDetailPage`](../src/components/CommandUniverse/CommandUniverseDetailPage.tsx). Plain strings render as text. Use JSX paragraphs, fragments, normal anchors, or components for rich content. Command modules containing JSX use `.tsx`; a substantial description may be a separate component. There is no Markdown or HTML-string parser in the detail page.

Description components can dispatch the Command Universe navigation actions when they need internal navigation. Ordinary external links can use `<a href='…'>` directly. Static descriptions, such as `newThought`, define their JSX paragraphs inline in the command object.

#### Adding a Command Universe page

1. Create a page component under `src/components/CommandUniverse/`. Its props are its navigation parameters. Dispatch the Command Universe navigation actions when needed, and use `DialogContent` if the page scrolls.
2. Import it into `commandUniversePages.ts` and add its page id as a registry key.

The router and route types update from the registry. No separate id union, props union, or routing switch needs editing. `commandUniverseNavigateActionCreator` calls are checked against the registered component's props. Add tests for the new page's behavior.

The gesture menu and the Command Universe's search and Recently used results filter `globalCommands` through [`useFilteredCommands`](../src/hooks/useFilteredCommands.ts), which respects `hideFromGestureMenu` on touch devices and `hideFromHelp` / `hideFromDesktopCommandUniverse` on desktop.

The desktop Command Universe includes commands without keyboard shortcuts in search and every sort order. Its Type and Alphabetical views retain the same device-specific visibility flags as search and Recently used. `useCommandList` defaults to `platformCommandsOnly: true`, preserving the mobile grid and CommandTable's restriction to commands with a current-platform shortcut; the desktop presentation opts out of that restriction.

Help and Customize Toolbar present commands grouped by `COMMAND_DIFFICULTIES` (in [`constants.ts`](../src/constants.ts)), a two-level hierarchy of difficulty levels containing category groups, which defines the order: Beginner (Creating Thoughts → Navigation → Contexts) → Intermediate (Categorizing → Nudging → Deleting) → Advanced (Creating Thoughts II → Edit History → Notes → Views).

`COMMAND_DIFFICULTIES` is the single source of truth for the hierarchy. `as const` preserves its literal IDs, and `satisfies` validates the structure and command references. `CommandDifficulty` and `CommandGroup` (in [`src/@types`](../src/@types)) are inferred from that readonly configuration, so their ID unions update automatically when entries are added or removed. Difficulty IDs and globally unique group IDs stay unchanged when titles, ordering, or group placement change; features referencing the hierarchy use `CommandDifficulty['id']` and `CommandGroup['id']`. The constant stores command IDs and presentation order; user learning progress belongs separately.

`useCommandList` resolves command IDs into `Command[]` and returns `sections`: display-only `CommandSection` objects with `{ id, title, difficulty?, commands }`. Search results and the alphabetical list have their own IDs and no difficulty. `CommandTable` and the Command Universe's mobile grid render those sections using their stable IDs as React keys. `CommandTable` detects difficulty boundaries by ID and renders each difficulty title above its first visible section; `CommandTableSection` renders the titled command table within each section. Configuration groups remain categories, while display sections can also represent search results or the alphabetical list.

Opening the Command Universe takes the browser selection away from the thought — at `lg` and above its search input takes the focus, and below `lg` the selection is cleared outright — so it snapshots the selection into `state.selectionOffsets` on the way in, for the commands whose input is the selected text. At `lg` and above it also saves the DOM selection with [`useCommandUniverseSelection`](../src/hooks/useCommandUniverseSelection.ts) and restores it before the chosen command runs. That handoff is consumed, so closing the dialog cannot restore an old caret after a command changes the focus or clears the selection. See [Caret / Browser Selection](cursor-and-caret.md#caret--browser-selection).

### System menu

The desktop app lists commands in the menu bar on macOS, Windows, and Linux. A command's **`systemMenu`** names the top level menu it goes in (`App`, `File`, `Edit`, `Cursor`, `View`, or `Help`). `App` is the menu titled with the app's name on macOS, where Settings goes by convention. Windows and Linux have no App menu, so its commands go in File there. A command without `systemMenu` is not in the menu bar.

The menu is native, built in [`desktop/src/menu.rs`](../desktop/src/menu.rs), but the commands are the source of truth, so the Rust code names no command. It reads [`desktop/menu.json`](../desktop/menu.json) at compile time, which [`systemMenuDefinition`](../src/util/systemMenuDefinition.ts) generates from the registered commands: each menu's commands sorted by label, with each one's id, label, accelerators, and whether it is checkable. The file is committed, so that `cargo check` in Tauri Check builds the menu without Node. `yarn tauri:menu` regenerates it, and `tauri dev` and `tauri build` run it first, in `beforeDevCommand` and `beforeBuildCommand` ([`tauri.conf.json`](../desktop/tauri.conf.json)), so the app is always built from the current commands. It loads the commands in the unit test environment, the one place they all load outside the app, with `isTauri` stubbed to return true so that they carry the shortcuts that only the desktop app binds, and writes the file as a [file snapshot](../src/util/__tests__/systemMenuDefinition.ts). The same test fails in `yarn test` while the committed file is out of date, since `cargo check` does not regenerate it.

The accelerator is the shortcut the app displays for the command: the first of a `keyboard` array, or `keyboardDisplay`. Each item has one for macOS and one for Windows and Linux, since em binds Command on macOS to Ctrl on Windows and Linux, and Control to Shift there (see `hashCommand` in [`commands.ts`](../src/commands.ts)). Only a shortcut with Command/Ctrl, Control, or Option/Alt on a platform gets one there. A menu accelerator takes its key whenever the page leaves the key unhandled, so a bare or Shift-only key such as Enter, Space, Tab, or Escape gets none, to keep it from interfering with typing. Nor does a shortcut that a native item already has on that platform, which `NATIVE_ACCELERATORS` lists: Home's Command + Option + H is the shortcut of Hide Others on macOS. The page still runs such a command from its shortcut. A key that an accelerator cannot name, such as `?`, fails generation.

`menu.rs` adds the items that apps are expected to have on each platform around the commands. Its About box follows the version with the short hash of the commit the app was built from, which [`desktop/build.rs`](../desktop/build.rs) embeds as `EM_COMMIT_HASH` the same way `vite.config.ts` embeds the web build's `__COMMIT_HASH__`, so that two builds of one version, such as successive builds of the rolling release from `main`, can be told apart. On macOS, the Edit menu keeps the native Cut, Copy, Paste, and Select All: the webview does not perform those shortcuts itself, so without them Command + C would not copy at all. `copyCursor` is not in the menu: the native Copy has its shortcut, and the page still runs it from that. On Windows and Linux, Settings goes in File, followed by Exit or Quit, and About goes in Help. The macOS Window menu and Full Screen item are left out, since the window frame has those controls. The webview performs copy and paste itself on both. Windows keeps the native Cut, Copy, Paste, and Select All, which press the shortcut when chosen. Linux leaves them out, since GTK can press a shortcut only on X11 and with libxdo, which em does not enable.

The Edit menu starts with em's own Undo and Redo, on every platform. The native items would act on the webview's undo history, which has no record of em's changes, so choosing them after Move Thought Down did nothing ([issue #6214](https://github.com/cybersemics/em/issues/6214)). A command's `systemMenuRole` names the native item that its item takes the place of, as `undo` and `redo` do. `systemMenuDefinition` writes it as the item's `role` and lists such items first, and `menu.rs` puts them in a group of their own at the top of Edit, so the Rust code still names no command. A text field, such as the search box of the Command Universe or the query of the find bar, keeps its own undo history, and em leaves its shortcuts to the browser there, so on macOS its Command + Z reaches the menu. While a text field has the focus, the page has such an item perform the text field's own undo or redo with `document.execCommand`, as the native item would. `nativeHistory` leaves the resulting history events to the text field (see [Keyboard activation](#keyboard-activation)). The item is then enabled when `document.queryCommandEnabled` reports an edit to undo or redo and the text field has one of its own: Undo once the user has edited the text field, and Redo once they have undone an edit in it, until the next edit. The webview reports its undo history for the whole page, which also holds the typing of thoughts, so on its own it would enable Undo in a text field that was never typed in. Since neither focus nor the text field's edits are part of the state, the module also sends the items' states again on `focusin`, `focusout`, and `input`.

Choosing an item emits a `system-menu` event with the command id, and [`device/systemMenu.ts`](../src/device/systemMenu.ts) executes it with type `'systemMenu'` through `executeCommandWithMulticursor`. The same module keeps the items in step with the state, sending the items that changed to `menu.rs` on a throttle:

- **Enabled** — the command could run from its keyboard shortcut: `canExecute` holds, no Command Universe is open, and no modal is open unless the command has `allowExecuteFromModal`. While a text field has the focus, an item with a `systemMenuRole` is enabled instead when the text field has an edit to undo or redo.
- **Label** — the `labelInverse` while `isActive`, otherwise the `label`.
- **Check mark** — while `isActive`, for a command with neither a `labelInverse` nor an `isDropdownOpen`. The `isActive` of a dropdown command only highlights its toolbar button. The menu toggles a check item's mark itself when the item is chosen, so the state of a chosen item is always sent again.

A shortcut does not run its command twice. On macOS the page sees a key before the menu does ([wry](https://github.com/tauri-apps/wry) passes the menu only the keys the page left unhandled), and `keyDown` prevents the default of every shortcut it executes, unless the command has `permitDefault`, as only `indent`, `newThought`, and `copyCursor` do, none of which has an accelerator. A shortcut that `keyDown` declines reaches its menu item, which checks the same conditions as `keyDown` before it executes. On Windows a shortcut does not reach the menu while the webview has focus, since WebView2 takes keyboard input in its own process, outside the accelerator table that Tauri translates keys with ([wry#451](https://github.com/tauri-apps/wry/issues/451)). On Linux, GTK activates an accelerator before the webview sees its key, so `menu.rs` detaches the accelerator group from the window: the menu still shows the shortcuts, and the page handles the keys. On every platform, then, a shortcut runs its command from the page, with type `'keyboard'`.

On macOS, a key reaches the menu without the page seeing it at all while the window, rather than the webview, is the first responder. The menu then runs a command from its accelerator alone, which is why every item checks the conditions itself.

AppKit matches an accelerator loosely: it also chooses the item of Command + - for Command + Shift + -, and on some versions of macOS the item of Command + = for Command + Shift + =. `on_event` in `menu.rs` ignores an item that a key chose with Shift held when its accelerator has no Shift, unless Shift is what typed the accelerator's key, as on a layout where = needs Shift (`is_loose_key_match`). Tauri reports the chosen item from its event loop, after AppKit has dispatched the key, and by then the app may already have taken the key's release or a modifier's release off its queue, so `NSApp.currentEvent` is not reliably the key press. A local event monitor (`monitor_key_presses`) records each key press as the app dispatches it instead, and `on_event` takes the last one, if it is less than a second old. A mouse button press clears it, so an item chosen with the pointer runs as usual.

Fn is not part of any shortcut. AppKit does not choose the item of Command + - for Command + Fn + -, but WebKit does not report Fn to the page, which would take the key for Command + - and run the command itself. So the same monitor drops a key press with Command and Fn before it is dispatched, and it does nothing (`is_fn_chord`). AppKit also marks the keys that Fn makes, such as the arrows, Forward Delete, and F1 to F12, with Fn even when Fn is not pressed. Those type a character from the function key range (U+F700 to U+F8FF), and pass through. Fn with Control is left to macOS, which gives it window shortcuts such as Fn + Control + F (Fill).

### Global Quick Add

The desktop app on macOS captures a thought into the [absolute context](#quick-add) from any app with a global shortcut, <kbd>Control + Option + Space</kbd>. It is not a command: the shortcut is registered with the system by [`desktop/src/quick_add.rs`](../desktop/src/quick_add.rs) through `tauri-plugin-global-shortcut`, so it works while em is in the background.

- **The box.** The shortcut opens a small box centered on the display with the pointer, with one text input and none of the em interface, in the liminal glass of em's dialogs ([`dialogRecipe`](../src/recipes/dialogRecipe.ts)). It is a second window, `quick-add`, created hidden at startup, that loads its own page: [`quick-add.html`](../quick-add.html), a second Vite entry that only the desktop build includes. Its entry, [`globalQuickAddBox.tsx`](../src/globalQuickAddBox.tsx), renders only [`GlobalQuickAddBox`](../src/components/GlobalQuickAddBox.tsx), with the glass sheet's slots of `dialogRecipe`, and starts none of em's interface or state. The page loads while the window is hidden at startup, so the shortcut only has to show it. Enter captures the trimmed text and closes the box. Escape, the shortcut, or the box losing the keyboard closes it and discards the text, and it opens empty every time. Text that is empty or only whitespace creates nothing.
- **Not activating em.** The box's window is made a non-activating `NSPanel`, the kind Spotlight uses, so it takes the keyboard without making em the frontmost app or raising the main window, and closing it gives the keyboard back to the app the user was in. Right after the box opens, macOS can take the keyboard from it for a few milliseconds and give it back, and the `Focused(false)` event for that can arrive once the box has it again. So the box closes on losing the keyboard only if, 150 ms later, it is still open without it, and within 500 ms of opening it takes the keyboard back instead, at most twice per open. While the box is open, em's main window cannot take the keyboard (`set_focusable(false)`, restored whenever the box closes), so that macOS does not remember the main window, instead of the app the user was in, as where to return the keyboard. Its corners are rounded by clipping the window's content natively, which needs no transparent webview. While the box has the keyboard, the system menu ignores its command items, so that a shortcut typed into it does not run a command in the main window, and the same goes for an item clicked in the menu bar while the box is open over em. The Edit menu's native items still cut, copy, and paste in it.
- **Delivery.** `quick_add.rs` queues the text and emits `global-quick-add` to the main window. [`device/globalQuickAdd.ts`](../src/device/globalQuickAdd.ts) then reads the queue with `quick_add_captures`, loads the absolute context's children, creates each thought at the end of the absolute context with `createThought`, leaving the cursor and the root unchanged, and only then removes them from the queue with `remove_quick_add_captures`, so a capture that fails to be stored is kept for the next attempt. Additions run one at a time, so captures made in quick succession are added in order and once each. It reads the queue once more when it starts, after the thoughtspace is initialized, so a capture made while the page was not listening is added then. The main window hides instead of closing on macOS, and the Dock icon shows it again, so there is always a page to read the queue.

The shortcut is not configurable yet, and Windows and Linux do not have Global Quick Add.

### Flushing pending edits

Typing into a thought does not reach Redux on the keystroke. [`Editable`](../src/components/Editable.tsx) dispatches `editThought` through a lodash throttle of `EDIT_THROTTLE` (500 ms) with `leading: false`, so the value the user just typed sits on the trailing edge until the window closes. A command that mutates thought text and runs inside that window would read the pre-edit value, and the trailing edit would then commit over the command's own result — the typed character wins and the formatting is lost ([issue #4774](https://github.com/cybersemics/em/issues/4774)).

The exception is an edit typed while there is nothing to undo, such as the first keystroke after a reload, which `Editable` commits immediately. Undo's `canExecute` reads the undo history, so the throttle would otherwise leave the Undo button disabled for the first 500 ms of typing, and a tap on it in that window would be dropped. The edits that follow are throttled as usual, and the undo history merges them with the immediate one into a single step.

`Editable` subscribes to `commandEmitter` and flushes the throttle on `command`, so any activation surface can force the pending edit to commit first by triggering it. Every surface does, at the point where it knows a command is about to run:

- **Keyboard and gesture** — `keyDown` and `handleGestureEnd` trigger it before they dispatch.
- **Toolbar, Command Center, Command Universe, system menu** — `executeCommandWithMulticursor` triggers it for every type other than keyboard and gesture, which have already flushed.
- **Pickers** — a swatch dispatches its action creator directly rather than executing a command, so [`formatSelectionColor`](../src/actions/formatSelectionColor.ts) and [`formatLetterCase`](../src/actions/formatLetterCase.ts) trigger it themselves.

Notes are not part of this. [`Note`](../src/components/Note.tsx) commits through a plain `react-contenteditable` `onChange` that dispatches `editThought` / `setDescendant` immediately, with no throttle and no `commandEmitter` subscription, so a note edit is already in Redux by the time any command runs and there is nothing to flush.

### Multicursor

When `state.multicursors` is non-empty, the user has one or more thoughts selected. A selection of exactly one thought is common — on mobile, opening the Command Center selects the cursor thought. Every command must declare how it behaves in this case via the required `multicursor` field — there is no implicit default.

A selection is started by long pressing a thought ([`useDragHold`](../src/hooks/useDragHold.ts)), by Cmd/Ctrl + Click or Shift + Click ([`Thought`](../src/components/Thought.tsx)), or by the Select All command. Once one is active, a plain click or tap on a thought or on its bullet toggles that thought's selection rather than moving the cursor ([`Editable`](../src/components/Editable.tsx), [`BulletPositioner`](../src/components/BulletPositioner.tsx)) — the same behavior on mobile and desktop. The thought text shows a pointer cursor for as long as the multiselect is active, so that a mouse click over it reads as selecting the thought rather than placing the caret; it reverts to the text cursor while the multiselection is being edited (see [Multi edit mode](cursor-and-caret.md#multi-edit-mode)), where a click does place the caret. The bullet's usual expand/collapse and `=pin` handling is suppressed while a multiselect is active, since expansion is determined by the selected thoughts (see [`expandThoughts`](../src/selectors/expandThoughts.ts)). Deselecting the last selected thought ends the multiselect, which on touch also closes the Command Center ([`multicursorAlertMiddleware`](../src/redux-middleware/multicursorAlertMiddleware.ts)).

Adding a thought by clicking, tapping, long pressing, or using Shift + ArrowUp or Shift + ArrowDown sets the selection to its depth. [`addMulticursor`](../src/actions/addMulticursor.ts) clears the thoughts at other depths and keeps those at the same depth under any parent. After editing the thoughtspace, the multicursor command loop restores the selected paths it recomputed for that command.

On touch, the cursor is parked outside the selection for as long as more than one thought is selected ([`multiselectCursorMiddleware`](../src/redux-middleware/multiselectCursorMiddleware.ts)). Visibility is computed relative to the cursor ([`calculateAutofocus`](../src/selectors/calculateAutofocus.ts)), so a cursor left on one of the selected thoughts dims all the others and expands its own children, rendering equally selected thoughts differently from one another. The middleware therefore moves the cursor to the selection's nearest common ancestor, which shows every selected thought at full opacity and leaves them all collapsed, and lands it on the first selected thought in document order when the selection ends — typically when the Command Center is closed. It reads the settled multicursors after each action rather than hooking the multicursor reducers, so it re-parks when the selection is extended into another subtree or replaced wholesale by Back or Forward, and it ignores the multicursors entirely while `isMulticursorExecuting` is set. A selection whose common ancestor is the root is left alone, since the root is not a cursor position and a command that acts on the selection still reads the cursor — [Categorize](#categorize) refuses to run without one even though it takes its thoughts from the multiselection. Parking is confined to touch because <kbd>Shift</kbd> + <kbd>ArrowUp</kbd>/<kbd>ArrowDown</kbd> extends the selection from the cursor, which requires the cursor to remain in it. That move is conditional on the cursor still being where the middleware parked it: [Clear Thought](cursor-and-caret.md#multi-edit-mode) sets the cursor to the first selected thought in order to edit the selection, and the blur that ends that editing session must not yank the cursor back out of the thought the user was just typing in.

- **`multicursor: false`** — execute on `state.cursor` as if no multicursor existed; selection stays. For commands that don't interact with the thoughtspace (e.g. opening modals). The cursor-navigation commands also declare `multicursor: false` yet still respond to a selection, since navigating a multiselect means moving the selection itself rather than executing once per selected thought: [`cursorUp`](../src/commands/cursorUp.tsx) and [`cursorDown`](../src/commands/cursorDown.tsx) read `state.multicursors` in their own `exec` to extend or collapse the selection, and the [`cursorForward`](../src/actions/cursorForward.ts) and [`cursorBack`](../src/actions/cursorBack.ts) reducers replace the selection with the thoughts one level forward or back.
- **`multicursor: true`** — execute once per selected thought.
- **`multicursor: { ... }`** — fine-grained control with these options:

| Option | Meaning |
|---|---|
| `execMulticursor(cursors, dispatch, getState)` | Custom replacement for the per-cursor loop. The supplied dispatch retains command attribution through nested thunks and asynchronous work. |
| `onComplete(filteredCursors, dispatch, getState, initialState)` | Callback after the loop finishes. `initialState` is the state before the first execution, for reading thoughts that the command deleted. |
| `preventSetCursor` | Don't restore the cursor at the end. |
| `order(state, paths)` | Reorder the filtered cursors before execution. Archive deletes a selected `=archive` first so its newly archived siblings survive. |
| `reverse` | Iterate cursors in reverse document order (matters for ops like move). |
| `clearMulticursor` | Clear the multicursor selection after execution. |
| `selectNewCursors` | Select the thoughts the executions moved the cursor to instead of restoring the original selection. |
| `toggle` | Toggle every selected thought in the same direction, based on `isActive` evaluated for each thought on its own (as the cursor, with nothing else selected — the state `exec` runs in). If the command is active on all of them, it executes on all of them; otherwise only on the ones it is not active on. The formatting commands (Bold, Italic, Underline, Strikethrough, Code) set it, with an `isActive` that matches the toolbar highlight — every selected thought formatted in its entirety — so a highlighted button removes the formatting from the whole selection and an unhighlighted one applies it to the whole selection. Add to Favorites sets it in the same way: a mixed selection adds the thoughts that are not yet favorites, and only a selection made up entirely of favorites is removed. Pin and Pin Descendants do too: a mixed selection pins the thoughts that are not yet pinned, and only a selection that is pinned entirely is unpinned. |
| `filter` | One of `'all'` (default), `'first-sibling'`, `'last-sibling'`, `'prefer-ancestor'`, applied by [`filterCursors`](../src/selectors/filterCursors.ts). |

`executeCommandWithMulticursor` walks the filtered cursors in document order (`documentSort`), `setCursor`s each path in turn, calls the regular `exec`, and finally restores the original cursor (unless `preventSetCursor` is set) and the multicursors themselves (unless `clearMulticursor` is set). The command executor passes one transaction-scoped dispatch through the synchronous loop, so the entire multi-step operation produces one undo patch with the command's metadata.

After the invocation, the runner triggers `commandEmitter`'s `commandSucceeded` event once for the command the user invoked, even when that command resolves to another command through Repeat. This is separate from the pre-execution `command` event, on which pending edits are flushed and the find bar moves the cursor to its current match. It triggers as soon as `exec` or `execMulticursor` returns, and does not report success when the command fails `canExecute`, throws, raises an app error during execution, or returns `false` from `exec`. On a multiselect, it reports success if at least one execution succeeded. Asynchronous work (AI requests, the AI disclosure prompt, Copy Cursor loading thoughts) is not awaited: the user has completed the command once it starts, whatever the server or clipboard later returns. A guard that should stop an invocation from counting as a success therefore belongs in `canExecute`, not in a bare early return from `exec`. `exec` returns `false` when it alerts that it could not act on the cursor but the rest of the selection should still be executed, as [`archive`](../src/commands/archive.ts) and [`delete`](../src/commands/delete.ts) do for a read-only thought. The learning middleware listens for success and dispatches a Redux action only when a pinned command earns a practice rep; see [learning.md](learning.md).

Restoring the multicursors is what keeps the Command Center open on mobile. [`setCursor`](../src/actions/setCursor.ts) clears `state.multicursors` unless `preserveMulticursor` is passed, and [`multicursorAlertMiddleware`](../src/redux-middleware/multicursorAlertMiddleware.ts) closes the Command Center as soon as the selection is empty — so a command that moves the selected thought (`swapParent`, whose reducer ends in `setCursor`) empties the selection mid-run and would dismiss the panel under the user, were the loop not to add the thoughts back at its new path. A command that bypasses the loop, as the `disallow` branch does for a single selected thought, must not move the thought it acts on for this reason.

The restore is not free for a command that changes nothing. `setCursor` recomputes `state.expanded`, which [`expandThoughts`](../src/selectors/expandThoughts.ts) derives from the multicursors as well as from the cursor, so restoring a cursor that never moved still leaves a diff behind — and since the bracket's opening `setIsMulticursorExecuting` has already started an undo patch, that diff survives as an undo entry labeled with the command. [`copyCursor`](../src/commands/copyCursor.ts), which only reads the thoughtspace, therefore sets `preventSetCursor`: with no `setCursor` the multicursors are never cleared either, the bracket nets to no change, and the empty-patch guard in [`undoRedoEnhancer`](../src/redux-enhancers/undoRedoEnhancer.ts) drops the patch, so Copy Cursor adds nothing to the undo history.

A command tapped in the Command Center is executed with `type: 'commandCenter'`, and the loop then ends by selecting the thought the cursor landed on whenever nothing is selected any more — which is exactly what a `clearMulticursor` command such as [`delete`](../src/commands/delete.ts) leaves behind. Otherwise the Command Center would dismiss itself the moment such a command was tapped, since [`multicursorAlertMiddleware`](../src/redux-middleware/multicursorAlertMiddleware.ts) closes it as soon as the selection empties; instead it stays open, selecting the cursor thought the same way opening it does, and can be used again straight away. Deleting the last thought leaves no cursor to select, so there the Command Center closes as usual. [`note`](../src/commands/note.ts) is the exception that closes it on purpose: it ends with the caret in a note and the keyboard open, which the sheet would cover, so on touch its `onComplete` closes the Command Center, and with it the selection, after the restore. Clearing the selection matters as much as hiding the sheet, since a selection left behind would re-open the Command Center as soon as the keyboard closed.

`selectNewCursors` is how the thought-creating commands leave the thoughts they created selected, so that a multiselect New Thought is followed by a multiselect of the new thoughts rather than by nothing. It needs no knowledge of where each command inserts, because each of them sets the cursor to the thought it creates: the loop takes the cursor after every `exec` and keeps it when it differs from the path it set, which also means a selected thought the command could not act on — [`newUncle`](../src/commands/newUncle.ts) at the root — contributes nothing. The loop then selects the collected thoughts and sets the cursor to the last of them with `preserveMulticursor`, which recomputes `state.expanded` so that thoughts created away from the original cursor are visible. That same `setCursor` passes `isKeyboardOpen: false`, since the new thoughts are selected rather than edited — there is no typing into several of them at once. Each `exec` opened the keyboard for the thought it created, and a multiselection with the keyboard open is how [`multicursorAlertMiddleware`](../src/redux-middleware/multicursorAlertMiddleware.ts) recognizes a multiselection being edited ([Clear Thought](cursor-and-caret.md#multi-edit-mode)), which it deliberately leaves the Command Center closed over; closing the keyboard is therefore what lets the middleware open the Command Center over the new selection on mobile. `isKeyboardOpen` only describes the keyboard and does not dismiss it, so the native keyboard must never be opened in the first place: `newThought` skips [`asyncFocus`](cursor-and-caret.md#asyncfocusts) while `isMulticursorExecuting` is set ([issue #6629](https://github.com/cybersemics/em/issues/6629)). Fewer than two of them is not a selection, so it clears instead, ending as the command does without a multiselect: with the caret in the new thought and the keyboard open. For a single new thought, the loop calls `asyncFocus` itself, since `newThought` did not. [`newSubthought`](../src/commands/newSubthought.tsx) and [`newSubthoughtTop`](../src/commands/newSubthoughtTop.ts) reach the same postcondition, including the closed keyboard, through `onComplete` and `execMulticursor` respectively.

`setIsMulticursorExecuting` is the general mechanism for that collapsing, not a private detail of the command loop: [`undoRedoEnhancer`](../src/redux-enhancers/undoRedoEnhancer.ts) merges every action dispatched while `state.isMulticursorExecuting` is true into the preceding undo patch, and records `undoLabel` as action-level metadata for undo/redo alerts. Any code path that edits every selected thought without going through a `multicursor: true` command must bracket its dispatch with the same pair, or the user has to undo once per thought. The [`LetterCasePicker`](../src/components/LetterCasePicker.tsx) reaches the thoughtspace through [`formatLetterCase`](../src/actions/formatLetterCase.ts) rather than through its `multicursor: false` toolbar command, so that action-creator does the bracketing itself; drag-and-drop of a multiselect does the same. The [`ColorPicker`](../src/components/ColorPicker.tsx) reaches it through [`formatSelection`](../src/actions/formatSelection.ts), which needs no bracket: its reducer colors every selected thought within a single action, which is a single patch. Both pickers edit the selected thoughts whether or not the selection has a cursor — a thought stays selectable once the Home button has dismissed the cursor — which is why [`textColor`](../src/commands/textColor.ts) and [`letterCase`](../src/commands/letterCase.ts) admit `hasMulticursor` in `canExecute` and `isActive`.

The flag is also what marks the traversal as bookkeeping rather than user intent, so that observers do not react to the transient state it passes through. Setting the cursor to each selected thought empties `state.multicursors` (the loop does not pass `preserveMulticursor`) and the restore then re-adds them one at a time, so the count falls to zero and climbs back mid-command; it would likewise reset `cursorCleared` on each hop. [`setCursor`](../src/actions/setCursor.ts) preserves `cursorCleared` while the flag is set, and [`multicursorAlertMiddleware`](../src/redux-middleware/multicursorAlertMiddleware.ts) suspends the Command Center's show/hide reaction. Both settle on the closing `setIsMulticursorExecuting({ value: false })`, which the middleware evaluates against the final multicursors.

The `setIsMulticursorExecuting` bracket in `executeCommandWithMulticursor` is synchronous, so an **asynchronous** command gets no selection grouping from it: the bracket is opened and closed around the call, and anything dispatched after the first `await` lands outside it. The runner returns a promise for the invocation's completion without extending that bracket. Command attribution is separate and survives through the transaction-scoped dispatch after an `await`. [`generateThought`](../src/commands/generateThought.ts), [`generateEmoji`](../src/commands/generateEmoji.ts), [`defineTerm`](../src/commands/defineTerm.ts), and [`organizeThought`](../src/commands/organizeThought.ts) still need their own asynchronous multicursor bracket because their returned edits must form one selection-wide undo step. Each defines an `execMulticursor` that yields once (so that the loop's synchronous bracket has closed), opens a second bracket, generates or reorganizes, and closes it only after the request has settled. A `multicursor: true` declaration would instead leave one undo step per generated thought, and per-cursor caret updates could land on whichever request happened to finish last.

Because that early restore runs before the request returns, an async command that **moves** selected thoughts must recompute the selection itself once the new paths exist. Organize Thoughts does this after applying the outline, so the originally selected thoughts stay selected at their new parents rather than leaving stale paths that no longer match any bullet.

### Gating and defaults

Three fields shape what happens when the command might not be runnable:

- **`canExecute(state)`** — boolean predicate. If false, `exec` is not called. It also drives the enabled appearance of the [Toolbar](../src/components/ToolbarButton.tsx) and [Command Center](../src/components/CommandCenter/PanelCommand.tsx) buttons, so a predicate that reports a command as executable when it would be a no-op leaves an enabled button that does nothing when tapped. A disabled toolbar button is inert rather than merely non-executing: [`ToolbarButton`](../src/components/ToolbarButton.tsx) preventDefaults the `touchend` of any tap that lands on it, executable or not, so the tap neither runs the command nor blurs the editable and closes the virtual keyboard. A command that acts on the selection must therefore test [`selectedPaths`](../src/selectors/selectedPaths.ts) — the multicursors if there are any, otherwise the cursor — rather than `state.cursor`, which is not the thought the command runs on when a thought elsewhere in the tree is selected. Pass the command's own `multicursor.filter` to `selectedPaths` so that the predicate judges exactly the paths the loop will execute on; otherwise a path that the filter drops (such as a descendant of another selected thought) can disable a command that would have worked. Quantify with `every` rather than `some`, since the multicursor loop aborts the whole selection as soon as one path fails `canExecute`: `indent` and `outdent` require every selected path to be movable, `swapParent` requires every selected path to be a subthought, and [`newGrandChild`](../src/commands/newGrandChild.ts) requires every selected thought to have a visible child. Thus a selection containing an ineligible thought disables the command outright rather than silently applying it to the rest. When a gesture or the Command Universe invokes the command on such a selection anyway, [`alertCommandBlockers`](../src/actions/alertCommandBlockers.ts) names the thoughts that block it, e.g. `New Grandchild cannot be executed on 1 of the selected thoughts: "c"`. It judges each selected thought again as if it were the only multicursor and names every one that fails on its own, so a requirement that only the selection as a whole fails, such as needing two or more selected thoughts, raises no alert. Without a multiselect, a command with a `multicursor` config that fails `canExecute` on the cursor thought names that thought instead, e.g. `New Grandchild cannot be executed on "a"`; with no cursor there is no thought to name and no alert. An empty thought has no value to quote, so it is called `an empty thought`, and several are counted after the named thoughts, e.g. `…3 of the selected thoughts: "a", 2 empty thoughts`. At most three thoughts are named and the rest are counted, e.g. `…5 of the selected thoughts: "a", "b", "c", and 2 other thoughts`, so that selecting a long list does not overflow the alert. When an alert like this one replaces the multicursor count on desktop, [`multicursorAlertMiddleware`](../src/redux-middleware/multicursorAlertMiddleware.ts) restores the count and its Cancel button once the alert is dismissed. The Command Universe closes over the alert so that the thoughts it names can be seen. A keyboard shortcut that fails `canExecute` raises no alert, since its key then falls through to its default behavior rather than invoking the command. Because `selectedPaths` prefers the multicursors, the predicate returns the same value for every path in the loop, so the one predicate both dims the button and blocks the gesture; no `disallow` branch is needed, and none should be added, since that branch bypasses the multicursor restore described above.
- **`preventDefault`** — call `e.preventDefault()` even when `canExecute` returns false. Useful for keyboard shortcuts that should *always* swallow the keypress.
- **`permitDefault`** — do *not* call `e.preventDefault()` even when the command runs. Useful for shortcuts that piggyback on existing browser behavior (e.g. system copy/paste).
- **`allowExecuteFromModal`** — allow the command to run while a modal is open. Defaults to false; navigation commands set this to true.

### Repeat

`repeat` (Command/Ctrl + .) has no behavior of its own — its `exec` is a noop. `executeCommand` records the last command it executed in `lastCommandStore`, a private ministore in `commands.ts`, and both `executeCommand` and `executeCommandWithMulticursor` resolve `repeat` to it before executing, so the repeated command runs through the normal path with its own `canExecute` and multicursor handling. Resolving before execution (rather than executing from within `repeat.exec`) also keeps `repeat.ts` free of an import of `commands.ts`, which would be circular.

`keyboardIndex` is recorded alongside the command and restored when it is repeated, since it cannot be derived from the Command/Ctrl + . keypress — that keypress matches none of the repeated command's own shortcuts. Without it, repeating `applyColor` would have no swatch to apply and would silently do nothing. `executeCommandWithMulticursor` resolves `repeat` itself and then delegates an already-resolved command, so it forwards the recorded index through executeCommand's `keyboardIndex` option.

Only commands that make an *undoable, non-navigational* change are recorded, so that Repeat repeats the last edit no matter how many navigation or non-undoable commands intervened. The newest undo patch records its command id and whether it is navigational, so no action inference or patch identity comparison is needed. A command with a custom `execMulticursor` is recorded after that function settles. Consequently:

- A chained gesture records its second command. Repeat runs that command against the current cursor or selection.
- Navigation commands (Cursor Down, Jump Back) are skipped — their actions are registered `isNavigation`.
- Commands that dispatch no undoable action (Export, Settings, Command Universe) are skipped, since they add no patch.
- Commands that set `repeatable: false` are never recorded. `undo` and `redo` move through the undo history rather than making a new undoable change, recording `repeat` would recurse, and repeating [Import](#import) would only open the file picker again.
- An asynchronous command is recorded after its Promise settles and its patch exists.

### Undo history and the undo slider

Each undo entry on `state.undoPatches` is a `Patch` ([`undoRedoEnhancer`](../src/redux-enhancers/undoRedoEnhancer.ts)) with two parts: `ops`, the fast-json-patch diff that reverts the change, and patch-level `metadata`. Every patch records the underlying `actionTypes` in first-occurrence order and whether all its actions are navigational. Command patches additionally record an invocation id, command id, authored label, optional input method (`keyboard`, `gesture`, `toolbar`, a command universe, or the system menu), and optional keyboard-shortcut index. Programmatic execution leaves the input method undefined. Direct edits retain action metadata without command attribution. Action-based behavior reads `actionTypes`; command labels and reproduction steps read the command fields. An action may name its step with an `undoLabel` in its payload, which becomes the patch's label and takes precedence over the authored label of the command that dispatched it, because it says what the command actually did: the Note command's patch is labeled "Add Note" by the `setDescendant` that [`toggleNote`](../src/actions/toggleNote.ts) dispatches to create the note (the `setNoteFocus` that moves the caret into the new note belongs to the same command, and so to the same step, so undo returns the caret to the thought), and every edit that [`Note`](../src/components/Note.tsx) dispatches is labeled "Edit Note". Undo and Redo alerts show that label. Undo and Redo preserve the metadata when they recompute a reverse patch, and omit a reverse patch when replay produces no operations. `redoPatches[0]` is the oldest undone entry, i.e. the newest point in the history. A new undo entry discards the redo history only when it changes thoughts. A navigation entry, such as setting the caret after Undo, keeps it, so Redo stays available until something is changed ([issue #6575](https://github.com/cybersemics/em/issues/6575)). The next redo patch was diffed against the state before that navigation, so the enhancer rebases it onto the state after: Redo still restores the undone state, cursor included, and the deeper redo patches, which start from that state, are kept as they are.

`executeCommand` dispatches [`commandTransaction`](../src/util/commandTransaction.ts), a thunk consumed by the existing Redux thunk middleware. The transaction supplies the command with a scoped dispatch that copies immutable `commandMetadata` onto every real action it emits. Arrays, nested thunks, and asynchronous continuations use that same dispatch. Nested command executors inherit the outer invocation, so chained and multicursor commands retain one attribution without adding lifecycle actions to reducers, middleware, or the logger. Because attribution travels on each action, reducer output remains determined by state and action, and an interleaved user edit stays outside an asynchronous command's patch. Adjacent actions with the same invocation may merge; an intervening edit or Undo prevents the invocation from reaching back into earlier history. Repeat checks the invocation id on the newest non-navigation patch so a later no-op execution of the same command cannot replace the last successful command.

An **undo step** may contain more than one patch. A command's adjacent attributed actions, contiguous text edits, and explicitly bracketed multicursor batches each produce a patch with one source of metadata, while the established directional grouping remains unchanged: Undo groups trailing navigation with the destructive patch before it, and a newly created thought with the edit that gives it a value; Redo applies the corresponding grouping in its forward direction, with one difference: it brings a newly created thought back together with the patch after it only when that patch is not navigation alone. A navigation-only patch there is a later caret move, such as a click on another thought, which Undo had folded into the new thought's step as trailing navigation; replaying it with the new thought would leave the caret on the other thought, so Redo restores the new thought with the caret in it and leaves the caret move for the next Redo ([issue #6593](https://github.com/cybersemics/em/issues/6593)). Consecutive navigation actions share one patch only while that patch is all navigation. A navigation action folded into a destructive step, such as the `setNoteFocus` that puts the caret in a note that Add Note created, closes that step, and the next navigation starts a patch of its own: folding a later caret move into the step would cancel the step's own navigation, so Redo would restore the note without the caret ([issue #6574](https://github.com/cybersemics/em/issues/6574)). Formatting held for an empty thought — a `formatSelection` patch that touches `pendingFormat` — gives it no value, so it is never grouped with the thought's creation in either direction, or in the slider: undoing it leaves the empty thought in place. [`getUndoStepCount`](../src/util/getUndoStepCount.ts) owns the directional boundary rules used by the reducers and [`undoSteps`](../src/selectors/undoSteps.ts). The slider retains its structural grouping of formatting with a newly created thought, while keyboard Undo uses the live diff to keep formatting separate. The `undo` and `redo` actions accept an optional patch `count` so the slider can move across whole grouped steps.

#### Redo branches

A change made while there is a redo history does not discard it. [`undoRedoEnhancer`](../src/redux-enhancers/undoRedoEnhancer.ts) sets `state.redoPatches` aside on `state.redoBranches` as a **redo branch** ([`RedoBranch`](../src/@types/RedoBranch.ts)), recorded at its fork: the length of the undo history when the change was made. The forks deeper in the set-aside history move into the branch as nested branches, since they can only be reached by redoing it. Branches live in Redux alongside the undo history, so they last exactly as long as it does and are reset by `clear` with it. An action is never merged into the last undo patch while there is something to redo at the current point, since the redo history and the branches set aside there were recorded on top of that patch. The merge would change the patch beneath them, or drop it when the two net to nothing, as a cursor move back to where the patch began does; the next edit would then bring the undo history back to a branch's fork on top of a different history, and Redo would offer the branch there.

[`redoOptions`](../src/selectors/redoOptions.ts) lists what Redo can restore at the current point, newest first: the redo history itself, and the branches whose fork is this point. At a fork, a history of navigation alone, such as a cursor move made after undo and then undone, is left out, so Redo restores the branch that changes something. Each option carries the time of its first patch (`createdAt` in the patch metadata, which a merged patch keeps from the patch it was merged into) and a summary of the thoughts it creates or edits, found by replaying its ops: its top-most thought, and how many others it changes. A thought it creates and then moves, as Indent does, is counted under the parent the branch leaves it in, so its descendants read as descendants; a thought it only moves is not counted. Meta attributes are left out, so a branch that only pins a thought is described by its action label. A Redo step that spans two patches stops at a fork between them, so that it never carries the history past a point where a branch was set aside. Two cursor moves, for example, undo as one step, and an edit made between them would otherwise leave its branch unreachable. [`isRedoEnabled`](../src/selectors/isRedoEnabled.ts) holds whenever there is an option, which includes a branch alone at an empty redo history, as after a change that netted to nothing was dropped from the undo history.

With more than one option, `redoActionCreator` opens the **Redo chooser** ([`RedoChooser`](../src/components/RedoChooser.tsx)) instead of redoing. Every activation of Redo goes through it — keyboard, toolbar, gesture, system menu, and native iOS redo — so all of them open the same chooser. On a touch device it first dismisses the virtual keyboard, as Open Command Center does, so that the keyboard does not stay up beside the chooser; `keyboardOpen` is not undoable, so dismissing it leaves the fork in place. The chooser is an edge-to-edge sheet that slides up from the bottom of the screen like the Command Center, on every platform, with the Command Center's easing (`util/sheetEasing`), and title, and its blur, falloff and glow, which the two share as [`SheetBlur`](../src/components/SheetBlur.tsx), [`SheetFalloff`](../src/components/SheetFalloff.tsx) and [`useSheetTransforms`](../src/hooks/useSheetTransforms.ts), so it sits beside the thoughts like a keyboard rather than over them like a dialog; on a wide window its content is kept to a readable width. The sheet is at most 70% of the screen tall, so the thoughts stay in view above it; react-modal-sheet sets its own `maxHeight` inline for `detent='content'`, after any style it is given, so the limit is an important rule. Only the list scrolls, under the title and the line of help below it, and the arrow keys keep the highlighted row in view. Each option reads like `5 minutes ago: "Philosophy" and five descendants`; when every option at the fork changes a single thought, as different edits of one thought do, the options show only that thought's text. A thought's value is rendered as HTML, as `ContentEditable` renders it in the editor, so its formatting shows; options whose visible text is the same, such as two branches that only format a thought differently, also show the label of the branch's first action, such as `Bold`, beside the time on the line under the text, and in the option's accessible name; a branch that leaves its thought empty reads as the editor's placeholder, `This is an empty thought`, rather than as a blank row; a long value is cut by the row's ellipsis rather than by truncating the HTML, and screen readers get the plain text. The highlighted row, which Enter chooses, is lit with the Command Universe's glow, which the two share as [`RowGlow`](../src/components/RowGlow.tsx), fitted to the option's icon and text rather than the full width of the row, and the other rows are dimmed; its font weight does not change, since that would read as the formatting of the thought; on touch devices it marks the newest branch. ↑ and ↓ or the mouse move the highlight; Enter, a click or a tap chooses; and Escape, dragging the sheet down, or a tap on empty space in the editor closes it without changing anything, as that tap closes the Command Center (see `clickOnEmptySpace` in [`Content`](../src/components/Content.tsx)). The chooser and the Command Center are never open together, since both are sheets in the same place: opening the chooser closes the Command Center, ending its multiselect as closing it always does ([`toggleRedoChooser`](../src/actions/toggleRedoChooser.ts)), and opening the Command Center closes the chooser ([`toggleDropdown`](../src/actions/toggleDropdown.ts)). The chooser's text cannot be selected, since a long press there is the user reaching for an option: on iOS a long press on unselectable text selects the page around it instead, so the body cannot be selected while the chooser is open. The sheet is rendered in a portal outside `MultiGesture`, but `MultiGesture` listens on the body, so `shouldCancelGesture` in [`AppComponent`](../src/components/AppComponent.tsx) abandons a touch that starts on the sheet. Otherwise a touch in the gesture zone would be traced as a gesture and have its scrolling prevented, and a long list could not be scrolled there. A touch that moves the list where it cannot scroll is prevented on the sheet, so that the sheet's drag takes it rather than the page behind: Safari on iOS ignores the `pan-down` touch-action that react-modal-sheet sets at the top of the list to hand a downward drag to the sheet, so without this a slow drag down scrolled the thoughts behind the sheet instead of closing it. The chooser is not a modal. It has no backdrop, so the editor and the toolbar above it can be used, and gestures, the system menu and keyboard shortcuts work as they do without it. It listens in the capture phase for ↑, ↓, Enter and Escape without modifiers, and keeps only those from the app; it leaves them alone in a text field, such as the query of the find bar, and while the Command Universe, a modal or the sidebar is open over it. When the undo history changes while it is open, such as when the user undoes, edits a thought or moves the cursor, the options it lists can no longer be redone from there, so `undoRedoEnhancer` closes it. The branches are kept, and Redo opens the chooser again once the history is back at the fork. Choosing redoes one step of the chosen branch, as Redo always does, and further Redos follow that branch; the option describes the whole branch because the user is choosing which branch to go down. Redo's description, which the Command Universe and the gesture menu show, names the action it would redo when there is one option, and none at a fork.

Choosing an option dispatches `redo` with its `branch`, and does nothing once the chooser has closed: the rows stay on screen, and clickable, while the sheet slides away, so the second click of a double click would otherwise redo a second step. The enhancer swaps that branch in for `state.redoPatches` before redoing: the redo history it replaces is set aside as a branch at the same fork, and the chosen branch's nested branches become reachable. Further Redos then follow the chosen branch without asking until they reach the next fork. With a single option Redo behaves as it always has, redoing a set-aside branch directly when the redo history is empty.

The undo slider follows the current redo history only: it passes a `count`, which never opens the chooser.

The **undo slider** ([`UndoSlider`](../src/components/UndoSlider.tsx), toggled by its toolbar button or by a long press on Undo or Redo) is an rc-slider range over those steps, capped at twenty, with the present at the right. Its two handles start together at the present with the *start* handle on top. Dragging the start handle back reveals the *end* handle, which always stays at least one step after the start (except at the present, where the two coincide); the start handle stops one step before the end handle rather than pushing it. Dragging or tapping either handle moves the thoughtspace to the point in time under it, so after dragging the end handle the user sees the end point while the start handle is preserved, and a tap on the start handle returns to the start point. The command or action label that produced each handle's point in time is rendered under the handle. The slider is not bound to the cursor, so it stays open when a step it moves through removes the cursor thought, as undoing the creation of the only thought does, even though [`closeDropdownsWhenCursorNull`](../src/redux-middleware/closeDropdownsWhenCursorNull.ts) closes the toolbar dropdowns then. The handles live in the state of `UndoSlider` rather than of the slider itself, which is unmounted while the slider is closed, so that closing and reopening it leaves them where the user put them. They reset to the current state whenever the total number of patches changes, i.e. when a new action sets the history ahead of the current state aside as a [redo branch](#redo-branches) and they no longer refer to the same steps. Opening the slider flushes any pending throttled edit through `commandEmitter`, and so does each move (see [Flushing pending edits](#flushing-pending-edits)): the slider is not a command, so nothing else would flush for it, and an edit typed just before it was opened would be missing from the steps and lost as soon as the slider moved the thoughtspace.

The copy button to the right of the slider copies a **bug report** for the undo steps between the handles ([`stepsToReproduce`](../src/selectors/stepsToReproduce.ts)): under *Steps to Reproduce*, the whole thoughtspace at the start point, exported as plain text with meta attributes inside a markdown code block (omitted when it is empty, which exports as the root's placeholder value rather than as nothing), followed by one numbered description per undo step up to the end point; under *Current Behavior*, the thoughtspace at the end point; and an empty *Expected Behavior* heading to fill in. The selector reconstructs the state before and after every patch by applying history from the current state. Command patches describe how the command was invoked—such as ``Press `Shift + Backspace`.``, ``Tap the Delete button.``, or `Cursor Forward (←).` for a gesture, drawn as arrows—using the recorded activation surface and keyboard-shortcut index, then infer the affected thought or structural effect from the operations and surrounding states. Direct-action patches retain the existing action-specific descriptions. Cursor and selection setup is inserted when it differs from the state left by the preceding step.

### Adding a new command

1. Create `src/commands/yourCommand.ts`. Default-export a `Command` object with at minimum `id`, `label`, `exec`, and `multicursor`. Name the command in the singular — `defineTerm`, not `defineTerms` — since a command affects a single thought by default, and carry the singular through all internal terminology (file name, `id`, action names, variables). Multiselect support is secondary and may call for plural forms only in certain user-facing labels.
2. Add `export { default as yourCommand } from './yourCommand'` to [`src/commands/index.ts`](../src/commands/index.ts).
3. Pick at least one activation surface:
   - `keyboard` — a `Key` object or string. The `index()` startup pass will warn if you collide with an existing shortcut.
   - `gesture` — a string of `l/r/u/d` characters (or array of strings).
   - Toolbar — add an `svg`, `isActive`, and (optionally) `longPress`. Add the `id` to the appropriate category group of the appropriate difficulty level in `COMMAND_DIFFICULTIES` ([`constants.ts`](../src/constants.ts)).
   - System menu — add a `systemMenu`, and commit the `desktop/menu.json` that `yarn tauri:menu` or the next desktop build writes (see [System menu](#system-menu)).
4. Decide multicursor behavior. If you skip this and set `multicursor: true`, consider whether `filter` or `execMulticursor` is more appropriate before merging.
5. Add tests under `src/commands/__tests__/`.

A command file is typically self-contained: it imports the action creator(s) and selectors it needs and dispatches them in `exec`. Avoid putting business logic in the command file — keep it in actions/selectors so the command stays a thin wiring layer.

## Reference

The full list of user-facing commands. For the canonical, always-up-to-date set, read [`src/commands/`](../src/commands) directly.

### Back

Move the cursor up a level. If Clear Thought is active, cancel it instead and leave the cursor where it is. When thoughts are selected, deselect them and select the parent of each selected thought instead — except on desktop, where <kbd>Escape</kbd> clears the selection rather than moving it. With no cursor in [Quick Add](#quick-add), leave it and restore the cursor from before it was opened.

<kbd>Escape</kbd>

https://github.com/user-attachments/assets/ab558971-0839-4a46-a421-e074509795f0

### Forward

Move the cursor down a level. When thoughts are selected, deselect them and select the thoughts one level forward instead: the visible children of each selected thought, or its contexts when its context view is active.

### Cursor Up

Move the cursor up.

<kbd>↑</kbd>

### Cursor Down

Move the cursor down.

<kbd>↓</kbd>

### Next Thought

Move the cursor to the next thought, skipping expanded children.

<kbd>Command + ↓</kbd>

https://github.com/user-attachments/assets/d6e73a0c-21e9-4677-94d8-2c98b60c501a

### Previous Thought

Move the cursor to the previous thought.

<kbd>Command + ↑</kbd>

https://github.com/user-attachments/assets/425a64ce-6634-465e-ab5b-c7562fd11c40

### Move Cursor Forward

Move the current thought to the end of the previous thought or to next column in table view.

<kbd>Tab</kbd>

### Move Cursor Backward

Move the current thought to the next sibling of its context or to previous column in table view.

<kbd>Shift + Tab</kbd>

### Jump Back

Move the cursor to the last thought that was edited.

<kbd>Command + j</kbd>

https://github.com/user-attachments/assets/8ed929ad-e8cb-4843-9f8d-3b8581bceeb1

### Jump Forward

Move the cursor to the next edit point. Reverses jump back.

<kbd>Command + Shift + J</kbd>

https://github.com/user-attachments/assets/6c294b5d-0a02-4298-9069-9471cc52667d

### Indent

Indent the current thought one level deeper.

<kbd>Tab</kbd>

https://github.com/user-attachments/assets/85c8e16a-4861-4002-8c49-2b6fc69e284c

### Outdent

Outdent? De-indent? Whatever the opposite of indent is. Move the current thought up a level.

<kbd>Shift + Tab</kbd>

https://github.com/user-attachments/assets/39bf1ddd-d780-4a4c-8256-1ee7dbfb4311

### Swap Parent

Swap the current thought with its parent. The children keep their position while the two thoughts trade places, so the parent's other children end up under the current thought and the current thought's children end up under the parent. The exceptions are `=done`, which marks a thought as completed, and `=favorite`, which lists the thought itself in Favorites. They describe the thought rather than its children, so each stays with the thought it belongs to.

Swap Parent is disabled when two or more selected thoughts are siblings, since swapping each of them with the parent in turn would scramble the subtree. Selected thoughts with different parents are each swapped with their own parent.

https://github.com/user-attachments/assets/0ca1a77b-e174-4884-9606-739a94cde039

### Swap Grandparent

Swap the current thought with its grandparent, leaving the parent in between where it is. The two thoughts exchange places in the tree and each adopts the other's children. Swap Grandparent is disabled when two or more selected thoughts are siblings, since swapping each of them with the grandparent in turn would scramble the subtree. Selected thoughts with different parents are each swapped with their own grandparent.

### Command Universe

Opens the Command Universe, where commands can be executed by name.

<kbd>Command + p</kbd>

https://github.com/user-attachments/assets/5466ad2a-6b7c-4869-a23c-03d9d752dc9b

### Find

Opens the find bar, which finds text in the rendered thoughts as it is typed, ignoring case. Enter and Shift + Enter, or the find bar's down and up buttons, step through the matches, wrapping around at the ends, and scroll the current match into view without moving the cursor: into the middle of the part of the viewport between the find bar and the bottom nav bar, unless it can already be seen there. Escape, or the close button, closes the find bar and moves the cursor to the current match, with the caret at its end, and any other command does the same before it executes. Moving the cursor to the match dismisses a multiselection first, as closing the sidebar does, so a command executes on the match rather than on the selection, and the selected thoughts are not left looking as if they were being edited (see [Multi edit mode](cursor-and-caret.md#multi-edit-mode)). Without a match, the cursor and any multiselection are left as they were. A click anywhere in the find bar other than the query keeps the focus in the query, since the find bar closes when the query loses the focus, as when a thought is clicked. Collapsed and hidden thoughts, and thoughts virtualized below the viewport, are not rendered, so they cannot match, as with a browser's own find. Nor can a thought that autofocus hides, which is rendered faded out but cannot take the cursor; `Editable` marks it `data-invisible`.

The matches are painted with the [CSS Custom Highlight API](https://developer.mozilla.org/en-US/docs/Web/API/CSS_Custom_Highlight_API), which leaves the contenteditable DOM of the thoughts untouched. WebKit (macOS 26.3) does not repaint text when a highlight is removed from the registry or replaced, which left matches painted on screen after the find bar had closed, so every change of the highlights also registers and removes a highlight of each thought that held a match, which WebKit does repaint. The cursor is moved by focusing the matched thought's editable, whose `onFocus` sets the cursor on its own Path, since the DOM does not carry one. The rendered thoughts are searched again when they change, e.g. as a scroll renders thoughts that were virtualized, at most every 100 ms. The search reads no layout, and the highlights are replaced only when the matches change. Binding Command/Ctrl + F keeps it from the browser's find bar, which the desktop app's webview does not have on macOS. Desktop only, like the Command Universe: on a touch device the command cannot execute, which leaves Command + F to the browser's own find.

<kbd>Command + f</kbd>

### Open Command Center

Opens a special keyboard which contains commands that can be executed on the cursor thought. Opening it selects the cursor thought as a multicursor, so every command tapped there runs through `executeCommandWithMulticursor` on a selection of exactly one thought. A `disallow` command is therefore still executable from the Command Center; it only alerts once a second thought is selected. Likewise the cursor's subthoughts stay visible for as long as it is the only selected thought: [`expandThoughts`](../src/selectors/expandThoughts.ts) collapses a selected cursor only when other thoughts are selected with it.

Both [`openCommandCenter`](../src/commands/openCommandCenter.ts) and [`closeCommandCenter`](../src/commands/closeCommandCenter.ts) set `showCommandCenter` themselves rather than leaving [`multicursorAlertMiddleware`](../src/redux-middleware/multicursorAlertMiddleware.ts) to derive it from the selection they changed. The middleware governs multiselection changes, and it deliberately ignores them in states where the Command Center is hidden with the selection intact — over an edit ([Clear Thought](cursor-and-caret.md#multi-edit-mode)), under the Undo Slider, and while `isMulticursorExecuting` is set. In each of those the user can see the panel's actual state, so an explicit gesture must move it rather than be filtered out: swiping up over a hidden panel re-opens it (the selection is already there, so there is nothing for `addMulticursor` to add), and swiping down over a visible one closes it outright instead of clearing the selection and waiting for the middleware to notice. Deciding on `showCommandCenter` rather than on `hasMulticursor` is what keeps the panel from getting stuck open or stuck closed with its own gesture inert.

Opening it from a note selects the note's thought with the caret gone, just as it does from a thought. Both editables blur themselves as soon as a selection starts (see `Editable` and [`Note`](../src/components/Note.tsx)), which closes the keyboard, so the same holds for any command that opens the Command Center by selecting thoughts, such as Select Between ([#6413](https://github.com/cybersemics/em/issues/6413)). Clear Thought is different on purpose: there the caret is the multi-edit session, so swiping up re-opens the sheet over it without touching the keyboard.

The sheet is lifted above the keyboard only while it is open (`avoidKeyboard={isOpen}` in [`CommandCenter`](../src/components/CommandCenter/CommandCenter.tsx)). On Chromium react-modal-sheet pads the sheet with the live `env(keyboard-inset-height)`, so a keyboard that rises while the sheet is closing — as it does after Note — would otherwise grow the sheet back into view in the middle of its exit. The prop only takes effect because of the [react-modal-sheet patch](../.yarn/patches/react-modal-sheet-npm-5.6.0-f2ff243f4a.patch): with `unstyled`, the unpatched library writes that padding into its shared, module-level scroller style object rather than a copy, so after the first open every render would keep it regardless of `avoidKeyboard`. The patch copies the style before padding it.

Swiping up with no cursor and nothing selected cannot open the Command Center, and swiping up while it is already open is more likely to be an attempt to scroll; both show the scroll zone help alert on the second attempt within ten seconds.

### Close Command Center

Closes the command center if it's open. You can also just tap on the empty space.

### Gesture Menu

Opens the gesture menu where commands can be executed by gesture.

### Help

Opens the Help screen, which contains the tutorials and a list of all commands.

<kbd>Command + /</kbd>

https://github.com/user-attachments/assets/39430230-e460-4644-82fc-fb4b4c0efcf7

### Home

Navigate to Home. In [Quick Add](#quick-add), leave it for the home context.

<kbd>Command + Option + h</kbd>

https://github.com/user-attachments/assets/f9d81d8f-f03e-45d3-850e-55f9f4b56a0d

### New Thought

Create a shiny new thought.

<kbd>Enter</kbd>

https://github.com/user-attachments/assets/a45722e9-efad-421c-80fd-bb71e65398fb

### New Thought (above)

Create a new thought immediately above the current thought.

https://github.com/user-attachments/assets/bbeb1798-468d-49a9-b9de-de5bcf7d52de

### Quick Add

Toggle the absolute context, a separate list for jotting down thoughts quickly without choosing where they go. It shows every thought in the absolute context, and new thoughts created without a cursor go there. Opening it clears the cursor, and closing it restores the cursor from before it was opened. Back with no cursor, or Home, also closes it. In the desktop app on macOS, [Global Quick Add](#global-quick-add) adds a thought to it from any app.

<kbd>Command + Control + a</kbd>

### New Subthought

Create a new subthought in the current thought. Adds it to the bottom of any existing subthoughts.

<kbd>Command + Enter</kbd>

https://github.com/user-attachments/assets/616a632b-00a2-430d-a0c1-69977fc6b1a2

### New Subthought (above)

Create a new subthought in the current thought. Add it to the top of any existing subthoughts.

<kbd>Command + Shift + Enter</kbd>

https://github.com/user-attachments/assets/8fbe2754-dcff-4874-803d-149352585986

### New Subthought (next)

Add a new thought one level up. Same as creating a new thought and then outdenting it.

It is disabled at the root, which has no level up.

<kbd>Command + Option + Enter</kbd>

https://github.com/user-attachments/assets/e7077d5d-2387-48b5-8a60-c944d38889ec

### New Grandchild

Create a thought within the first subthought. With a multiselect, a new grandchild is created in every selected thought; the new grandchildren are then selected, with the cursor on the last of them. With no cursor, the root stands in for it, so the new thought is created within the first visible thought in the root. The command is disabled when any selected thought — or the root, when nothing is selected — has no subthought to create the grandchild in; invoked anyway by gesture or the Command Universe, it alerts the selected thoughts, or the cursor thought, that have none.

### Categorize

Move the current thought into a new, empty thought at the same level. With a multiselect, every selected thought moves into the new category — and when every visible sibling is selected, the meta attributes that describe the parent's children — `=view`, `=sort`, and the `=children`, `=grandchildren`, and `=descendants` containers — follow them into the category, each moving whole with everything it holds. The parent's own direct `=pin` stays, since it pins the parent itself rather than the wrapped children. The category takes the place of the thought it wraps, except in a sorted context, where it is ranked by the sort condition like any other newly created thought — so a `Created` context puts it at the end, newest last. See [data-model.md → Visibility and sorting](data-model.md#visibility-and-sorting).

<kbd>Command + Option + o</kbd> or <kbd>Command + ]</kbd>

https://github.com/user-attachments/assets/4255766e-8c9d-4cdf-a140-573ab82399ae

### Uncategorize

Deletes the current thought and moves all its subthoughts up a level. If the thought is a favorite, its `=favorite` attribute is deleted with it rather than moved up, so the parent does not become a favorite. A thought with no subthoughts other than meta attributes is left unchanged, and the alert "Unable to uncategorize thought with no children" is shown instead.

In the Context View, Uncategorize applies to the selected context, with the same rules applied to its own children: the thought moves up into the context's parent, which replaces the context in the Context View. The Context View stays open with the cursor on that parent, which is the home context when the uncategorized context was top-level. The home context itself is left unchanged.

<kbd>Command + Option + c</kbd>

https://github.com/user-attachments/assets/a0da2b2a-925e-4f6a-9924-3bba37b7feb2

### Extract Subthought

Extract selected part of a thought as its child.

<kbd>Command + Control + e</kbd>

https://github.com/user-attachments/assets/e415abf1-6c1e-4ffd-b7aa-0fdf372effbc

### Extract Category

Extract selected part of a thought as its new parent. Where Extract Subthought draws the selection down into a child, Extract Category lifts it up into a parent: the rest of the thought — and every other selected thought — is moved into a new category whose value is the extracted text. When the selected thoughts do not share a parent, Categorize refuses and nothing is extracted.

<kbd>Command + Control + Option + e</kbd>

### Define Term

Adds a 10–20 word AI-generated dictionary entry as the first subthoughts of each selected thought. The entry is split on semicolons and periods into sibling subthoughts in reading order, each capitalized and stripped of trailing punctuation and whitespace. The selected thought's own value is not changed. The command is disabled when any selected thought is empty or has another AI request in progress.

While the request is in flight, each selected thought is marked `generating` without changing its stored value. The thought keeps its text and gets the same shimmer highlight as Generate Thought until the request settles. The shimmer masks existing paint so colors, backgrounds and native emoji stay visible. Notes shimmer along with their owning thought, preserving their text and formatting.

On first use, em shows the same blocking AI data disclosure as Generate Thought. The command sends the visible text of all selected thoughts to `${VITE_AI_URL}/defineTerm` in one request, and the service generates all definitions in one structured LLM response. A valid response is applied as one undo step; a failed or malformed batch leaves the thoughts unchanged. If an individual thought is edited or deleted before the request finishes, its definition is discarded rather than being added under the newer state. Server errors are shown in the error banner, and rate limiting asks the user to try again later.

Gesture: ↑ → ←

### Generate Thought

Generates a thought using AI.

On first use of the AI generation path on a device, em shows a blocking disclosure modal. The user can cancel, allow the current use only, or allow future uses without seeing the notice again. Choosing either allow option resumes the request that opened the disclosure. The command's completion remains pending until that request finishes; canceling the disclosure settles it as canceled. A remembered acknowledgement can be removed later under Settings → AI Data Acknowledgment. The command sends the relevant current thought context (ancestors and sibling values around the cursor thought) in a JSON request to the OpenAI-backed AI service at `${VITE_AI_URL}/generateThought`. The indented outline marks context thoughts with `[]` and the replacement target with `[x]`. Sibling metaprogramming attributes are omitted from the outline, since they configure the app rather than describe the user's thoughts; they are omitted whether or not Show Hidden Thoughts is on, so that a view toggle cannot change what leaves the device. The target itself is always included, even when it is an attribute, and an attribute in the ancestor path is kept so that the outline never places the target under a parent that is not its own. The service returns a complete replacement for each selected thought, not text to append to its current value. Multiple selected thoughts are sent as one request with one outline per thought, generated in one LLM completion, and applied all or nothing: a failed or malformed response leaves every selected thought unchanged. They can be reverted together with one undo. A selected empty thought whose first child is a URL fetches its webpage title alongside the AI request instead of being included in it. `VITE_AI_URL` is the service's base URL so other AI routes can share it. The AI API is rate-limited per IP; when the limit is reached, the command asks the user to try again later. The URL-title branch of this command does not call the AI service.

While the request is in flight, each selected thought is marked `generating` without changing its stored value. An empty thought shows a "Generating Thought" placeholder; a thought that already has text keeps that text. Both get a shimmer highlight until the request settles. The shimmer masks existing paint so colors, backgrounds and native emoji stay visible. Notes shimmer along with their owning thought, preserving their text and formatting.

<kbd>Command + Option + g</kbd>

### Generate Emoji

Generates ten ordered emoji for the current thought using AI and prepends the best match. Repeating the command cycles through the cached alternatives without making another request; editing the thought after generation causes the next use to request fresh alternatives and replace the previously generated prefix. An existing emoji that was not generated by the command is treated as part of the thought and preserved.

While the request is in flight, each selected thought is marked `generating` without changing its stored value. An empty thought shows a "Generating Emoji" placeholder; a thought that already has text keeps that text. Both get the same shimmer highlight as Generate Thought until the request settles. The shimmer masks existing paint so colors, backgrounds and native emoji stay visible. Notes shimmer along with their owning thought, preserving their text and formatting.

Generate Emoji uses the same blocking AI data disclosure, rate limiting, failure recovery, and `${VITE_AI_URL}` service as Generate Thought, calling `/generateEmoji` with the thought values. Multiple selected thoughts are sent in one request and generated in one LLM completion, and the batch is applied all or nothing: a failed or malformed response restores every selected thought. Selected thoughts that still show a value the command produced cycle their cached alternatives instantly and are left out of the request. The whole selection can be reverted together with one undo.

Gesture: ↑ → ↓

### Organize Thoughts

Restructures the selected sibling thoughts and their descendants using AI. This may categorize them under new parent thoughts, split long thoughts into smaller ones, and reorder them more logically. The parent and unselected siblings are sent as read-only context and are left in place. The command is disabled when the selection spans different parents, when a context view is active, or when any selected thought already has an AI request in progress.

While the request is in flight, each reorganizable thought is marked `generating` without changing its stored value. An empty thought shows a "Reorganizing Thought" placeholder; a thought that already has text keeps that text. Both get the same shimmer highlight as Generate Thought until the request settles. The shimmer masks existing paint so colors, backgrounds and native emoji stay visible. Notes shimmer along with their owning thought, preserving their text and formatting.

On first use, em shows the same blocking AI data disclosure as Generate Thought. The command sends a numbered indented outline of the selected thoughts (and their descendants), their parent, and unselected siblings to `${VITE_AI_URL}/organizeThought` in one request. The model returns the final state in the same indented format, retaining `[n]` for existing thoughts and using `[new]` for categories and split pieces; the AI service validates every id and converts that text to the recursive JSON tree consumed by the app. Existing thoughts keep their prompt ids so duplicate text is unambiguous. A valid response is applied as one undo step, and the originally selected thoughts remain selected at their new paths so the bullet indicators stay in sync with the desktop alert and Command Center. A failed or malformed result leaves the thoughts unchanged. If a selected thought is edited or deleted before the request finishes, the reorganization is discarded. Server errors are shown in the error banner, and rate limiting asks the user to try again later.

Gesture: ↑ → ↑

### Delete

Say goodbye to the current thought. Hit undo if you are not ready to part ways.

<kbd>Command + Option + Shift + Backspace</kbd>

https://github.com/user-attachments/assets/34a928f4-bcac-49bd-b417-bbd1e4a4c1ef

### Archive

Move the thought to a hidden archive. It can be recovered or viewed by toggling hidden thoughts.

<kbd>Command + Shift + Backspace</kbd>

https://github.com/user-attachments/assets/4818bbbd-6df5-44a1-843d-658252ebb822

### Clear Thought

Clear the text of the current thought. A quick recovery after you have changed your mind.

<kbd>Command + Option + Shift + C</kbd>

https://github.com/user-attachments/assets/95f037cc-cf88-4392-98fb-4d79cdae4fba

### Bump Thought Down

Bump the current thought down one level and replace it with a new, empty thought. When multiple thoughts are selected, their parent is bumped down and the selected thoughts are moved into the new thought.

A leading emoji labels the thought it is attached to rather than being part of its text, so it stays behind — along with the whitespace that separates it — and only the text it labels is bumped down. The caret is placed after it, ready for the replacement text. A thought that is nothing but an emoji has no text to separate, so it is bumped down whole as usual.

<kbd>Command + Shift + D</kbd>

https://github.com/user-attachments/assets/838c3546-4aa0-4256-af89-621356b455ad

### Move Thought Down

Move the current thought down.

<kbd>Command + Shift + ↓</kbd>

https://github.com/user-attachments/assets/600d6d58-a481-4a8e-91a5-60d8a91c3a19

### Move Thought Up

Move the current thought up.

<kbd>Command + Shift + ↑</kbd>

https://github.com/user-attachments/assets/74dc6532-f7aa-42a3-acaa-9621fbaf4dd8

### Join Thoughts

Join all thoughts at the same level into a single thought.

<kbd>Option + j</kbd>

https://github.com/user-attachments/assets/1f7a91e0-4dd5-4054-b463-9e3b724a8d57

### Merge Duplicates

Merges all duplicate siblings at the same level as the cursor. The first thought of each duplicated value is kept, and the children of the rest are moved into it. Empty thoughts are never treated as duplicates.

### Split Sentences

Splits multiple sentences in a single thought into separate thoughts. A parenthetical at the end of the thought is split off into a child before anything else, e.g. `This is a thought (and a subthought)`; otherwise sentence punctuation (`.;!?`) takes priority over every other delimiter.

A thought that contains only a single sentence is split at its highest-precedence delimiter. A dash surrounded by whitespace or a colon splits it into a main thought and a child, e.g. `one - 1` and `Start: 1` both become a thought with a single child; the right side is then split on its commas, e.g. `Shopping list - apples, bananas` becomes a thought with two children. A colon only splits when it is followed by whitespace, so that a time such as `10:30` is left intact. If there is no such dash or colon, a copula splits it into a subject and a predicate as described below. If there is no copula either, a slash splits it into a chain of descendants, e.g. `one/two/three`. If there is no slash either, it is split into siblings on commas, then on the symbols `↑↓←→+`, then on the words "vs", "or", and "and", in that order. Like operators, "vs" binds more loosely than "or", which binds more loosely than "and", so the loosest word present is the one split: `A vs B vs C` becomes the siblings `A`, `B`, and `C`, and `Cats and dogs vs birds` becomes `Cats and dogs` and `birds`. "vs" and "or" do not split a hyphenated word such as `do-or-die`. A hyphenated "and" compound at the end of the thought, such as `set-and-forget`, is a list of single words rather than a sentence joined by "and", so it is split before the word "and" is, though after "vs" and "or": the words before it become the main thought and its words become children, e.g. `Implies set-and-forget` becomes `Implies` with the children `set` and `forget`, and a thought that is only the compound splits into siblings. A period that belongs to an abbreviation, a decimal, or a url is not a sentence boundary, so `Mr. Jones → and me` also counts as a single sentence; such a thought splits on its commas and symbols, but not on "vs", "or", or "and", which commonly joins the parts of one sentence, e.g. `Fruit cost: apple $10.23 and pear $10.70`. A dash without surrounding whitespace is usually part of a compound word, such as `Jean-Michel`, so it has the lowest precedence of all: `Jeff Koons, Jean-Michel Basquiat` splits on the comma and `a → b-c` on the arrow, and only a thought with no other delimiter, such as `one-1`, splits into a main thought and a child at such a dash.

A copula, that is `is`, `are`, `was`, or `were`, splits a single sentence that has no colon and no dash surrounded by whitespace into its subject as the main thought and its predicate as the child. The predicate loses its leading article and is capitalized when the subject is, so `Attention is the most valuable resource` becomes `Attention` with the child `Most valuable resource`, and `attention is the most valuable resource` becomes `attention` with the child `most valuable resource`. Like the right side of a dash, the predicate is split on its commas, e.g. `Best fruits are apples, bananas, oranges` becomes a thought with three children. Only a sentence with exactly one copula is split this way: `The sky is blue and the grass is green` is two clauses, so it splits into siblings on "and" instead. A sentence whose subject is a bare pronoun, such as `This is a single sentence` or `There is a problem`, is left intact, since the pronoun would make a meaningless thought on its own. The copula ranks above a slash, so `Input/output is the bottleneck` becomes `Input/output` with the child `Bottleneck`, and above a dash without surrounding whitespace, so `Jean-Michel is a painter` becomes `Jean-Michel` with the child `Painter`.

A thought that none of the delimiters split is split at the caret instead: the text before the caret becomes the main thought and the text after it becomes its child, e.g. `Hello wo|rld` becomes `Hello wo` with the child `rld`. Only a collapsed selection counts as the caret, and only when it is strictly inside the text, so a caret at the start or the end of the thought, or a range of selected text, leaves the thought intact and the command reports that there is nothing to split. A delimiter always takes priority over the caret. Under a multiselect, the caret belongs to the one thought that owns the browser selection; the other selected thoughts are split only at their delimiters.

<kbd>Command + Shift + S</kbd>

*Note: There is a known bug where the height of the first thought is incorrect after Split Sentences.*

https://github.com/user-attachments/assets/690450bb-30a2-4858-aa44-132a38498ebb

### Select All

Selects all thoughts at the current level and clears selections at other depths. May reduce wrist strain.

When thoughts are selected, the current level is the level of the selected thoughts, even if the cursor is at a different
depth: the siblings of every selected thought are selected, under each of their parents
([`getSelectionSiblingPaths`](../src/selectors/getSelectionSiblingPaths.ts)). Otherwise it is the level of the cursor.

When all thoughts at the current level are already selected, it becomes Deselect All and clears the selection instead,
on every platform. This includes a selection that is being edited with Clear Thought
([Multi edit mode](cursor-and-caret.md#multi-edit-mode)): the other thoughts are deselected and the cursor thought stays
in edit mode.

<kbd>Command + Option + a</kbd> or <kbd>Command + a</kbd>

### Select Between

Selects all sibling thoughts between two selected endpoints, wherever the cursor is. On desktop, Command/Ctrl-click an
unselected thought to set the fixed anchor, then Shift-click an endpoint. Subsequent Shift-clicks adjust the endpoint, replacing only the
active range while preserving separately selected or previously committed ranges. With no active multiselect,
Shift-click selects the clicked thought and establishes it as the anchor. If the anchor is deselected, the last
remaining selected thought becomes the next anchor.

### Copy Cursor

Copies the cursor and all descendants. When thoughts are selected, copies the selection instead, skipping any selected thought that is already a descendant of another ([`getMulticursorThoughtIds`](../src/selectors/getMulticursorThoughtIds.ts)). It only reads the thoughtspace, so it leaves the cursor, the selection, and the undo history untouched.

<kbd>Command + c</kbd>

### Delete Empty Thought Or Outdent

<kbd>Backspace</kbd>

### Bold

Bolds the current thought or selected text.

<kbd>Command + b</kbd>

### Italic

Italicizes the current thought or selected text.

<kbd>Command + i</kbd>

### Strikethrough

Formats the current thought or selected text with strikethrough.

<kbd>Command + s</kbd>

### Underline

Underlines the current thought or selected text.

<kbd>Command + u</kbd>

### Code

Formats the current thought or selected text as code.

<kbd>Command + k</kbd>

### Clear Formatting

Clears all formatting from the current thought or selected text.

<kbd>Command + 0</kbd>

### Letter Case

Changes the letter case of the current thought or selected text.

### Text Color

Change the text color or highlight color to your liking.

### Note

Add a small note beneath a thought. Cute!

<kbd>Command + Option + n</kbd>

### Swap Note

<kbd>Option + Shift + N</kbd>

Convert a thought to a note.

https://github.com/user-attachments/assets/60f34371-9fac-4394-a4fd-6f9ccd0f363d

When activated on a thought that already has a note, converts the note to a thought instead.

Swap Note is disabled when two or more selected thoughts are siblings. Converting siblings to notes would overwrite their shared parent's note, since a thought holds only one note. When the selected thoughts have different parents, Swap Note applies to each thought individually.

Swap Note only converts literal notes. Path-based notes reference existing thoughts and cannot be swapped; use Note to edit their content. A thought in the home context with a path-based note retains the home-context conversion restriction.

https://github.com/user-attachments/assets/f25656ff-c347-4543-9da6-f47a46c656ef

### Open Portal

Opens a portal on the current thought. The portal shows all contexts throughout your thoughtspace in which the thought can be found. Use the same command, labelled Close Portal while the portal is open, to close it. Portal is the user-facing name of the [context view](data-model.md#context-view-1); the code keeps the name context view.

<kbd>Option + Shift + S</kbd>

https://github.com/user-attachments/assets/3592bcca-031d-40a0-b463-3424712e59d1

### Prose View

Display subthoughts of the current thought as indented paragraphs.

<kbd>Option + Shift + P</kbd>

### Table View

Display the current list as a table, with subthoughts rendered in the second column.

Run it with the cursor on one of the list's children, not on the list thought itself: it sets `=view/Table` on the cursor's parent.

<kbd>Option + Shift + T</kbd>

https://github.com/user-attachments/assets/accb2319-5926-4fe3-856b-cb4da3c218ab

### Sort

Change the sorting option for the current context. Rotates through manual, alphabetical, and reverse alphabetical.

<kbd>Command + Option + s</kbd>

https://github.com/user-attachments/assets/00a3c72f-2947-478a-a515-db8e5892c434

### Sort Picker

Open a sort picker to pick the sort option and sort by option.

### Normal Text

Sets a heading to normal text.

<kbd>Command + Option + Control + 0</kbd>

### Heading 1

Turns the thought into a large heading.

<kbd>Command + Option + Control + 1</kbd>

### Heading 2

Turns the thought into a medium-large heading.

<kbd>Command + Option + Control + 2</kbd>

### Heading 3

Turns the thought into a medium heading. Perhaps a pattern is emerging?

<kbd>Command + Option + Control + 3</kbd>

### Heading 4

Turns the thought into a medium-small heading. You get the idea.

<kbd>Command + Option + Control + 4</kbd>

### Heading 5

Turns the thought into a small heading. Impressive that you read this far.

<kbd>Command + Option + Control + 5</kbd>

### Pin

Pins open a thought so its subthoughts are always visible.

<kbd>Command + Option + p</kbd>

https://github.com/user-attachments/assets/464834b6-2d7a-453c-afcf-f821b620db55

### Pin All

Pins open all thoughts at the current level.

<kbd>Command + Shift + P</kbd>

https://github.com/user-attachments/assets/db31b678-1e84-48c8-b4bf-0ce70a9b96c7

### Pin Descendants

Pins open all descendants of the current thought. Sets `=descendants/=pin` on the cursor thought, which expands the entire subtree whenever the thought itself is expanded.

<kbd>Command + Option + Shift + P</kbd>

### Mark as done

Crosses out a thought to mark it as completed.

<kbd>Option + Shift + Enter</kbd>

https://github.com/user-attachments/assets/a1fe2f29-29b4-44c8-b687-8e40ae680aad

### Show Hidden Thoughts

Show all hidden thoughts.

<kbd>Option + Shift + H</kbd>

https://github.com/user-attachments/assets/43886846-cc85-4ac2-9f1a-02add856ef24

### Add to Favorites

Add the current thought to your Favorites list.

### Toggle Recently Edited

Open the recently edited sidebar.

<kbd>Option + r</kbd>

### Increase Font Size

Increase the font size. Bigger is better!

<kbd>Command + =</kbd> (desktop app only)

### Decrease Font Size

Decrease the font size. Get your reading glasses.

<kbd>Command + -</kbd> (desktop app only)

In a browser tab, Command/Ctrl + = and Command/Ctrl + - are left to the browser's zoom, so the two shortcuts are bound only when `isTauri()` is true. Like browser zoom, both commands also run while a modal is open (`allowExecuteFromModal`), so a size can be tried from Settings, whose Font Size input shows the size from the state as it changes.

### Undo

Undo the last action.

<kbd>Command + z</kbd>

### Redo

Redo the last undone action. Where an edit after an undo forked the redo history, Redo opens a chooser listing the branches, newest first. See [Redo branches](#redo-branches).

<kbd>Command + Shift + z</kbd>

### Repeat

Repeats the last command. Repeats the last command.

Navigation and non-undoable commands are ignored, so Repeat always repeats the last command that changed the thoughtspace.

<kbd>Command + .</kbd>

### Toggle Undo Slider

Toggle a handy slider that lets you rewind edits.

Drag the start handle back to rewind, then drag the end handle to a later point; tap a handle to jump to its point in time. The copy button copies a bug report with the steps to reproduce the actions between the two. See [Undo history and the undo slider](#undo-history-and-the-undo-slider).

### Export

Download or copy the current context as plain text or html.

### Import

Import plain text, markdown, html, or rtf files into the current thought.

It opens the browser's file picker, which accepts several files at once and offers only the files that [`importFiles`](../src/actions/importFiles.ts) can read: any text, and rtf. The desktop app's picker offers every file, since wry builds the macOS file panel itself and does not pass on the input's list of accepted types, so the command checks each chosen file's type and extension as well, skips the ones it cannot read, and names them in an alert once the others are imported. It imports the files where dropping them on the thought with the cursor would: as subthoughts of that thought, in place of it if it is empty, or into Home if there is no cursor. Like a drop, it cannot import into a divider, into a thought whose context view is shown, or into a thought listed in a context view.

Every action of the import is attributed to the command, so an import that nothing else interrupts is undone in one step, where a drop is undone thought by thought. Import is not repeatable: Repeat would only open the picker again.

The picker is a hidden file input, and the browser only opens it while it is handling a user gesture, so the command chooses the files before it does anything asynchronous. Browsers before Safari 16.4 do not say when the picker is dismissed, so the input of a dismissed picker is removed when the next one opens.

Import is on the default toolbar beside Export, since it has neither a keyboard shortcut nor a gesture, which a command needs to be listed in Customize Toolbar.

### Customize Toolbar

Add or remove buttons from the toolbar.

### Settings

Customize your experience of em.

### Device Management

Add or remove devices that can access and edit this thoughtspace.

### Cancel

Cancel the current gesture.

Search and sort order live in [`commandUniverseSearchSortStore`](../src/stores/commandUniverseSearchSortStore.ts), a ministore separate from Redux-owned navigation. The search input and sort button are controlled by that store, so typing updates only its subscribers without dispatching Redux actions. Visiting details and returning retains both controls. Opening the Command Universe clears the search and keeps the sort order. The sort order starts at the platform default when the app loads: Recently used at the `lg` breakpoint and up, Type below it. The ministore reads the viewport width once, when the module loads, so crossing the breakpoint later does not change the default. Whatever the user chooses is kept until the app reloads. The commands page supports presentation as a grid or list. Browsing changes are transient and not undoable.

The selection glow lights the focused row. When the focus moves to another row, it fades out of the old row and into the new one, each fade taking the `fast` duration, rather than sliding between them. The fades are CSS transitions, like the focused row's own fade between its action pills and its shortcut, so both start on the frame that renders the focus change and move together. A Motion animation would date its start from when JavaScript requested it, putting the glow ahead of the pills after a slow frame.

During a Command Universe page zoom, the destination accepts input immediately. Focus moves at navigation start rather than completion, so completing the animation does not steal focus from a control already used. The selection glow fades back over the return zoom and returns at its normal size.

The optional deferred-rendering layer draws twelve command rows initially and, from 50 ms after the opening animation ends, adds the rest six per frame, so no single frame renders them all. The complete navigation collection exists immediately. This approach remains a performance proposal: it needs measured opening-time benefit and review of interactions with rows not yet mounted before adoption.
