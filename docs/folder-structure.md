# Folder Structure

The main directory structure is organized as follows. Tests are located in a subdirectory named `__tests__` in each directory.

## Top-level directories under `src/`

- [`/src/@types`](../src/@types) — Shared TypeScript type definitions and ambient declarations. The canonical shapes (`Thought`, `Path`, `Lexeme`, `Command`, `State`, etc.) live here.
- [`/src/actions`](../src/actions) — Redux reducers and action-creators are co-located. Prefer reducers when possible, as they are pure functions that are more easily testable and composable. Only define an action creator if it requires a side effect. Use [`util/reducerFlow`](../src/util/reducerFlow.ts) to compose reducers.
- [`/src/commands`](../src/commands) — Keyboard, gesture, and toolbar commands (formerly `shortcuts`). One file per command, plus an `index.ts` barrel. See [commands.md](commands.md) for the architecture.
- [`/src/components`](../src/components) — React components. [`components/Notifications`](../src/components/Notifications) holds the shared `NotificationSurface` and the two notifications built on it: `Tip`, anchored at the bottom of the screen, and `Alert`, anchored at the top. They share `NotificationClearButton`, the “× Clear” beneath their text. [`components/Tips`](../src/components/Tips) holds each tip’s content.
- [`/src/data-providers`](../src/data-providers) — Storage and sync backends implementing the [`DataProvider`](../src/data-providers/DataProvider.ts) interface. The live implementation is TreeCRDT in [`treecrdt/thoughtspace.ts`](../src/data-providers/treecrdt/thoughtspace.ts). See [persistence.md](persistence.md).
- [`/src/device`](../src/device) — Device/DOM-level helpers for selection, scrolling, clipboard, focus, and platform detection, and the bridges to native features, such as iOS's native undo gestures ([`device/nativeHistory.ts`](../src/device/nativeHistory.ts)), the desktop app's system menu ([`device/systemMenu.ts`](../src/device/systemMenu.ts)), and its Global Quick Add box ([`device/globalQuickAdd.ts`](../src/device/globalQuickAdd.ts), [`components/GlobalQuickAddBox.tsx`](../src/components/GlobalQuickAddBox.tsx)). The selection wrapper [`device/selection.ts`](../src/device/selection.ts) is the single point of access to `window.getSelection()` (enforced by lint). See [cursor-and-caret.md](cursor-and-caret.md).
- [`/src/e2e`](../src/e2e) — End-to-end test setup, including the Puppeteer, iOS, and Android environments. See [testing.md](testing.md).
- [`/src/hooks`](../src/hooks) — React hooks.
- [`/src/panda-plugins`](../src/panda-plugins) — Panda CSS plugins, registered in [`panda.config.ts`](../panda.config.ts). [`backgroundImageManifestPlugin`](../src/panda-plugins/backgroundImageManifestPlugin.ts) writes the list of background images in the generated CSS, which [`initialize`](../src/initialize.ts) preloads once the app has initialized.
- [`/src/recipes`](../src/recipes) — Panda CSS recipes that define styled component variants. New components should use these or inline styles.
- [`/src/redux-enhancers`](../src/redux-enhancers) — Redux enhancers (e.g. the [`pushQueue`](../src/redux-enhancers/pushQueue.ts) that flushes state mutations to thoughtspace persistence).
- [`/src/redux-middleware`](../src/redux-middleware) — Redux middleware (e.g. the [`pullQueue`](../src/redux-middleware/pullQueue.ts) that loads thoughts on demand, or [`clearSelection`](../src/redux-middleware/clearSelection.ts) that clears the browser caret on cursor changes).
- [`/src/selectors`](../src/selectors) — Pure functions that compute (and often memoize) slices from the Redux state. See [data-model.md](data-model.md) for the canonical traversal selectors.
- [`/src/stores`](../src/stores) — The app store, typed local preferences in [`storageModel.ts`](../src/stores/storageModel.ts), and lightweight non-Redux ministores for state that changes in real time or is kept out of Redux on purpose (UI state otherwise belongs in Redux). Examples: [`editingValueStore`](../src/stores/editingValueStore.ts) (the in-progress thought text), [`viewportStore`](../src/stores/viewportStore.ts), [`scrollTopStore`](../src/stores/scrollTopStore.ts), [`gestureStore`](../src/stores/gestureStore.ts), [`syncStatusStore`](../src/stores/syncStatusStore.ts), [`selectionRangeStore`](../src/stores/selectionRangeStore.ts). Also home to the mutable flags that must stay out of Redux for performance and used to live in a globals module — [`touchStore`](../src/stores/touchStore.ts) (`touching`, `suppressCursorAfterTouch`), [`editableSyncStore`](../src/stores/editableSyncStore.ts) (`suppressChange`, `suppressBlurSync`), [`heldKeysStore`](../src/stores/heldKeysStore.ts) (`suppressExpansion`, `arrowKeyBoundaryCross`), [`freeThoughtsThresholdStore`](../src/stores/freeThoughtsThresholdStore.ts), and [`abandonImportStore`](../src/stores/abandonImportStore.ts). A `getState()` read subscribes to nothing, so writing one never re-renders, and `resetStores` clears them between tests.
- [`/src/test-helpers`](../src/test-helpers) — Helpers used in unit, store, and JSDOM tests. See [testing.md](testing.md).
- [`/src/util`](../src/util) — Pure utility functions. No React, no Redux access.

## Load-bearing top-level files

- [`/src/index.tsx`](../src/index.tsx) — App entry point: mounts `<App />` into the DOM.
- [`/src/globalQuickAddBox.tsx`](../src/globalQuickAddBox.tsx) — Entry point of the desktop app's Global Quick Add box (`quick-add.html`): mounts only `<GlobalQuickAddBox />`, in a window of its own.
- [`/src/initialize.ts`](../src/initialize.ts) — Bootstraps the thoughtspace, the offline-status store, the cursor from URL, and global event handlers. Called by `index.tsx`.
- [`/src/commands.ts`](../src/commands.ts) — Builds the registered command list, the global commands that tests can stub, three lookup indices (by id, keyboard, gesture), and the global `keyDown` / `keyUp` / gesture handlers. See [commands.md](commands.md).
- [`/src/constants.ts`](../src/constants.ts) — App-wide constants (root tokens, timeouts, settings enum, `LongPressState`, `COMMAND_DIFFICULTIES`, etc.). For constants used in only one module, define them locally; promote here when shared.
- [`/src/browser.ts`](../src/browser.ts) — Platform detection (`isTouch`, `isSafari`, `isMac`, `isMobile`).
- [`/src/colors.config.ts`](../src/colors.config.ts), [`/src/durations.config.ts`](../src/durations.config.ts) — Design-token configuration consumed by Panda CSS.
- [`/src/service-worker.ts`](../src/service-worker.ts), [`/src/serviceWorkerRegistration.ts`](../src/serviceWorkerRegistration.ts) — PWA service worker setup.

## Where to find...

| Concept | Location |
|---|---|
| Redux state shape | [`@types/State.ts`](../src/@types/State.ts) |
| Thought / Path / Lexeme types | [`@types/`](../src/@types) |
| State mutation (reducer or thunk) | [`actions/`](../src/actions) |
| Pure read from state | [`selectors/`](../src/selectors) |
| Non-Redux UI state | [`stores/`](../src/stores) |
| Browser DOM / selection / scroll APIs | [`device/`](../src/device) |
| User-triggered command | [`commands/`](../src/commands) |
| TreeCRDT persistence engine | [`data-providers/treecrdt/thoughtspace.ts`](../src/data-providers/treecrdt/thoughtspace.ts) |
| Layout positioning math | [`hooks/usePositionedThoughts.ts`](../src/hooks/usePositionedThoughts.ts) |
| Visible-thoughts traversal | [`selectors/linearizeTree.ts`](../src/selectors/linearizeTree.ts) |
| Pure helper (no React, no Redux) | [`util/`](../src/util) |
| Project-specific lint rule (`em/…`) | [`packages/eslint-plugin-em/index.js`](../packages/eslint-plugin-em/index.js), registered in [`eslint.config.js`](../eslint.config.js), with RuleTester cases in `packages/eslint-plugin-em/__tests__/` |

## Conventions

- **Pure where possible.** `selectors/` and `util/` should be pure functions; `actions/` is where side effects live. The exception in `selectors/` is a function that has to consult the browser selection to answer a question about state — [`isMultiEditing`](../src/selectors/isMultiEditing.ts) and [`selectionOffsets`](../src/selectors/selectionOffsets.ts), both reading through the `device/selection.ts` wrapper. Neither may be called from a reducer, which must not read the DOM at all; see the reducer purity rule in [`code-standards.instructions.md`](../.github/instructions/code-standards.instructions.md).
- **One concern per directory.** A file that both reads state and dispatches probably belongs in `actions/`, not `selectors/`. A util that imports React belongs in `hooks/` or `components/`, not `util/`.
- **Tests next to source.** Tests live in `__tests__/` subdirectories, not in a separate `tests/` tree.
- **Browser API access is gated.** `window.getSelection`, `localStorage`, viewport reads — all go through `device/` or `stores/` wrappers, not direct calls in feature code.
