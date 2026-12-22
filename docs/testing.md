# Testing

## How to use this guide

- If you are a **human**, read [Principles](#principles) and [Test Levels](#test-levels) once. Everything after is reference material for when you need it.
- If you are an **AI agent performing a code review**, skip to [Reviewing Tests](#reviewing-tests) and check the diff against each item. The [Principles](#principles) explain the reasoning behind each item if a finding needs justification.
- If you are an **AI agent writing a test**, start with [Principles](#principles), then use [Test Levels](#test-levels) to choose where the test belongs and imitate the golden example for that level.

## Quick Start

The project requires Node.js 22.13 or newer. Install dependencies with `yarn` before running tests. A fresh checkout — including every agent worktree under `.claude/worktrees/` — needs its own `yarn install` (a new Claude Code cloud session runs it automatically; see [Claude Code in the cloud](agents/external-agents.md#claude-code-in-the-cloud)): the local Capacitor plugins in `packages/` are linked as workspace dependencies and are only compiled by the `postinstall` → `build:packages` step, so without it any test that reaches production code importing one fails to collect with `Failed to resolve import "webview-background" from "src/device/nativeHistory.ts"`. The generated Panda CSS output is the same story one step earlier, failing to collect with `Failed to resolve import '../../../styled-system/css'`.

```sh
yarn build:styles    # styled-system/
yarn build:packages  # packages/webview — or just `yarn`, whose postinstall runs it
```

Import-resolution failures across many test files at once mean that generated output is missing or stale, not that the code is broken. Both builds skip themselves when a stamp in their output directory records a fingerprint matching the current inputs: the generator's config or sources, and the versions of the generator and its dependencies installed in `node_modules`. Switching to a commit with different dependencies therefore regenerates on the next `postinstall` even when the config is unchanged. Pass `--force` (`yarn build:styles --force`, `yarn build:packages --force`) to rebuild regardless.

```sh
yarn test            # unit and jsdom tests
yarn test:puppeteer  # puppeteer (Docker required; starts its own local Vite server)
```

The WebdriverIO suites (iOS and Android) require the app to already be running:

```sh
# terminal 1
yarn start

# terminal 2
yarn test:ios:browserstack      # BrowserStack credentials required
yarn test:ios:local             # local Appium and iOS Simulator required
yarn test:android:browserstack  # BrowserStack credentials required
yarn test:android:local         # local Appium and a USB-connected Android device required
```

> [!IMPORTANT]
> See [WebdriverIO tests](#5-webdriverio-tests) for the full BrowserStack and local Appium prerequisites.

### Run a specific test

A full unit run is 263 files and takes several minutes, so run it once to survey, fix the environment from that single output, then iterate file-scoped and save the next full run for the end.

Prefer a focused test while developing:

```sh
# unit, store, or JSDOM test file
yarn test src/util/__tests__/ellipsize.ts
yarn test src/util/__tests__/ellipsize.ts -t "ellipsize"

# Puppeteer test file (the runner accepts a filename fragment)
yarn test:puppeteer caret
yarn test:puppeteer caret -t "should move the caret to the correct position"

# iOS test file
yarn test:ios:local --spec src/e2e/iOS/__tests__/caret.ts

# Android test file
yarn test:android:browserstack --spec src/e2e/android/__tests__/smoke.ts
```

To accept an intentional visual change, update only the affected Puppeteer snapshots:

```sh
yarn test:puppeteer -u render-thoughts
```

## Stack

- Vitest
- JSDOM
- React Testing Library
- Puppeteer
- Browserless
- Docker
- WebdriverIO
- GitHub Actions

## Principles

### 1. Act as the user

Every test level has a "user" — the consumer of the interface at that level. A test may only do what that level's user can do.

| Level                | The "user" is…            | …who can only                                                       |
|----------------------|---------------------------|---------------------------------------------------------------------|
| Unit                 | calling code              | call the function with arguments and read the return value          |
| Store                | the command layer         | dispatch commands/actions and read state through selectors          |
| JSDOM (RTL)          | a person (emulated DOM)   | render the app, fire events, query the visible DOM                  |
| Puppeteer / iOS      | a person                  | click, tap, type, swipe, scroll — and read what is on the screen    |

The rule holds at every level; only the identity of the user changes. At the integration level (Puppeteer/iOS) the user is a person, so the test may only click, tap, type, swipe, and read the screen. From a real code review:

> Direct access of `em.store` is not allowed in integration tests. Basically you should treat the puppeteer and iOS tests as a blackbox where the test runner can only do things that the user can do. There are a few exceptions, but that's the general policy.
>
> So instead of explicitly dispatching a `setCursor` action (which a user cannot do unless they are a developer and open up the JS console), set the cursor to null the way a normal user would: tapping the home icon in the bottom left corner, or hitting escape on the keyboard.

Note that the rule is level-dependent. Dispatching `setCursorFirstMatch` is perfectly idiomatic in a store test — dispatching actions is exactly what the store's "user" (the command layer) does. The same dispatch in a puppeteer test is a violation, because a person cannot dispatch actions.

The same applies to *reading* state, not just changing it. Asserting on Redux state couples an integration test to implementation details that can change without any change in user-facing behavior — the test then fails on harmless refactors and can keep passing while the actual user experience is broken. Assert only on what the user can observe: the rendered DOM or the exported outline.

> The use of `em.testHelpers.getState` is tightly coupling the test to various parts of the Redux state (implementation details), which we really want to avoid. It's important that integration tests behave like a normal user and do not have access to what is "under the hood."
>
> The few times we add a backdoor in existing tests are as last resorts, when there is no other way to test something. Now that we have dedicated test engineers, we need to maintain high standards and work hard to promote separation of concerns and maintainability.
>
> — [#3172 review comment](https://github.com/cybersemics/em/pull/3172#discussion_r2274819907)

### 2. Arrange with shortcuts. Act as the user. Assert on what the user sees.

Every test has three phases: **arrange** sets up the state the test needs, **act** performs the behavior the test exists to cover, and **assert** checks the result. Each phase has different rules:

- **Arrange** may use [sanctioned backdoors](#sanctioned-backdoors). Nearly every puppeteer test seeds its fixture with `paste` (a backdoor to `importToContext`) rather than typing it in keystroke by keystroke. This is deliberate: if setup went through the UI, every test would transitively depend on every feature used in its setup, and a single input bug would fail the whole suite.
- **Act** — the behavior under test — must go through a real user entry point: the actual keyboard shortcut, gesture, toolbar button, or Command Universe entry. The trigger is part of the system under test. If the shortcut breaks, the feature is broken for users even when the underlying action is fine — that is precisely the coverage an integration test adds over a store test.
- **Assert** on user-visible output: the exported outline via `exportThoughts`/`exportContext`, or DOM state queried by `aria-label`/`data-testid`. Never on Redux state.

The same division applies to JSDOM tests: dispatches and imports are allowed for arrange, but the act should normally use `@testing-library/user-event` (or `fireEvent` when the lower-level event is specifically under test). Query the result through the rendered DOM, preferring accessible roles and names over `data-testid`.

Arrange shortcuts may compress setup, but the resulting state must still be reachable through normal application behavior. Do not manufacture contradictory state or omit a precondition that is essential to the behavior—for example, invoking a cursor-only action without arranging a cursor. The exception is a test that explicitly covers recovery from corrupt or legacy data. If the application cannot create the state the test claims to reproduce, the test is not evidence that the user scenario works.

A useful invariant falls out of this: **the trigger under test appears exactly once — in the act.** When a command is needed incidentally in some other test's setup, execute it by id with the [`command`](../src/e2e/puppeteer/helpers/command.ts) helper. For example, [multiselect.ts](../src/e2e/puppeteer/__tests__/multiselect.ts) tests *copy*, so it arranges the selection with `command('selectAll')` and acts with a real `press('c', { meta: true })`. If the Select All gesture changes, exactly one test should fail — the Select All test — not every test that used selection as a stepping stone.

To decide where a command gets tested:

1. Testing the command's **logic**? Store test. `executeCommand` is the legitimate interface at that level.
2. Testing the command **as a feature**? Puppeteer/iOS test, triggered through one of its real entry points. Which entry point you choose is part of what you are covering.
3. Command needed **incidentally** in another test's arrange? `command(id)` helper — the trigger doesn't matter there, and coupling to it would create false failures.
4. Command has **no user entry point at all**? That is a product bug, not a testing problem. File it; don't test around it.

### 3. Never wait for wall-clock time. Wait for the response.

An arbitrary `sleep` used for synchronization is what you write when you don't know what condition you are waiting for. Name the condition instead: after every simulated action, ask *what would the user see change?* and wait for exactly that.

The UI's visible readiness is a user-facing contract. Integration tests should begin interacting when the app presents usable controls, even if local persistence or other background initialization is still running. A shared wait for that work to finish makes tests more lenient: it removes the startup window where races can occur and can conceal a regression that leaves the interface unusable until the local database is ready. Wait for the specific visible condition an action needs; synchronize on persistence itself only when persistence is the prerequisite or behavior under test. This protects offline-first operation from dependencies on asynchronous local data as well as on the network. ([#5305 review](https://github.com/cybersemics/em/pull/5305#pullrequestreview-5182621070))

The ban on arbitrary sleeps is about waiting for real time to pass, not about safety limits or time-dependent behavior:

- Runner timeouts such as Vitest's `testTimeout` and WDIO's `waitforTimeout` are legitimate safety limits.
- When elapsed time is the behavior under test (debounce, throttle, delayed UI, etc.), use fake timers and advance them explicitly instead of sleeping in real time.
- In store and JSDOM tests, where `initStore` and `createTestApp` already enable fake timers, `vi.waitFor` is a sleep loop in disguise. Flush the timers instead — see [Fake timers: flush, don't poll](#fake-timers-flush-dont-poll). `vi.waitFor` and `vi.waitUntil` are banned by an eslint rule at every level, and the rule's message names the replacement for each.
- Durations that are part of simulated input, such as how long a long press is held or how quickly a swipe moves, are action parameters rather than synchronization waits.

```ts
// ❌ Don't: hand-rolled polling against a state backdoor
const childCount = await page.evaluate(async () => {
  const em = window.em as WindowEm
  for (let i = 0; i < 20; i++) {
    if (em.getAllChildrenByContext(['A']).length > 0) break
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  return em.getAllChildrenByContext(['A']).length
})
```

```ts
// ❌ Don't: poll an export until the thought tree looks the way you expect
await page.waitForFunction(
  (before: number) => {
    const em = window.em as WindowEm
    const exported = em.exportContext([HOME_TOKEN], 'text/plain')
    return exported.split('\n').filter(line => /^\s*- /.test(line)).length > before
  },
  {},
  before,
)
```

```ts
// ✅ Do: wait for the user-visible result, then assert
await waitForEditable('hello world')

const exported = await exportThoughts()
expect(exported).toBe(`
- a
  - hello world
`)
```

A wait names a condition the user could see — [`waitForCursor`](../src/e2e/puppeteer/helpers/waitForCursor.ts), [`waitForEditable`](../src/e2e/puppeteer/helpers/waitForEditable.ts), [`waitForSelector`](../src/e2e/puppeteer/helpers/waitForSelector.ts), [`waitForAlert`](../src/e2e/puppeteer/helpers/waitForAlert.ts), or a new named waiter modelled on those. A serialization of the whole thought tree is not one. [`exportThoughts`](../src/e2e/puppeteer/helpers/exportThoughts.ts), and the `exportContext` backdoor it wraps, belong in the assert phase — called once, against an exact expected outline — never inside `page.waitForFunction`, `waitUntil`, or `vi.waitFor`. Polling an export re-serializes every thought on every tick, and, more importantly, it puts a proxy where the real condition belongs: the test stops saying what it is waiting for, so a wrong wait fails as an opaque timeout instead of a behavioral assertion. The poll above could never terminate — [`HOME_TOKEN`](../src/constants.ts) is `00000000000000000000000000000001`, not `'__ROOT__'`, so the export was always the single line `- __ROOT__` and its count could never exceed the baseline. It timed out on every run, saying nothing about the drag and drop it was written to guard; waiting for `waitForCursor('')` — the empty thought New Thought creates — and exporting once made the behavior visible. ([#4045](https://github.com/cybersemics/em/pull/4045))

Wait **in the page**, never from node. `page.waitForFunction` compiles the predicate into the page and runs it there on every animation frame, so a wait of any length costs the same handful of protocol messages. Vitest's `expect.poll` runs its callback in node instead, making every attempt a devtools round trip on an interval — it is banned by an eslint rule for that reason, and the rule's message names the replacement. `vi.waitFor` polls from node the same way and is banned alongside it. The same goes for any hand-rolled loop that re-reads the page from node.

That leaves the one thing `expect.poll` was good at: a wait that times out reports only `waiting failed: Nms exceeded`, while an assertion reports the value it actually saw. Keep both by catching the wait and reading the value once, which costs nothing while the wait is succeeding:

```ts
// ✅ Do: poll in the page, and pay for the value only when it fails
const waitForHighlightedBullets = async (n: number) => {
  try {
    await page.waitForFunction(
      (n: number) => document.querySelectorAll('[aria-label="bullet"][data-highlighted="true"]').length === n,
      { timeout: 6000 },
      n,
    )
  } catch {
    const highlighted = await page.$$eval('[aria-label="bullet"][data-highlighted="true"]', bullets => bullets.length)
    throw new Error(`Expected ${n} highlighted bullets, but ${highlighted} were highlighted.`)
  }
}
```

The `catch` must always throw. Swallowing the timeout to let the test carry on is the [false-positive](#7-make-false-positives-difficult) it looks like.

This is worth doing wherever the wait *is* the assertion — nothing follows it, and the test passes precisely because the condition became true. It is not worth doing for a wait that only arranges the state a later assertion is about; there, a bare `waitForEditable` is the whole point, and its callers never read the message.

If no waiter exists for your condition, the escape hatch is a **new waiter helper** (model it on [`waitForEditable`](../src/e2e/puppeteer/helpers/waitForEditable.ts) or [`waitForCursor`](../src/e2e/puppeteer/helpers/waitForCursor.ts)) — never a sleep. ([#3163 review comment](https://github.com/cybersemics/em/pull/3163#discussion_r2261698577))

The sanctioned `paste` and `setTheme` Puppeteer helpers still contain fixed sleeps. The iOS `showEditMenu` helper also has a documented WebKit settlement delay. These are known driver/synchronization debt, not general examples to copy. If one is changed, prefer replacing the delay with a named readiness condition when the platform exposes one.

Treat a flaky test as deterministic behavior whose controlling condition is not known yet. Reproduce it, inspect the visible output and available diagnostics, and identify that condition before adding a delay, retry, or workaround. Do not make the whole suite slower to mask one uncertain test. Most application animation durations are already reduced to zero when `navigator.webdriver` is present; tests should wait for the resulting UI state, not replay production timing. Restoring production timing to reach an otherwise-unreachable state (such as the loading phase) is a backdoor decision, not a synchronization tactic — see [Sanctioned Backdoors](#sanctioned-backdoors).

Two controlling conditions are worth naming because they recur. The first is distraction-free typing. On desktop, typing into a thought triggers distraction-free typing, which **unmounts** the toolbar, nav bar, and hamburger menu. It does not fire on the keystroke: it fires when the throttled edit commits `EDIT_THROTTLE` (500 ms) later, so a test that types and then clicks one of those elements has a ~500 ms budget that CI load can exhaust. The failure surfaces as Puppeteer's `Node is detached from document` when the unmount lands between resolving the element and clicking it, or as a selector timeout once the element is gone — nothing brings the HUD back but a pointer event ([`openSidebar`](../src/e2e/puppeteer/helpers/openSidebar.ts) moves the mouse for exactly this reason). When the act is a toolbar click, prefer an arrange that does not type: `paste` + `clickThought`.

The second is cursor movement. `cursorUp`, `cursorDown`, `cursorNext`, `cursorPrev`, and `cursorBack` are throttled to one execution per animation frame by [`throttleByAnimationFrame`](../src/util/throttleByAnimationFrame.ts), so consecutive `press('ArrowDown')` calls that land in the same frame collapse into a single move. Puppeteer dispatches keys far faster than a person can press them, and the surplus presses are dropped silently — the cursor stops short, and the failure surfaces later as a missing or wrong reading on whatever thought the test believed it was on. Wait for each move to land with [`waitForCursor`](../src/e2e/puppeteer/helpers/waitForCursor.ts) before pressing again, or skip the traversal altogether and `clickThought` the target. Seeing the cursor on the thought is not enough by itself: the cursor moves during the keydown that dispatched the move, before the throttle resets on the next animation frame, so a press sent as soon as the cursor appears is still dropped. Between consecutive cursor moves, follow `waitForCursor` with a wait for one animation frame (`page.evaluate(() => new Promise(requestAnimationFrame))`), as [cursor.ts](../src/e2e/puppeteer/__tests__/cursor.ts) does. `waitForCursor` itself does not wait for the frame, because most of its callers do not press a cursor key next and should not pay for the extra round trip. ([#4618](https://github.com/cybersemics/em/issues/4618))

### 4. Compose helpers

Helpers are the vocabulary; tests are sentences. A puppeteer test should read as a sequence like `paste → clickThought → press → waitForEditable → exportThoughts → expect`. There are helpers for nearly everything (see [Test Helpers](#test-helpers)); use them before writing raw Puppeteer calls or Redux plumbing.

Writing a **new helper** is allowed but is a design event, not a workaround: name it after the user's intent (`clickThought`, not `clickDivTreeNode`), put it in the helpers directory, and expect it to be reviewed as shared vocabulary. Inline `page.evaluate` in a test file is acceptable only for reading user-visible DOM (e.g. counting elements by `aria-label`); anything touching `window.em` belongs in a sanctioned helper or nowhere.

A helper should have a narrow, explicit contract:

- Do one user action or query one condition. A helper may compose the low-level driver calls that make up a single action (`longPressThought` holds and releases a touch), but it must not bundle several distinct user steps into one call — those stay inline in the test ([Principle 5](#5-keep-tests-concrete-and-boring)).
- Keep expectations in the test so the behavior being proved is visible. A helper may wait for the action it performs to settle, but it must not hide unrelated assertions or synchronization.
- Accept semantic inputs and named options rather than exposing browser plumbing or positional booleans.
- If a required target or precondition is missing, throw a descriptive error. Do not silently return, use an optional-chain fallback, or allow the test to pass without performing its act.

### 5. Keep tests concrete and boring

A test is orchestration code. Anyone — human or agent — should be able to read it top to bottom and know exactly what user session it reproduces and what outcome it expects. No cleverness, no abstraction for its own sake, no conditional logic.

In tests, a little duplication is usually clearer than an abstraction:

- Inline short, meaningful fixtures and expected values. Do not derive the expected value with the same logic used by the implementation.
- Inline the user's steps. When several tests open the same way — `importText` → `setCursor` → `toggleNote` — repeat it. Those are the concrete steps the user takes, so the repetition is inherent in the test case, not an implementation detail to hide away. ([#4657 review comment](https://github.com/cybersemics/em/pull/4657#discussion_r3670180268))
- Reuse canonical domain constants and genuinely complex setup, but do not introduce a helper merely to avoid repeating a few literals.
- Cover one independently diagnosable behavior or condition per test. A tightly coupled positive/negative pair may share an expensive E2E session when the test name and assertions still make failures unambiguous.
- Avoid a combinatorial cross-product of orthogonal presentation variants. Each higher-level variant should protect a distinct risk.

That applies with full force to a local wrapper around a sequence of steps, however tidy it looks: a `setupNote(text)` that hides `importText` + `setCursor` + `toggleNote` saves a few lines but forces every reader to jump elsewhere to learn which user session the test reproduces, and it quietly changes every other test the moment one of them needs a variation. The shared vocabulary in the [helper directories](#test-helpers) is not an exception to this — each of those helpers performs one user action named after the user's intent. They are the words; the test writes the sentence.

That includes the test name: it states the expected behavior, not the function under test.

- NO: ~~`indent works`~~
- YES: `indent an empty thought when space is pressed at the start`

### 6. Do not hide tests

- Never commit `.only`.
- A new `.skip` must explain why it cannot run and link to the issue or follow-up that will enable it. A skipped test documents intended behavior; it does not count as coverage.
- The staged [TDD regression workflow](#tdd-regression-validation) is the one transient exception: its newly added `it.skip` plus bare issue URL is a recognized red-test marker. The focused runner and TDD workflow explicitly unskip it, and the fix must remove `.skip` before merge.
- Retries are reserved for documented external nondeterminism. They are not a substitute for waiting on the correct condition or fixing a deterministic failure.

### 7. Make false positives difficult

An assertion must distinguish the intended behavior from plausible wrong behavior. Assert the exact result, not a convenient proxy:

- Prefer direct, typed matchers such as `expect(actual).toBe(expected)` over truthiness checks.
- Assert the complete relevant output when a partial count, substring, or absence from one context could still pass after the wrong mutation.
- When the bug could produce a specific wrong destination or duplicate, assert both the desired effect and the absence of that wrong result.
- Do not trim, normalize, sort, or otherwise transform actual output merely to make the assertion pass unless that transformation is itself part of the public contract.

Preconditions matter too. If the act did not occur because its target was missing, the test must fail at that point rather than drift into an assertion that can pass coincidentally.

Negative assertions have a timing requirement. "The menu does not appear" must be evaluated at the moment the wrong behavior would manifest — while the gesture is held, before the popup would have been dismissed — or be superseded by a positive assertion that could not hold if the wrong behavior had occurred. A negative check made after the window has closed is vacuous. The same discipline applies wherever the product commits behavior at a lifecycle boundary (release, blur, submit, timer flush): the final assertion must run after that commit point, and cleanup must not perform the completing step after the last assertion.

This principle also governs the machinery that judges tests. A CI step that validates a test run is itself an assertion, and must distinguish the intended signal (the test executed and failed on its assertion) from plausible wrong signals (the test never ran: a compile error, missing credentials, an environment failure). An exit code alone cannot make that distinction.

### 8. Select by meaning, not structure

Choose the most semantic locator available:

1. Accessible role and name, visible label, or domain value (for example, `clickThought('hello')`).
2. A stable `aria-label`.
3. A purpose-built `data-testid` when no user-facing semantic target exists.
4. A named query helper when the semantic lookup is necessarily more involved.

Do not select by styling or animation classes, generic ids, DOM ancestry, `parentElement` chains, array index, render order, or an unrelated neighboring control. Those selectors describe the current implementation rather than the thing the user is interacting with. If several elements intentionally match, query the semantic collection and assert its cardinality explicitly.

### 9. Preserve production behavior

Tests should exercise the same product semantics that users run. Do not add CI- or test-only branches to application code merely to make a test pass. Such branches ship test knowledge in the production build and can make the suite exercise behavior that users never receive.

When a dependency must be controlled:

1. Mock only an external boundary, and install the substitute from test code when possible.
2. Prefer an existing dependency-injection seam or a named, arrange-only helper. Never replace the function, component, command, or effect the test claims to cover.
3. If the browser or device driver cannot create a required condition, use a narrowly scoped helper from the [sanctioned backdoor](#sanctioned-backdoors) policy. Do not compensate with ad hoc application branches or inline DOM mutation.

Environment-specific application code can be legitimate when it changes only test mechanics, such as reducing irrelevant animation durations, preventing browser interference, or exposing diagnostics. It must be explicit, narrowly scoped, production-default-safe, and unable to change the semantic outcome under assertion. If timing, animation, or the adapted behavior is the subject of the test, exercise the real production behavior instead.

## Test Levels

The project has multiple levels of automated testing, from single function unit tests up to realistic end-to-end (E2E) tests that run tests against an actual device or browser.

**Use the lowest level that is sufficient for your test case.** If your test case does not require a DOM, use a unit test. If it requires a DOM but is not browser or device-specific, use a React Testing Library (RTL) test. Higher-level tests may provide a more realistic testing environment, but they are slower and, in the case of WebdriverIO on BrowserStack, cost per minute of usage.

**Do not suggest manual testing as an alternative to an automated test.** Tests run against every pull request, so when the question is how to automate something — which level, which device cloud, which capability — answer with automated options only, even when none of them is good yet.

**Cover each behavior at exactly one level.** Once a unit, store, or JSDOM test proves a behavior, do not add a Puppeteer or iOS test that proves the same thing again. A higher-level test is justified only by a distinct risk that the lower-level test cannot cover, such as real browser or device behavior, input mapping, or a visual regression. Redundant integration tests add no coverage and lengthen every future test run.

Mock an external boundary only when that boundary is not the subject of the test. Do not mock the function or effect being proved, reimplement a rendered component inside its test, or assert only that a mock behaved as configured. When JSDOM cannot exercise the relevant browser behavior—layout, scrolling, selection, native input, and similar APIs—move the test to Puppeteer instead of replacing the behavior with a mock.

### 1. Unit Tests

⚡️⚡️⚡️ 1–20ms each

Basic unit tests are great for testing pure functions directly. The "user" is calling code: arguments in, return value out.

Related tests: [actions](../src/actions/__tests__), [selectors](../src/selectors/__tests__), [util](../src/util/__tests__)

Golden example: [`ellipsize.ts`](../src/util/__tests__/ellipsize.ts)

### 2. Store Tests

⚡️⚡️⚡️ 1–20ms each

Command tests require dispatching Redux actions but do not need a DOM. Import the shared app store, reset it with `beforeEach(initStore)`, and invoke the production `executeCommand` or `executeCommandWithMulticursor` API. Read the result through selectors rather than inspecting arbitrary state fields. This allows commands to be tested independently of the user device.

The idiom: seed with a plaintext outline (`importText`), execute the command, assert on the exported outline. From [`indent.ts`](../src/commands/__tests__/indent.ts):

```ts
beforeEach(initStore)

it('indent on empty thought', () => {
  store.dispatch(
    importText({
      text: `
        - a
      `,
    }),
  )
  store.dispatch([setCursor(['a']), newThought({ value: '' })])

  executeCommandWithMulticursor(indentCommand, { store, type: 'keyboard' })

  const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')

  expect(exported).toEqual(`- ${HOME_TOKEN}
  - a
    - `)
})
```

Related tests: [commands](../src/commands/__tests__)

### 3. JSDOM Tests

⚡️⚡️ 1–1000ms each

Anything that tests a rendered component requires a DOM. If there are no browser or device quirks, you can get away with testing against an emulated DOM (`jsdom`) which is cheaper and faster than a real browser.

- [React Testing Library](https://testing-library.com/docs/react-testing-library/intro/) (RTL)

Mount the app with `createTestApp`, seed state via dispatch (allowed at this level for arrange), and assert on the DOM by `aria-label`/`data-testid`. Wrap every dispatch and command execution in `act(() => …)`: the mounted components subscribe to the store, so an unwrapped dispatch re-renders them outside React's act scope, which fails the test.

Related tests: [components](../src/components/__tests__)

Golden example: [`Bullet.ts`](../src/components/__tests__/Bullet.ts)

### 4. Puppeteer Tests

⚡️ 1–2s each

```sh
yarn test:puppeteer
```

Puppeteer is a Node.js library that provides a high-level API for controlling a Chromium-based browser (Chrome or Chromium) via the DevTools Protocol. It is maintained by the Chrome DevTools team and is primarily used for browser automation. We run ours in a Docker container to ensure consistent results on different dev machines and the CI.

Puppeteer allows you to launch a real browser instance (headless or visible), navigate to pages, interact with the DOM, execute JavaScript in the page context, capture screenshots or PDFs, and observe network or performance behavior programmatically.

The "user" at this level is a person. Tests are blackbox: compose the user-action helpers, and touch app internals only through the [sanctioned backdoors](#sanctioned-backdoors). The following is the preferred shape for an undo test (adapted from [`undo.ts`](../src/e2e/puppeteer/__tests__/undo.ts)):

```ts
it('restore the previous thought text on undo', async () => {
  await paste(`
    - hello
  `)

  // Create undo history through the UI. A fixture backdoor cannot create a real edit history.
  await clickThought('hello')
  await press('ArrowRight', { ctrl: true })
  await keyboard.type(' world')
  await waitForEditable('hello world')

  // Act.
  await press('z', { meta: true })
  await waitForEditable('hello')

  const thoughtValue = await getEditingText()
  expect(thoughtValue).toBe('hello')
})
```

Related tests: [/src/e2e/puppeteer](../src/e2e/puppeteer)

The Puppeteer tests are run via Vitest using the `puppeteer-e2e` project defined in [vitest.config.ts](../vitest.config.ts), which uses a custom [puppeteer-environment.ts](../src/e2e/puppeteer-environment.ts). Locally, the runner script at [src/e2e/puppeteer/test-puppeteer.sh](../src/e2e/puppeteer/test-puppeteer.sh) starts the pinned Browserless v2 container and a dedicated Vite dev server on port 2552. In CI, the workflow supplies the same Browserless service and the built app server.

CI tests the production build (`yarn build`, then `yarn servebuild`), not the dev server, so a test must not depend on how the dev server serves source files. Do not intercept or rewrite an application module by its source path, such as `/src/commands/index.ts`, with request interception or the CDP `Fetch` domain: the dev server requests each source module by that path, but the build bundles them into hashed chunks that are never requested by it. A helper built that way passes locally and fails in CI with nothing to intercept. Put a stub into the page through `window.em` instead, with a [test flag](../src/e2e/testFlags.ts) preloaded before the app starts or a `testHelpers` function called after it has. To reproduce a CI-only failure locally, run `yarn build`, then `yarn servebuild`, then `CI=true GITHUB_ACTIONS=true yarn test:puppeteer <file>`.

The test client is the sole viewport owner: Browserless's server launch options set `defaultViewport: null`, while the client's desktop default and explicit mobile device emulation remain enabled. Browserless initializes its own Puppeteer Page; allowing it to save a competing viewport lets Chromium's RenderDocument reapply conflicting metrics during navigation, potentially leaving the DOM layout and compositor surface at different sizes. Keep this option on the server launch object, not the client's `puppeteer.connect` options.

Both paths install Microsoft Core Fonts, which packages non-free fonts used in snapshots.

Shared setup dismisses the visible welcome modal and starts interacting without waiting for the local database. [`resetApp`](../src/e2e/puppeteer/helpers/resetApp.ts) likewise waits for the visible empty thoughtspace, not database readiness. This preserves the [visible readiness contract](#3-never-wait-for-wall-clock-time-wait-for-the-response) during startup; late cursor restoration must preserve a cursor already established by interaction. Persistence-specific reloads through [`refresh`](../src/e2e/puppeteer/helpers/refresh.ts) still synchronize pending writes and initialization; tests should otherwise prefer a waiter for the expected visible content or cursor.

Browserless Chromium runs with HTTP/2 disabled because current Chromium can reset its certificate verifier while Vite's large module graph is loading, aborting the shared HTTP/2 session with `ERR_CERT_VERIFIER_CHANGED`; HTTPS, secure-context APIs, and WebSockets remain enabled.

#### Tips

High level helper functions are available for executing common user interactions: [/src/e2e/puppeteer/helpers](../src/e2e/puppeteer/helpers)

Mobile devices can be emulated in puppeteer. This is good for testing non-platform specific mobile functionality, such as gestures. If you can test it with the Chrome Device Toolbar, you can emulate it in puppeteer. Select the device at suite scope so that shared setup applies it before navigation. This is the only supported way to emulate a device, because `page.emulate` reloads the page whenever mobile or touch emulation changes, restarting app initialization and discarding whatever the test had already set up. A test that needs a different viewport or orientation without changing touch support can call `page.setViewport`, which does not reload.

```ts
deviceEmulation.useForSuite(KnownDevices['iPhone 15 Pro'])

it('creates a thought with a gesture', async () => {
  await gesture(newThoughtCommand)
  await keyboard.type('a')
})
```

While we prefer to avoid backdoor access to state in integration tests, it is recommended that you use the [exportThoughts](../src/e2e/puppeteer/helpers/exportThoughts.ts) helper for asserting the overall thought structure. Parsing the DOM, activating the Export modal, or taking a snapshot are either too slow or too tightly coupled to other functionality. `exportThoughts` is fast, direct, and makes for readable tests.

```ts
  const exported2 = await exportThoughts()
  expect(exported2).toBe(`
- a
- b
- c
`)
```

#### Visual snapshot tests

The [`screenshot`](../src/e2e/puppeteer/helpers/screenshot.ts) helper disables CSS filters by default for consistent rendering. It also disables animations and transitions and hides the blinking text caret, so a focused input renders the same whenever the screenshot is taken. Tests whose visual contract includes blur or filter-based shadows can use `screenshot({ preserveFilters: true })`; the other screenshot normalization settings still apply.

Snapshot tests are a specific type of puppeteer test used to prevent visual regressions. They automate taking a screenshot on your PR branch and then comparing it to a reference screenshot in `main`. If the screenshot differs by a certain number of pixels, then it is considered a regression and the test will fail. In the case of a failed snapshot test, a visual diff will be generated that allows you to see why it failed.

Do not use snapshot tests for testing behavior (such as the result of a user action). Instead, select DOM elements by aria label or data-testid. Use snapshot tests for covering visual regressions such as positioning, layout, svg rendering, and general appearance of components.

In the following example, the superscript position broke so the snapshot test failed. The expected snapshot is on the left; the current snapshot is on the right.

![font-size-22-superscript-1-diff](https://github.com/user-attachments/assets/9325a0fa-f616-4582-b348-716e6d7e63f7)

When running locally, the diff path is printed in the shell. On a pull request, the Puppeteer Diff Comment workflow posts the expected/current images inline and includes a targeted update command. The raw diffs are also downloadable from the `__diff_output__-<attempt>` workflow artifact, where `<attempt>` is the run attempt that failed (`__diff_output__-1` on a first run):

<img width="587" alt="Screenshot 2024-11-08 at 11 30 25 AM" src="https://github.com/user-attachments/assets/8737a224-59b5-4736-99db-d9d9dacef0e3">

If you are absolutely sure that the change is desired, and your PR was supposed to change the visual appearance of **em**, update only the affected snapshot file:

```sh
yarn test:puppeteer -u render-thoughts
```

### 5. WebdriverIO tests

⚡️ 1–2s each (but large overhead to start session)

Start the app before any WebdriverIO suite:

```sh
# terminal 1
yarn start
# terminal 2: choose one
yarn test:ios:browserstack
yarn test:ios:local
yarn test:android:browserstack
```

#### Setting up credentials for BrowserStack

The BrowserStack configuration automatically starts and stops a temporary Cloudflare tunnel so the real device can reach the local HTTPS app.

To test with BrowserStack, you need **credentials to access BrowserStack** and credentials to make the Cloudflare tunnel work.

Put these credentials in `.env.test.local`. Contact the project maintainer for these:


```dotenv
BROWSERSTACK_USERNAME=your_username
BROWSERSTACK_ACCESS_KEY=your_access_key

# make sure to enclose with 'quotes'
CLOUDFLARE_TUNNEL_POOL='[{"name":"…","hostname":"…","token":"…"}, …]'
```

`CLOUDFLARE_TUNNEL_POOL` must be single-quoted JSON on one line. dotenv reads an unquoted value that spans several lines as just its first line, `[`, and the run fails at setup with "BrowserStack test setup failed: Unexpected end of JSON input".

Local runs use the dev pool (`em-browserstack-dev-*`), not the CI pool (`em-browserstack-*`). A local run given the CI pool saw every tunnel answer 502 and waited indefinitely. To check what the file actually yields without printing any token:

```sh
node -e 'require("dotenv").config({path:".env.test.local",quiet:true});console.log(JSON.parse(process.env.CLOUDFLARE_TUNNEL_POOL).map(t=>t.name))'
```

Local Appium requires macOS with Xcode and an iOS Simulator, Appium, and the XCUITest driver:

```sh
npm install -g appium
appium driver install xcuitest
appium
```

Run Appium in addition to `yarn start`, then run `yarn test:ios:local`. The local configuration installs Vite's generated development certificate in the booted simulator, so run `yarn start` at least once before starting the suite.

WebdriverIO tests provide automated test coverage of actual iOS and Android devices in the cloud with BrowserStack. This allows us to cover some of the trickiest platform-specific behaviors, such as browser selection and autoscroll. The same blackbox rules apply as for puppeteer tests.

Shared BrowserStack devices have Auto-Correction turned off, so no WebdriverIO test sees iOS autocorrect or its suggestions. [`undo.ts`](../src/e2e/iOS/__tests__/undo.ts) stands in for a correction by typing the replacement over a selection, which WebKit records as the same single native undo step. Behavior that depends on the suggestion itself, such as the gesture dead zone near the caret ([#4222](https://github.com/cybersemics/em/issues/4222)), needs a physical device.

Touches synthesized through WebdriverIO actions have limits of their own. A drag delivers its `touchmove`s to the page but does not start a native caret drag, so the caret never follows the finger, and the gap between two taps is either under 50ms or over 500ms, with nothing in between. Caret drags and taps 50–500ms apart (see [How iOS moves the caret](cursor-and-caret.md#how-ios-moves-the-caret)) need a physical device too.

`wdio` executes test suites with native `WebDriver` support via `@wdio/mocha-framework` and `@wdio/browserstack-service`, which is responsible for session and credential management. `wdio` also provides lifecycle hooks that are helpful for initiating a session efficiently.

The configuration files live in [src/e2e/iOS/config](../src/e2e/iOS/config). [wdio.base.conf.ts](../src/e2e/iOS/config/wdio.base.conf.ts) contains common iOS Safari settings and lifecycle hooks. [wdio.browserstack.conf.ts](../src/e2e/iOS/config/wdio.browserstack.conf.ts) loads credentials and configures `@wdio/browserstack-service` for iOS Safari. The dev-server probe, the BrowserStack slot wait, and the Cloudflare tunnel claim live in [browserStackLauncherHooks.ts](../src/e2e/iOS/config/browserStackLauncherHooks.ts), an `onPrepare`/`onComplete` pair that both BrowserStack configs spread. [wdio.local.conf.ts](../src/e2e/iOS/config/wdio.local.conf.ts) configures local Appium and the iOS Simulator.

#### Device pin

`wdio.browserstack.conf.ts` pins the devices the suite runs on. Most specs run on **iPhone 15 Plus / iOS 17**, [`color.ios26.ts`](../src/e2e/iOS/__tests__/color.ios26.ts) runs on **iPhone 15 Pro Max / iOS 26**, the same 430×932 screen on a newer WebKit, and the `*.ios27.ts` specs run on **iPhone 15 / iOS 27**. [`doubleTap.ios27.ts`](../src/e2e/iOS/__tests__/doubleTap.ios27.ts) needs the first WebKit to withhold `touchend` after a double tap ([#5660](https://github.com/cybersemics/em/issues/5660)), and [`magnifier.ios27.ts`](../src/e2e/iOS/__tests__/magnifier.ios27.ts) cannot set up its press on iOS 17, where the tap that focuses a thought near the top scrolls it into the toolbar band. [`gestures.ios27.ts`](../src/e2e/iOS/__tests__/gestures.ios27.ts) reproduces a pan from a press on the bullet beside the caret, which was reproduced on iOS 26 and 27 and not tried on iOS 17. iOS 27 is not on the Pro Max because an iPhone 15 Pro Max on iOS 27 delivered only one touch of `doubleTap.ios27.ts`'s double tap. The old and new pins pull in opposite directions, so both are deliberate.

A device suite pinned to an OS that predates the bug under test reports green while users hit it. The [#4263](https://github.com/cybersemics/em/issues/4263) `Popover` relayout grows the toolbar by 11.6px on iOS 26 and does not reproduce at all on iOS 17, so its regression test passed on the base branch and TDD correctly flagged it as covering nothing — the spec was being graded on an engine where the bug does not exist. That is what the newer capabilities are for, and a spec guarding recent WebKit behavior belongs on one of them. A spec names the iOS version it needs in its filename, `<name>.ios<NN>.ts`, which runs it only on the device pinned to that version and keeps it off the default device, so adding one needs no change to the config unless the version has no device yet.

**`osVersion` matches the major only, and the pool mixes minors.** A capability asking for `'26'` is answered with whatever 26.x device is free — 26.2, 26.3 and 26.6 have all been allocated — and requesting `'26.6'` explicitly is accepted but still answered with 26.2, so a minor cannot be pinned. Engine behavior varies within a major: the #4263 relayout is present on 26.6 and absent on 26.3. Combined with `specFileRetries`, which lets one passing attempt out of six decide the run, a spec whose only assertion depends on a specific minor is a coin flip — green on base often enough that TDD cannot grade it. Do not reach for the DOM structure behind the symptom to make it deterministic: that is an implementation detail, and an integration test asserts observable behavior. `color.ios26.ts` asserts only the toolbar height, so it catches a #4263 regression only when the pool allocates a device that relayouts.

The rest of the suite stays on iOS 17 because its coordinates are calibrated there: taps and gestures are performed in screen coordinates derived from page coordinates by a fixed Safari chrome offset ([`getScreenOffsetY`](../src/e2e/iOS/helpers/getScreenOffsetY.ts), which [`tap`](../src/e2e/iOS/helpers/tap.ts) adds itself and [`getElementRectByScreen`](../src/e2e/iOS/helpers/getElementRectByScreen.ts) adds for the start points passed to [`gesture`](../src/e2e/iOS/helpers/gesture.ts)), and on iOS 26 four `caret.ts` tests fail because taps and gestures aimed at the lower half of the page no longer land where that arithmetic says. Moving the whole suite forward means deriving those coordinates from the webview rect rather than hardcoding the offset. Either way a device change is validated by a full [`ios.yml`](../.github/workflows/ios.yml) run rather than by the changed spec alone, and holds the screen geometry so that only the OS varies. The local Simulator config is pinned separately and is not a substitute: a simulator does not reproduce every device behavior (see [Cursor and Caret](cursor-and-caret.md)).

#### Android

[`src/e2e/android`](../src/e2e/android) runs Chrome on a real Android device through BrowserStack Automate, the same product, tunnel pool, slot wait, and launcher hooks as the iOS suite. Its [config](../src/e2e/android/config/wdio.browserstack.conf.ts) spreads the iOS base config and launcher hooks and changes only the specs, the worker count, and the device: a Google Pixel 8 on Android 14, chosen for stock Chrome and GBoard with no OEM keyboard between the test and the VirtualKeyboard API the app relies on. It runs one worker (`maxInstances: 1`), so an Android run takes one of the account's parallels rather than two.

The suite is not a port of the iOS specs. [`smoke.ts`](../src/e2e/android/__tests__/smoke.ts) asserts what only a real Android Chrome can prove: `<body data-platform="android">` is set, tapping a thought raises the keyboard through the VirtualKeyboard API without shrinking the layout (`interactive-widget=overlays-content`), hiding the keyboard exits edit mode even though no blur fires (the path [`androidWebHandler.ts`](../src/device/virtual-keyboard/handlers/androidWebHandler.ts) exists for), and typing reaches the thought. [`note.ts`](../src/e2e/android/__tests__/note.ts) drags Chrome's native caret handle out of a note and back, which no driver but a native touch can reach, and expects the note to end where a thought dragged the same way does, since what Chrome does with a handle dragged out of any editable varies by version ([#6393](https://github.com/cybersemics/em/issues/6393)). Add an Android test only for behaviour that is Android-specific.

Android needs no console proxy: BrowserStack reads Chrome's console natively, so `android.yml` does not set `VITE_BROWSER_CONSOLE_CAPTURE` and the inherited proxy hooks are no-ops. [`wdio.local.conf.ts`](../src/e2e/android/config/wdio.local.conf.ts) runs the suite on a device connected over USB through a local Appium with the UiAutomator2 driver, for developing a test on a device you can watch; its header lists the setup. Chrome on the device does not trust the dev server's self-signed certificate, so it is served over plain HTTP through `adb reverse`, with `CLOUDFLARED_URL` pointing the base config at it. A session restarts Chrome and closes its tabs when it ends, so do not run it against a Chrome whose tabs matter.

A local Appium session can leave Chrome's automation flags in `/data/local/tmp/chrome-command-line`. These flags can keep `navigator.webdriver` true during manual testing, which makes em hide the caret. After the session ends, remove the file and restart Chrome before testing manually. If more than one device is connected, use `adb -s <serial>` to target the test device.

```sh
adb shell rm -f /data/local/tmp/chrome-command-line
```

#### TypeScript for the WebdriverIO tests

The WebdriverIO tests are typechecked by their own programs, [`src/e2e/iOS/tsconfig.json`](../src/e2e/iOS/tsconfig.json) and [`src/e2e/android/tsconfig.json`](../src/e2e/android/tsconfig.json), the only ones that declare WebdriverIO's globals — `browser`, `$`, `$$`, and `expect` from `@wdio/globals/types`, mocha's `describe`/`it` via `@wdio/mocha-framework`, and `@wdio/browserstack-service`'s global interfaces (`State`, `GRRUrls`, …). The root `tsconfig.json` excludes `src/e2e/iOS` and `src/e2e/android`, so none of those exist for app code: a file that forgets to import the app's own `State` fails to compile instead of silently binding to BrowserStack's. `yarn lint` runs all three programs (`lint:tsc`). The Android program imports the iOS suite's helpers and config, which are therefore checked by both WebdriverIO programs; they declare the same globals, so nothing changes, and editors pick the nearest `tsconfig.json`, so each file sees the globals of the runtime it targets.

A module shared with the app is checked by the root program as well and therefore cannot reference `browser`. The console proxy is split along that line: [`src/util/consoleProxy.ts`](../src/util/consoleProxy.ts) is the app side and owns the storage key and record shape, while draining the buffer and waiting for the proxy to install live in [`wdio.base.conf.ts`](../src/e2e/iOS/config/wdio.base.conf.ts).

#### Origin health check

A device run is only as good as the origin it loads, and a wrong origin is indistinguishable from a working one to a naive check: a Cloudflare edge error page (502, 1033, "can't reach origin") and the Vite token gate's `403` are both well-formed HTML documents with a `<body>`. Two hooks in [`wdio.base.conf.ts`](../src/e2e/iOS/config/wdio.base.conf.ts) assert the page is actually em:

- **`onPrepare`** requests the URL the device will load (`CLOUDFLARED_URL`, else `https://localhost:3000`) from the runner and requires `200` plus em's own `data-app="em"` marker on the root container in [`index.html`](../index.html) (a generic `id="root"` is not distinctive enough to rule out an error page). This runs in the launcher, before any session exists, so a wrong origin costs one request rather than the whole retry budget — a worker cannot change `specFileRetries`, so an origin discovered bad later fails every spec five times over. It throws rather than exiting so each config's own handler can clean up first (notably killing the cloudflared connector, which would otherwise be orphaned and hold a pool hostname against other runs). It is skipped in CI when `CLOUDFLARED_URL` is unset, because the app is then served over plain HTTP and the `https` localhost URL is not the origin under test.
- **`before`** waits on the device for `[data-app="em"]` to have children — that is, for em's own JavaScript to have run — rather than for a `<body>` to exist. It backstops the case where the device reaches something the runner does not.

Either failure names what was found instead: the HTTP status, `<title>`, and a snippet of the page, plus the device's `location.href` and visible text.

wdio documentation:

- https://webdriver.io/docs/cli
- https://webdriver.io/docs/configurationfile
- https://webdriver.io/docs/browserstack-service

#### Cloudflare tunnel for the dev server

BrowserStack's iOS Safari devices load the app over a public HTTPS URL rather than BrowserStack Local, because Safari blocks `localStorage` on self-signed certs; the Android Chrome suite takes the same path so that both share one mechanism. [`browserStackLauncherHooks.ts`](../src/e2e/iOS/config/browserStackLauncherHooks.ts) exposes the local dev server (`https://localhost:3000`) through a pool of **named Cloudflare Tunnels** on our own domain, `emthought.cc`, using [`cloudflared`](https://github.com/cloudflare/cloudflared) (the npm binary — no Docker). This is used by every path that runs iOS Safari tests: [`ios.yml`](../.github/workflows/ios.yml), the iOS job in [`tdd.yml`](../.github/workflows/tdd.yml), and local/agent `yarn test:ios` runs.

We use a fixed-domain pool rather than the ephemeral `*.trycloudflare.com` quick tunnel `cloudflared` offers out of the box, because that quick-tunnel hostname is random and third-party — allowlisting it in the Copilot agent firewall means allowlisting *anyone's* `trycloudflare.com` tunnel, not just ours. A pool of tunnels on a domain we own lets us allowlist exactly what we need, while still tolerating a dead or already-claimed tunnel (see below).

> The dev server is served over plain **HTTP** in CI (the `Serve` step sets `HTTP=1`; Cloudflare terminates TLS at its edge, so the connector-to-origin hop needs none of its own). Vite enforces `server.allowedHosts`/`preview.allowedHosts` for HTTP servers, so the pool's public hostnames **must** be listed there — `.emthought.cc` appears in both in [`vite.config.ts`](../vite.config.ts). `preview.allowedHosts` does not inherit from `server.allowedHosts`, and `yarn servebuild` (vite preview) is what CI actually runs, so both entries are load-bearing.

##### How a run claims a tunnel

[`cloudflareTunnelPool.ts`](../src/e2e/iOS/config/cloudflareTunnelPool.ts) exports `findFirstAvailableTunnel(pool, appGateToken)`, called from `browserStackLauncherHooks.ts`'s `onPrepare`, which both BrowserStack configs spread. `pool` comes from the `CLOUDFLARE_TUNNEL_POOL` env var (a JSON array of `{ name, hostname, token }`); `appGateToken` is the per-run Vite app-gate secret — see [`tunnelTokenGate.ts`](../src/vite-middleware/tunnelTokenGate.ts) and `tunnelTokenGate` in [`vite.config.ts`](../vite.config.ts). The gate only guards the tunnel's public hostnames; every other authority (localhost, a LAN IP, `bs-local.com`) cannot have come through the tunnel — Cloudflare routes to the tunnel by Host header — and passes ungated. `onPrepare` discovers the token by asking the dev server's off-tunnel-only `/__tunnel-token` route over localhost, so a local run needs no `TUNNEL_TOKEN`; CI generates one per run and exports it to both its server and the runner (env `TUNNEL_TOKEN` overrides generation), which is also why every server on the pool is gated — the claim probe below relies on foreign servers 403ing this run's token.

The gate must see `?__token=` on the **document** request. Vite rewrites `Accept: text/html` navigations (Chrome, Safari, BrowserStack iOS) to `/index.html` and drops the query string; curl's default `Accept: */*` does not take that path. That is why curl can 200 while a browser shows the gate's `Forbidden` on the same URL. The middleware reads Connect's `originalUrl` so the token survives that rewrite. The device URL is always `https://<hostname>/?__token=…` (slash before the query). Concatenating onto `https://host` without that slash yields `https://host?__token=`, which iOS Safari does not load as `/` — the first WDIO session fails `before` while later `specFileRetries` can still pass.

A named tunnel accepts multiple simultaneous connectors (that's Cloudflare's HA design) and the edge load-balances **per request** across all of them. So once a run has attached its own connector it can no longer tell whether a hostname is exclusively its own: a `200` might be its own server and a `403` someone else's, at random. A single successful probe proves nothing — confirmed empirically, where two concurrent runs both got a clean `200` on the same tunnel and then had cross-talk for the rest of their sessions.

The fix is to ask **before** attaching. For each candidate, in turn, the run requests `https://<hostname>/__tunnel-status` with no connector of its own in the mix, so anything that answers is unambiguously another run:

- **`530`** (Cloudflare error 1033, no connector registered) — nobody home, the candidate is free.
- **`200`** — an em instance is already answering; the payload carries its `GITHUB_RUN_ID`, so the log names the occupying run (and a run can recognise its own leftover connector rather than mistaking it for a competitor).
- **`403`** — an em instance is answering but predates the status route; still occupied.

Only then does the run attach its connector, and it requires a burst of consecutive successful token probes (each over a fresh connection, since a pooled one would re-test the same backend every time) before trusting the claim. The pre-check is not a lock — two runs can see the same tunnel free in the same instant — so the burst remains as the backstop for that race. A burst probe that is answered with anything but `200` means a second connector is live and the candidate is abandoned as shared; a probe that gets no answer at all (a timeout or connection error) also abandons the candidate, but is reported as the edge not responding rather than as a second connector, since a request that reached nobody is no evidence of one.

If every tunnel is occupied the run waits, rescanning the pool every 10s for up to 45 minutes, rather than failing immediately. That wait is only for contention: if two consecutive passes end with no tunnel showing another run — every pre-check and claim met by silence rather than a busy status or a foreign `403` — the Cloudflare edge (or this runner's connection to it) is not responding, no tunnel is held, and the run fails within a few minutes with an error saying so. Re-run the job: the one observed instance was confined to a single runner, and a re-run claimed a tunnel immediately. Any genuine busy answer resets the count. The starting index is derived from `GITHUB_RUN_ID` (or the PID locally) so concurrent runs spread across the pool instead of all racing for the first entry.

This means `ios.yml`, `android.yml`, `tdd.yml`, and local/agent runs can safely run concurrently against the same pool without a shared cross-workflow lock — each just claims whichever tunnel is free. BrowserStack's own parallel-session cap is handled the same way, by waiting for real availability rather than by a GitHub lock — see [Layered BrowserStack concurrency](#layered-browserstack-concurrency).

##### One-time setup: provisioning the pool

> The provisioning script is deliberately **not committed** — it is an operator tool for whoever administers the pool, not part of the app, and it is gitignored. Ask the pool administrator for a copy if you need to create or top up tunnels; nothing in normal development or CI requires it.

Requires an **Account**-scoped Cloudflare permission grant including `Cloudflare One Connector: cloudflared Write` (Tunnel management is an account resource, not zone-scoped — a zone-scoped grant like the one used for `emthought.cc`'s bot/firewall settings does not cover it).

1. `cloudflared tunnel login`, authorizing the `emthought.cc` zone.
2. Run `provision-cloudflare-tunnel-pool.sh [POOL_SIZE] [NAME_PREFIX] [DOMAIN]`. It creates each tunnel, routes its DNS CNAME, and fetches its connector token via the CLI — no dashboard steps, no timing-sensitive "catch the connector while it's live" dance.
3. The script writes `cloudflare-tunnel-pool.json` (gitignored — it contains live tokens). Set its contents as the GitHub Actions secret `CLOUDFLARE_TUNNEL_POOL`: `gh secret set CLOUDFLARE_TUNNEL_POOL < cloudflare-tunnel-pool.json`.
4. Re-run the script (same or a larger `POOL_SIZE`) any time to top up the pool — it reuses tunnels that already exist rather than recreating them.


Related tests: [/src/e2e/iOS](../src/e2e/iOS) and [/src/e2e/android](../src/e2e/android)

### Vitest configuration

[`vitest.config.ts`](../vitest.config.ts) defines three projects, all extending [`vite.config.ts`](../vite.config.ts):

- **`unit`** — `jsdom` environment, picks up everything under `**/__tests__/**/*.ts` excluding the three e2e spec directories (`src/e2e/puppeteer/__tests__/`, `src/e2e/iOS/__tests__/`, `src/e2e/android/__tests__/`), `evals/`, and `.claude/`. Only the spec directories are excluded, not all of `src/e2e/`: the e2e harness has ordinary unit tests of its own (`src/e2e/iOS/config/__tests__/`) that no other runner collects. The include glob is unanchored, and `.claude/worktrees/` holds agent worktrees — full checkouts of this repo — so without that second exclusion a test run collects every test several times over, and fails outright on any worktree where PandaCSS has not been run, since `styled-system/` is generated and gitignored. Git hides those worktrees via `.git/info/exclude`, which Vitest does not consult. Setup files: [`vitest-localstorage-mock`](https://www.npmjs.com/package/vitest-localstorage-mock) (loaded first to ensure `localStorage` is defined in CI), then [`src/setupTests.ts`](../src/setupTests.ts). Used by `yarn test`.
- **`puppeteer-e2e`** — custom environment [`puppeteer-environment.ts`](../src/e2e/puppeteer-environment.ts), setup file [`puppeteer/setup.ts`](../src/e2e/puppeteer/setup.ts), only includes `src/e2e/puppeteer/__tests__/*.ts`. The `vite-plugin-terminal` plugin pipes `console.log` from the page back to the terminal so Puppeteer test failures are debuggable. Used by `yarn test:puppeteer`; locally, [`test-puppeteer.sh`](../src/e2e/puppeteer/test-puppeteer.sh) also starts Browserless and a dedicated Vite dev server on port 2552.
- **`eval`** — `node` environment and picks up live model evaluations under `packages/ai/src/evals/`. Its concurrent cases retry failures up to twice and allow 60 seconds per case, except the Generate Emoji cases, which sample each category three times and require a majority instead of retrying (see [`packages/ai/README.md`](../packages/ai/README.md)). The directory is excluded from `unit` so `yarn test` remains deterministic and credential-free; run all evaluations explicitly with `yarn test:evals`, which loads `packages/ai/.env.local` (if it exists) before Vitest imports the AI client. The [Evals](#ci-workflows) workflow runs them on pull requests that change a prompt or what it goes through.

Exceptions thrown inside a DOM event listener never propagate out of `dispatchEvent` — jsdom catches them and re-reports them as an `error` event on `window`. Vitest turns that event back into a run-failing unhandled error, but only while nothing else is listening for `error`, and [`initEvents.ts`](../src/util/initEvents.ts) registers a listener at module scope to drive the error banner, which suppresses that conversion in any test that imports app code. [`setupTests.ts`](../src/setupTests.ts) restores it by re-emitting trusted `error` events as `uncaughtException`, so a test that crashes on click fails the run instead of passing silently. Tests that dispatch a synthetic `ErrorEvent` to exercise the banner itself are unaffected, since events constructed in test code are not trusted.

The WebdriverIO tests (iOS and Android) are not part of the Vitest config — they run under WDIO, see [WebdriverIO tests](#5-webdriverio-tests).

### Isolation and cleanup

Every test starts from a known state, and setup must be paired with the matching cleanup:

```ts
// store test
beforeEach(initStore)

// rendered JSDOM test
beforeEach(createTestApp)
afterEach(cleanupTestApp)
```

`initStore` is async and enables fake timers. By default, it drops and reinitializes the in-memory TreeCRDT thoughtspace, clears the shared Redux store, resets every [ministore](glossary.md#m) to its initial state, and clears `localStorage`. Ministores are module-level singletons that Vitest isolates per test file, not per test. A reset restores a value, so a store whose state holds a live resource — a pending timer, a listener registration, a running animation — declares how to release it with the factory's `dispose` option ([`ministore.ts`](../src/stores/ministore.ts)); `reset` calls it on the current state, on every reset, before restoring the initial value. This is what lets a module-level timer handle move into a store without losing the `clearTimeout` it had as a `let`. Pass it directly to `beforeEach(initStore)` so Vitest awaits it; wrappers must explicitly `await initStore()`. `createTestApp` resets ministores before `initialize({ storage: 'memory' })` runs, and additionally mounts the React tree, initializes persistence and event handlers, and enables the test drag-and-drop backend. `cleanupTestApp` restores module state, clears storage, the TreeCRDT thoughtspace, the store, and event handlers, and flushes pending timers.

`resetStores` is the one boundary for module-level state, and it runs in three places: `initStore` and `createTestApp` call it at setup, `cleanupTestApp` calls it before it drains timers, and [`setupTests.ts`](../src/setupTests.ts) calls it after every test, which is what covers a plain unit test that uses neither fixture. Besides the ministores, it runs every reset registered with `registerReset` in [`ministore.ts`](../src/stores/ministore.ts), for module state whose restoration is an action rather than a value. [`debugLog`](debug-log.md#in-tests) is one case: it has to cancel an animation-frame loop, and its clean slate is an empty buffer rather than the value it was constructed with. The `src/device` modules that hold a live resource are the others, each registering the disposer it already had: [`copy`](../src/device/copy.ts) removes a pending Safari copy listener, [`preventAutoscroll`](../src/device/preventAutoscroll.ts) restores the element it is holding, [`nativeHistory`](../src/device/nativeHistory.ts) removes its plugin listener and store subscription, and the [iOS Safari keyboard handler](../src/device/virtual-keyboard/handlers/iOSSafariHandler.ts) stops its spring. The handler's window listeners are left to `initEvents`' cleanup, which registered them. The TreeCRDT idle barriers, [`writeBarrier`](../src/data-providers/treecrdt/writeBarrier.ts) and [`materializationQueue`](../src/data-providers/treecrdt/sync/materializationQueue.ts), discard a failure that nothing waited for, and any failure still to come from work queued before the boundary, so that it is not thrown at the next test's wait for idle. Their promise chains are left alone, since replacing one would detach work that is still running, and so are their counters, since a `writeId` must stay unique for the page load. A module registers itself; `setupTests.ts` imports only `ministore`, never the modules that register, because a setup file's imports are cached before a test file's `vi.mock` calls apply, and importing a module with app dependencies there would defeat every test that mocks one of them. The lodash `throttle`/`debounce` wrappers are covered without any module registering: `setupTests.ts` mocks `lodash` so that the two factories record every wrapper they create, and a reset registered there cancels the live ones. A trailing call scheduled in one test therefore cannot fire in the next, or into teardown after the store and storage have been cleared (#3345), and a leading-edge window opened in one test is closed for the next. Cancellation goes through the wrapper's own `cancel` rather than through `clearTimeout`, because a timer cleared behind lodash's back leaves the wrapper believing one is pending and its next call is silently dropped. So no test needs hand-written teardown for this state. Do not share fixture state between tests or rely on test execution order.

## Sanctioned Backdoors

Integration tests are blackbox, but named helpers may take shortcuts during arrange, assert, and synchronization. The categories below are the exception policy. Exceptions are enumerated, not invented: a test file must never touch `window.em`, `em.store`, `em.testHelpers`, or mutate the DOM directly. If a new backdoor is genuinely needed, put it in a helper named after the test author's intent, document its phase and constraint here, and have it reviewed as shared test vocabulary. A pull request that adds or changes a helper touching `window`, `navigator`, timers, or animation timing must update this table in the same PR.

| Category | Phase | Sanctioned helpers | Constraint |
|---|---|---|---|
| Fixture and lifecycle | Arrange | Puppeteer [`paste`](../src/e2e/puppeteer/helpers/paste.ts) and [`resetApp`](../src/e2e/puppeteer/helpers/resetApp.ts); iOS [`paste`](../src/e2e/iOS/helpers/paste.ts) and [`resetApp`](../src/e2e/iOS/helpers/resetApp.ts) | Seed or clear state without testing the Import UI or tutorial. Never use to perform the behavior under test. |
| Incidental app setup | Arrange | [`command`](../src/e2e/puppeteer/helpers/command.ts), [`openModal`](../src/e2e/puppeteer/helpers/openModal.ts), [`setTheme`](../src/e2e/puppeteer/helpers/setTheme.ts) | Use only when the command, modal entry point, or Settings navigation is not under test. |
| Static SVG paint fixture | Arrange | [`renderGestureDiagram`](../src/e2e/puppeteer/helpers/renderGestureDiagram.ts) | Render the production component's static markup on an isolated white page to test browser SVG paint. Supply an explicit viewBox and inline sizing; do not use for React lifecycle, automatic framing, or interaction tests. The helper preserves the generated geometry and paint attributes, and the harness closes the page after each test. |
| Browser/driver limitation | Arrange | Puppeteer [`setSelection`](../src/e2e/puppeteer/helpers/setSelection.ts), [`closeKeyboard`](../src/e2e/puppeteer/helpers/closeKeyboard.ts), [`longPressWord`](../src/e2e/puppeteer/helpers/longPressWord.ts) and [`doubleTapWord`](../src/e2e/puppeteer/helpers/doubleTapWord.ts); iOS [`setSelection`](../src/e2e/iOS/helpers/setSelection.ts) | Simulate browser state the driver cannot reliably produce. The subsequent behavior under test must still use a real user entry point. `longPressWord` holds a real touch and simulates only the response Chrome for Android adds to it (word selection, then a touch `contextmenu`), which headless Chrome never generates. `doubleTapWord` taps twice for real and simulates only the touch `contextmenu` Chrome for Android dispatches once a double tap has selected a word. |
| Visual snapshot stabilization | Arrange | [`hide`](../src/e2e/puppeteer/helpers/hide.ts), [`hideVisibility`](../src/e2e/puppeteer/helpers/hideVisibility.ts), [`hideHUD`](../src/e2e/puppeteer/helpers/hideHUD.ts), [`showMousePointer`](../src/e2e/puppeteer/helpers/showMousePointer.ts), [`screenshot`](../src/e2e/puppeteer/helpers/screenshot.ts) | DOM/style mutation is allowed only to remove irrelevant nondeterminism or expose input position in a visual test. Do not hide the subject of the snapshot. |
| Command list fixture | Arrange | [`useTestFlags`](../src/e2e/puppeteer/helpers/useTestFlags.ts) with `stubCommands` | Replace the commands a snapshot of a command list shows, such as the Gesture Menu, so that it does not change whenever a command is added, removed, or renamed. Call it in a `describe` block, not a test: it preloads `testFlags.stubCommands` for every test in the block before shared setup opens the page, and the app builds inert stubs from it at startup. The Gesture Menu, Command Universe search results, keyboard shortcuts, and gestures then see only the stubs, while `commandById` keeps finding the registered commands. List the ids of any registered commands the snapshot should still show, such as `cancel` and `openMobileCommandUniverse` in the Gesture Menu. Never use it in a test of a real command. The registered commands return after the block. |
| Image paint synchronization | Wait | [`waitForBackgroundImage`](../src/e2e/puppeteer/helpers/waitForBackgroundImage.ts) | Wait before snapshotting an element whose appearance depends on a CSS background image. The element enters the DOM before its image is available to the renderer, so `waitForSelector` alone can be followed by a frame that is missing the image. |
| Test environment controls | Arrange | [`deviceEmulation`](../src/e2e/puppeteer/helpers/deviceEmulation.ts), [`setConnectionStatus`](../src/e2e/puppeteer/helpers/setConnectionStatus.ts), [`simulateDragAndDrop`](../src/e2e/puppeteer/helpers/simulateDragAndDrop.ts), [`scrollTo`](../src/e2e/puppeteer/helpers/scrollTo.ts) (which calls the production `scrollTo` through `window.em.testHelpers`, so it supersedes a queued cursor scroll exactly as the app does), the thoughtspace storage selection in [`puppeteer/setup.ts`](../src/e2e/puppeteer/setup.ts), and reviewed helpers that set [`testFlags`](../src/e2e/testFlags.ts). Preload a flag that the app reads at startup with [`useTestFlags`](../src/e2e/puppeteer/helpers/useTestFlags.ts), which applies it to every test in a `describe` block before the page opens, or with [`preloadTestFlags`](../src/e2e/puppeteer/helpers/preloadTestFlags.ts) followed by a reload when a test has to set it partway through | Use only for a condition that cannot be created reliably through normal input, explain why, and restore mutable controls in the corresponding `afterEach` or `afterAll` hook unless per-test page isolation resets them. The control must not change the semantic outcome under test. |
| External AI boundary | Arrange | [`deferDefinition`](../src/e2e/puppeteer/helpers/deferDefinition.ts), [`acknowledgeAiDisclosure`](../src/e2e/puppeteer/helpers/acknowledgeAiDisclosure.ts) | Hold and complete an external Define Term response to observe its pending display; acknowledge disclosure as incidental setup. Per-test page isolation restores request interception and storage. |
| Paint assertion | Assert | [`getPixels`](../src/e2e/puppeteer/helpers/getPixels.ts), [`getThoughtPixels`](../src/e2e/puppeteer/helpers/getThoughtPixels.ts) | Read pixels within a region of the page, or within a thought's text bounds, through the shared stabilized screenshot helper and an offscreen canvas, e.g. to assert that the browser painted a native control such as a number field's step arrows. Does not change the thought or app state. |
| Structural assertion | Assert | [`exportThoughts`](../src/e2e/puppeteer/helpers/exportThoughts.ts) | Export the thought tree as plaintext. Do not make additional assertions on Redux state. |
| Non-visual synchronization | Wait | [`waitForThoughtspaceIdle`](../src/e2e/puppeteer/helpers/waitForThoughtspaceIdle.ts) | Use only when persistence or another prerequisite has no immediate visual signal. `waitForThoughtspaceIdle` waits for every queued persistence write to commit and rejects if one failed; call it only to synchronize before a reload or before asserting that a write landed. `refresh` waits for persisted state to load after a reload, but shared setup and `resetApp` deliberately do not wait for database initialization. Assert the final user-visible result separately. |
| Drag-and-drop synchronization | Wait | [`dragAndDropThought`](../src/e2e/puppeteer/helpers/dragAndDropThought.ts) | Waits until react-dnd has hovered the drop target under the pointer, read from its `data-drop-over` attribute ([drag-and-drop.md](drag-and-drop.md#state-machine-statelongpress)). For the length of the move it keeps a `MutationObserver` on `window.__dropTargetHoverWatch`, since a Puppeteer drag dispatches `dragover` only on pointer moves, and a hover can change the layout under the stationary pointer, e.g. by hover expansion, before a poll would see it. Tests must not wait on drop hovers themselves. |
| Flake diagnosis | Arrange | [`withDebugLog`](../src/e2e/puppeteer/helpers/withDebugLog.ts) | Wrap only a test under investigation for an intermittent failure. It records the [Debug Log](debug-log.md) and appends it to the error on failure, where the Puppeteer Flaky workflow's failure report carries it. Logging adds a little synchronous work to every action and input event, so it can make a race rarer; remove the wrapper once the flake is fixed. |

DOM reads are different from backdoors: inline `page.evaluate`/`browser.execute` may read user-visible DOM when no helper exists, though a repeated read should become a named helper. It may not dispatch actions, mutate app state, set test flags, or write to the DOM.

Backdoors are never the act. The behavior under test always goes through a real user entry point (Principle 2).

A few older tests access `window.em`, set test flags inline, mutate the DOM, or hand-roll waits. Known examples include the specialized initialization test in [`startup.ts`](../src/e2e/puppeteer/__tests__/startup.ts), replication-delay setup in [`scroll.ts`](../src/e2e/puppeteer/__tests__/scroll.ts), and drag-hover timing in [`drag-and-drop.ts`](../src/e2e/puppeteer/__tests__/drag-and-drop.ts). They predate this policy; do not imitate them. When one is materially changed, move the exception behind a named helper and add it to the category table.

## Reviewing Tests

The review checklist is the Principles in checkable form. Every item is a yes/no question about the diff.

The scope of a review is everything the tests depend on to mean something: the test files, the helpers and setup files they compose, and the CI workflows that run or validate them. Principle 7 applies to that machinery too — a validation step is itself an assertion, and "the run exited nonzero" does not distinguish *the test failed* from *the test never ran*.

1. **Level and cost** — Is the test at the lowest sufficient level? Does each higher-level case protect a distinct risk instead of multiplying orthogonal variants? (Pure logic → unit/store; rendering → JSDOM; browser/device behavior or input mapping → Puppeteer/iOS.)
2. **Reachable arrange** — Could normal application behavior create the arranged state? Are essential preconditions present and non-contradictory?
3. **Act** — Is the behavior under test triggered through a real user entry point (Puppeteer/iOS), `userEvent`/`fireEvent` (JSDOM), or the public interface (unit/store)?
4. **Backdoors** — Are internals touched only via the [sanctioned helpers](#sanctioned-backdoors), and only in arrange/assert/wait — never in the act?
5. **Waiting and flakes** — No wall-clock sleeps or hand-rolled polling loops? Does each wait name a user-visible condition rather than a proxy such as an exported outline? Does shared setup let tests interact as soon as the UI is visibly ready, without waiting for background initialization? Are non-visual state/DB waiters only prerequisites to a visible assertion? Was the controlling condition investigated before adding a retry or workaround?
6. **Helper contracts** — Is the test composed from narrow, intent-named helpers? Are expectations visible in the test, unrelated waits absent from action helpers, and missing required targets reported as errors?
7. **Selectors** — Do DOM locators identify meaning (role/name, label, semantic value, or test id) rather than style, ancestry, index, or render order?
8. **Assertions** — Do assertions read exact user-visible output rather than Redux state, truthiness, or a proxy that plausible wrong behavior could satisfy? Is every negative assertion evaluated while the wrong behavior could still manifest, or superseded by a positive assertion that excludes it?
9. **Commit point** — Does the final assertion run *after* the moment the product commits the behavior under test (release, blur, submit, timer flush)? Cleanup must not perform the completing step after the last assertion — if release triggers execution, release inside the test body and assert the outcome afterwards.
10. **Scope and coupling** — Does the test cover one independently diagnosable behavior? Is its trigger used exactly once, with incidental commands going through `command(id)`?
11. **Snapshots** — Are image snapshots used only for visual regressions, never for behavior?
12. **Production parity and mocks** — Does the test exercise the same semantic behavior as production? Is any environment-specific adaptation explicit, narrow, and irrelevant to the assertion? Are only external boundaries mocked, leaving the production subject under test intact?
13. **Naming** — Does the test name state the expected behavior specifically? ("`b` should be expanded", not "should work correctly".)
14. **Readability** — Does the test read top-to-bottom as an obvious, concrete user session without unnecessary abstraction or conditional logic? Are the user's steps inlined rather than bundled into a local setup wrapper? Any exception must explain why it is necessary.
15. **Fixture and isolation** — Does the test rely on—rather than repeat—the canonical setup/cleanup for its level, and avoid depending on another test's state or execution order?
16. **Visibility** — No committed `.only`? Is every new `.skip` either the recognized transient TDD marker or linked to an issue/follow-up with its reason stated? Does the final fixed change remove the transient skip? Are retries justified by documented external nondeterminism?
17. **Regression proof** — If this test accompanies a bug fix, does it fail on the intended assertion with the reproduced buggy value on the relevant pre-fix commit, then pass with the same assertion on the pull request? State *what specifically* fails pre-fix and why — "the TDD workflow will check" is not an answer, because the workflow proves an exit code, not a mechanism. If a test guards behavior that already works on the control commit, say so explicitly and note which test carries the red side. See [Regression Tests](#regression-tests) and [TDD regression validation](#tdd-regression-validation).

The checklist enumerates the common cases, not the principles' reach. Finish with one pass per [Principle](#principles), asking: what does this diff contain that this rule governs but no item above named? The findings that matter most are often one level up from the test bodies — in a helper's contract, or in the CI that judges the run.

## Test Helpers

There are three helper directories. Use them before reaching for raw Redux dispatches, browser APIs, or DOM queries.

### `src/test-helpers/` — for unit, store, and JSDOM tests

The helpers in [`../src/test-helpers/`](../src/test-helpers) cover store setup and operations that are otherwise verbose to write by hand:

- [`createTestApp`](../src/test-helpers/createTestApp.tsx) — mounts `<App />` into the JSDOM environment via `@testing-library/react`, runs `initialize({ storage: 'memory' })`, swaps in `react-dnd-test-backend`, opts into fake timers, and closes the welcome modal. Use this when a test touches the rendered app. Pair every call with `cleanupTestApp` (it restores module state via `resetStores`, then clears `localStorage`, the TreeCRDT thoughtspace, the store, and event handlers).
- [`initStore`](../src/test-helpers/initStore.ts) — async store setup without mounting the React tree. Clears Redux state and `localStorage`, resets ministores and registered module state via `resetStores`, reinitializes the in-memory thoughtspace, and enables fake timers. Await it (or pass it directly to `beforeEach`).
- [`importToContext`](../src/test-helpers/importToContext.ts) — seeds the store with a tree from a multi-line plaintext outline (the same format the `Import` modal accepts). Most fixture setup goes through this. It throws when the destination context does not resolve, so a mis-specified path fails the test instead of quietly importing nothing.
- [`dispatch`](../src/test-helpers/dispatch.ts) — a thin wrapper that lets a test dispatch synchronously without re-typing `store.dispatch(...)` plumbing.
- **Operate-by-value helpers.** Where a test would otherwise need to look up a `ThoughtId` to dispatch an action, prefer the value-keyed variants:
  - [`setCursorFirstMatch`](../src/test-helpers/setCursorFirstMatch.ts), [`newThoughtAtFirstMatch`](../src/test-helpers/newThoughtAtFirstMatch.ts), [`editThoughtByContext`](../src/test-helpers/editThoughtByContext.ts), [`moveThoughtAtFirstMatch`](../src/test-helpers/moveThoughtAtFirstMatch.ts), [`deleteThoughtAtFirstMatch`](../src/test-helpers/deleteThoughtAtFirstMatch.ts), [`addMulticursorAtFirstMatch`](../src/test-helpers/addMulticursorAtFirstMatch.ts), [`importDataAtFirstMatch`](../src/test-helpers/importDataAtFirstMatch.ts).
  - Every one of them **throws** when the context does not resolve; the cursor, multicursor and import helpers do so through [`contextToPathOrThrow`](../src/test-helpers/contextToPathOrThrow.ts), the rest through their own guards. This is deliberate ([Principle 4](#4-compose-helpers), [Principle 7](#7-make-false-positives-difficult)): `contextToPath` returns `null` for a context that does not exist in the current state, and a helper that passed that `null` through would set the cursor to `null` — indistinguishable from an explicit `setCursorFirstMatch(null)` — so a cursor-dependent reducer such as `categorize` would early-return and the test would pass against an untouched tree. Passing `null` explicitly to `setCursorFirstMatch` still clears the cursor; only a failed lookup throws.
- **Read-by-value helpers.** [`getAllChildrenByContext`](../src/test-helpers/getAllChildrenByContext.ts), [`getChildrenRankedByContext`](../src/test-helpers/getChildrenRankedByContext.ts), [`getAllChildrenAsThoughtsByContext`](../src/test-helpers/getAllChildrenAsThoughtsByContext.ts), [`attributeByContext`](../src/test-helpers/attributeByContext.ts), [`contextToThought`](../src/test-helpers/contextToThought.ts).
- [`multicursorValues`](../src/test-helpers/multicursorValues.ts) — the sorted thought values of the current multicursor set, so multiselect assertions read as values rather than ids.
- [`expectPathToEqual`](../src/test-helpers/expectPathToEqual.ts) — Jest matcher that compares paths by their thought *values* rather than ids, so test failures are readable.

Rendered responsive component suites set the viewport by updating [`viewportStore`](../src/stores/viewportStore.ts) inside `act` after `beforeEach(createTestApp)`, for example `beforeEach(() => act(() => viewportStore.update({ innerWidth: 320 })))`. Breakpoint-dependent components read the store through `useBreakpoint`, and jsdom does no layout, so do not redefine `window.innerWidth` or `window.innerHeight` with `Object.defineProperty`: it changes nothing the code under test reads, and a replaced global breaks assumptions far from the test that replaced it.

### `src/e2e/puppeteer/helpers/` — for Puppeteer tests

Puppeteer input is coordinated through the helpers in [`../src/e2e/puppeteer/helpers/`](../src/e2e/puppeteer/helpers):

| User action | Helper | Implementation |
|---|---|---|
| Click or tap a selector | [`click`](../src/e2e/puppeteer/helpers/click.ts) | Uses a mouse click on desktop and automatically calls Puppeteer's `page.tap` when the page is using a mobile-emulation viewport. |
| Click a thought or bullet by value | [`clickThought`](../src/e2e/puppeteer/helpers/clickThought.ts), [`clickBullet`](../src/e2e/puppeteer/helpers/clickBullet.ts) | Resolves the semantic target and performs an element click. Use `click` when the distinction between mouse and emulated touch input is under test. |
| Click a toolbar button, and optionally a dropdown value | [`clickToolbar`](../src/e2e/puppeteer/helpers/clickToolbar.ts) | Clicks the toolbar button with the given label — typed as [`CommandLabel`](../src/@types/CommandLabel.ts), so a label that belongs to no command does not compile — e.g. `clickToolbar('Outdent')`, centering it in the horizontally scrolling toolbar first so that a button off screen, or under one of the toolbar's opaque scroll arrows, is still clicked. Further arguments are aria-labels matched within the toolbar's dropdown scope, which contains the one open picker, so a dropdown value follows its button, e.g. `clickToolbar('Sort Picker', 'Alphabetical')`. A value that is ambiguous on its own throws, naming the groups it matched; give the group first to disambiguate, e.g. `clickToolbar('Text Color', 'background color swatches', 'green')`. |
| Type text | [`keyboard.type`](../src/e2e/puppeteer/helpers/keyboard.ts) | Sends text through Puppeteer's keyboard API. |
| Press a key or shortcut | [`press`](../src/e2e/puppeteer/helpers/press.ts) | Presses a key with optional `alt`, `ctrl`, `meta`, and `shift` modifiers. |
| Swipe/command gesture | [`gesture`](../src/e2e/puppeteer/helpers/gesture.ts) | Emits `touchStart`, stepped `touchMove` events, and `touchEnd` for the supplied direction path or command gesture. |
| Long press | [`longPressThought`](../src/e2e/puppeteer/helpers/longPressThought.ts), [`longPressBullet`](../src/e2e/puppeteer/helpers/longPressBullet.ts), [`longPressWord`](../src/e2e/puppeteer/helpers/longPressWord.ts) | Holds a touch on the thought, or the mouse on its bullet, until the bullet reports the long-press highlight, then releases and waits for the body's `data-drag-hold` attribute to return to `false`, since the app ends the long press, and commits the selection, on a timer after the release. Long press is bound to the bullet on every platform but to the thought itself only on touch, so `longPressBullet` is how a thought is long pressed on desktop, without emulating a device. `longPressWord` holds a touch on a word until the highlight, adds Chrome for Android's native long press response (it selects the word, then dispatches a touch `contextmenu`), and leaves the finger down for the test to move or lift. [`longPressFavorite`](../src/e2e/puppeteer/helpers/longPressFavorite.ts) holds a touch on a favorite's link until the reorder alert appears, lifts, and then clicks the link, since Mobile Safari follows a long press with a click that Chrome's touch emulation sends only for a release before its own long press timeout. Without device emulation it holds the mouse on the link instead and releases it, which clicks as a real desktop does. |
| Double tap | [`doubleTapWord`](../src/e2e/puppeteer/helpers/doubleTapWord.ts) | Taps the middle of a word twice, 80ms apart, which Chrome for Android, and headless Chrome under touch emulation, treat as a double tap: the second tap's mouse events carry a detail of 2, and Blink selects the word under the finger when nothing cancels the `mousedown`. Waits for the browser to dispatch that second click, whatever the page did with it. If the word is then selected, it dispatches the touch `contextmenu` that Chrome for Android follows a word selection with and headless Chrome does not, so the test can assert the outcome. |
| Dismiss the alert | [`dismissAlert`](../src/e2e/puppeteer/helpers/dismissAlert.ts) | Clicks the alert's Clear or Close link, or swipes the alert away when the page emulates a touch device, then waits until it is gone. Alerts never dismiss themselves under Puppeteer, and the alert covers the menu button and part of the toolbar, so a test whose next click lands there dismisses the alert first. The swipe rests the finger for 100ms before lifting, because Chrome reads a swipe delivered within a few milliseconds as a flick and sends no click for the next tap. Throws for an alert the user cannot dismiss, such as a drag hint or the multiselect count. |
| Drag and drop | [`dragAndDropThought`](../src/e2e/puppeteer/helpers/dragAndDropThought.ts), [`dragAndDropFavorite`](../src/e2e/puppeteer/helpers/dragAndDropFavorite.ts), [`dragAndDrop`](../src/e2e/puppeteer/helpers/dragAndDrop.ts) | Drives real mouse down/move/up input and waits for drag-specific visible conditions. `dragAndDropThought` waits until react-dnd has hovered the drop target under the pointer before it holds or drops, so a test never waits on a drop hover itself. |
| Scroll | [`scroll`](../src/e2e/puppeteer/helpers/scroll.ts), [`scrollBy`](../src/e2e/puppeteer/helpers/scrollBy.ts), [`scrollIntoView`](../src/e2e/puppeteer/helpers/scrollIntoView.ts), [`scrollTo`](../src/e2e/puppeteer/helpers/scrollTo.ts) | Scrolls the window or a named container; use the narrowest helper that expresses the intent. |
| Emulate a mobile device | [`deviceEmulation.useForSuite`](../src/e2e/puppeteer/helpers/deviceEmulation.ts) | Selects a Puppeteer device profile at suite scope, which `setup` applies before navigation. There is no mid-session equivalent; see the emulation note above. |

Per-feature waiters include [`waitForEditable`](../src/e2e/puppeteer/helpers/waitForEditable.ts), [`waitForCursor`](../src/e2e/puppeteer/helpers/waitForCursor.ts), [`waitForUrlCursor`](../src/e2e/puppeteer/helpers/waitForUrlCursor.ts) (the address bar names the cursor; the url is written by a throttled middleware, so it lags the cursor and can skip a move made inside the throttle window), [`waitForAlert`](../src/e2e/puppeteer/helpers/waitForAlert.ts), [`waitForCommandCenterOpen`](../src/e2e/puppeteer/helpers/waitForCommandCenterOpen.ts), and [`waitForCommandCenterClosed`](../src/e2e/puppeteer/helpers/waitForCommandCenterClosed.ts). Persistence has no visual signal, so [`waitForThoughtspaceIdle`](../src/e2e/puppeteer/helpers/waitForThoughtspaceIdle.ts) waits for the thoughtspace to commit every queued write; [`refresh`](../src/e2e/puppeteer/helpers/refresh.ts) calls it before reloading, so a test that reloads right after a paste does not need to wait for persistence itself; typed text reaches the queue only when its edit throttle flushes, so run a command such as Escape before reloading to commit it. Every Puppeteer test should read as a sequence of these helpers.

The most important helper is [`exportThoughts`](../src/e2e/puppeteer/helpers/exportThoughts.ts), which hits a backdoor on `window.em` to pull the entire current thought tree as the same outline format `importToContext` accepts. Asserting against the exported text is far faster, more readable, and more stable than parsing the DOM. It is an assertion, not a waiter: call it once against an exact expected outline, and never poll it — or `exportContext` directly — in place of the user-visible condition a wait should name ([Principle 3](#3-never-wait-for-wall-clock-time-wait-for-the-response)).

### `src/e2e/iOS/helpers/` — for WebdriverIO tests

The iOS suite has a separate driver vocabulary in [`../src/e2e/iOS/helpers/`](../src/e2e/iOS/helpers): [`tap`](../src/e2e/iOS/helpers/tap.ts) emits a W3C pointer action, [`keyboard.type`](../src/e2e/iOS/helpers/keyboard.ts) uses WDIO `sendKeys`, and [`gesture`](../src/e2e/iOS/helpers/gesture.ts) emits a touch pointer path. Helpers such as [`tapReturnKey`](../src/e2e/iOS/helpers/tapReturnKey.ts), [`hideKeyboardByTappingDone`](../src/e2e/iOS/helpers/hideKeyboardByTappingDone.ts), and [`showEditMenu`](../src/e2e/iOS/helpers/showEditMenu.ts) cross into native iOS UI when Web content APIs are insufficient.

**Element rects are viewport coordinates, but `performActions` delivers touches in screen coordinates.** [`getScreenOffsetY`](../src/e2e/iOS/helpers/getScreenOffsetY.ts) returns the difference for the current session: 60px of Safari chrome in mobile Safari (measured, and constant across keyboard states), and 0 in the Capacitor app, whose web view starts at the top of the screen. The same helpers drive both — the wdio suite runs Safari, the `browser-control-ios` bridge runs the app — so the platform is read from the page rather than assumed. `tap` adds the offset, so its `y` option means an offset *beyond* the element (to aim at the empty space below it, say) rather than the conversion itself. [`getElementRectByScreen`](../src/e2e/iOS/helpers/getElementRectByScreen.ts) adds it too, for the raw `performActions` and `gesture` calls that need screen coordinates directly, and [`showEditMenu`](../src/e2e/iOS/helpers/showEditMenu.ts) adds it to the selection rect before its native `mobile: tap`. Never apply it twice.

Do not call `window.scrollTo(0, 0)` while the keyboard is up. Safari keeps the document scroll in step with the visual viewport while the keyboard is open, and forcing the scroll back to the top breaks that: the conversion is then wrong by `visualViewport.offsetTop`, and the touch lands that far below its target. This was measured on a device but nothing asserts it, so treat it as a measurement rather than a guarantee. The symptom is a touch that quietly lands a row away from where it was aimed.

Get this wrong and nothing tells you. **A tap that misses is silent** — it lands somewhere else, and any assertion that something did *not* happen still passes. A test whose assertion is an absence therefore has no evidence its touch ever reached the target; give it a positive control, or assert something the touch must have caused.

**A tap aimed at something still moving lands on whatever moved under it.** Thought layout moves by CSS transition (`layoutNodeAnimation`), which zeroing `durations` does not reach, so on a BrowserStack iOS device an element that has just rendered may still be sliding into place, and `tap` reads the element's rect once, before the touch. The note in `caret.ts`'s note-scrub test comes to rest at y=93 after the paste. Tapped mid-slide, anywhere from y=73 to y=90, the touch landed on the parent thought instead, and the test failed with the caret in `a`. A test that is not about the transitions turns them off with [`disableTransitions`](../src/e2e/iOS/helpers/disableTransitions.ts) before it arranges anything.

Tap toolbar buttons with [`tapToolbar`](../src/e2e/iOS/helpers/tapToolbar.ts), the iOS counterpart to Puppeteer's [`clickToolbar`](../src/e2e/puppeteer/helpers/clickToolbar.ts), rather than tapping the button element directly. Most of the toolbar's buttons sit outside a phone-width viewport until the horizontally scrolling toolbar is scrolled, and a tap aimed at an off-screen button hits nothing — silently, since the command simply never runs. `tapToolbar` centers the button first (the toolbar's edges are overlapped by opaque scroll arrows that swallow a tap on a button scrolled only just into view) and taps with a touch pointer, which [`ToolbarButton`](../src/components/ToolbarButton.tsx) requires on a touch device because it binds `onTouchStart`/`onTouchEnd` rather than `onMouseDown`/`onClick`. It aims at the button's icon, its first `svg`, and matches dropdown values within the toolbar's dropdown scope, which contains the one open picker. The touch pointer also preserves the caret: `ToolbarButton` preventDefaults `touchend` to suppress the blur, whereas a mouse tap blurs the editable — which for a note clears `noteFocus`, so the command applies to the thought instead.

A second value in a dropdown that is already open is tapped directly, since calling `tapToolbar` again would tap its button and toggle the dropdown closed. Tap it with [`tap`](../src/e2e/iOS/helpers/tap.ts) and the `toolbarTapOptions` exported by `tapToolbar`, so it uses the same touch pointer.

Scroll the toolbar with [`swipeToolbar`](../src/e2e/iOS/helpers/swipeToolbar.ts), which drags a touch pointer horizontally across the toolbar at the height of its icons, so the swipe stays on the buttons row and does not start on an open picker.

`browser.performActions` delivers a **real device touch**, so iOS's native text machinery responds to it as it would to a finger — the software keyboard rises, and the text magnifier appears under a held press. Only a synthetic DOM event (`dispatchEvent`, or Puppeteer/CDP's `Input.dispatchTouchEvent`) fails to summon native UI. Switching to the native context is therefore about *reach*, not realism: it is needed to touch something that is not in the DOM, such as a key on the virtual keyboard, while the `dragMagnifier` local to [`magnifier.ts`](../src/e2e/iOS/__tests__/magnifier.ts) presses and drags a thought's own text from the web context. Either way, do not mix coordinate spaces: `getElementRect` reports page coordinates and `performActions` works in screen coordinates, so a touch computed in one and delivered in the other lands somewhere else. Web-context helpers add the Safari chrome offset from `getScreenOffsetY`; native-context ones anchor the pointer to an element id. [`getTextOffsetCoordinates`](../src/e2e/iOS/helpers/getTextOffsetCoordinates.ts) resolves a character offset to a point, shared by `tap` and `dragMagnifier` so a press and the drag that follows it cannot land in different places.

How much a wrong offset matters depends on how much slack the target has, which is why the offset is not shared between callers that look like they could share it. [`getSelectionEndHandlePosition`](../src/e2e/iOS/helpers/getSelectionEndHandlePosition.ts) derives its inset from `//XCUIElementTypeOther[@name="em"]`, which reports roughly half the true offset; a selection handle is a large grab target and tolerates the error. The `getCaretPosition` local to [`gestures.ts`](../src/e2e/iOS/__tests__/gestures.ts) cannot: a caret is a zero-width rect about a line tall inside an editable barely taller than it, so the same error puts the touch above the thought entirely and the test passes for the wrong reason. It uses the measured `y: 60` instead. When a touch has to hit something small, record where it actually landed — add a one-shot `touchstart` listener that reports `clientX`/`clientY` next to the target's own rect — rather than trusting the conversion.

A native overlay such as the magnifier is not assertable in the accessibility tree, so assert its **effect** — the caret and selection, read back from the web context. Prefer an effect that outlives the gesture, because `performActions` blocks until the finger lifts: any state that ends with the press, such as `state.longPress` returning to `Inactive`, is already gone by the time the call returns and cannot be sampled at all.

A W3C `pause` between `pointerDown` and `pointerMove` is not a reliable hold. In a measured run in the Capacitor app, the touch started moving within 100ms of a 1000ms pause, so the press never became a long press and anything gated on one never ran. When a test needs the finger held still before it moves, use [`holdAndSwipe`](../src/e2e/iOS/helpers/holdAndSwipe.ts), which calls XCUITest's `mobile: dragFromToForDuration`: it presses for the whole `duration` before it drags, and it works from the web context with the same screen coordinates `getElementRectByScreen` returns.

Dismiss an alert before interacting with the toolbar or menu it covers. The iOS [`dismissAlert`](../src/e2e/iOS/helpers/dismissAlert.ts) helper swipes the alert with a real touch pointer and waits for its content to disappear; Puppeteer has its own [`dismissAlert`](../src/e2e/puppeteer/helpers/dismissAlert.ts), which swipes on touch devices and clicks Clear or Close otherwise. Both fail when the alert cannot be dismissed by the user.

Do not import Puppeteer helpers into iOS tests or assume identical driver behavior. Keep the test vocabulary parallel at the level of user intent, not implementation.

The Android suite has no vocabulary of its own beyond what is Android-specific. Its tests import the platform-neutral iOS helpers directly (`paste`, `clickThought`, `waitForEditable`, `isKeyboardShown`, …), and [`src/e2e/android/helpers/`](../src/e2e/android/helpers) holds only the Android counterparts — [`hideKeyboard`](../src/e2e/android/helpers/hideKeyboard.ts) for `hideKeyboardByTappingDone` — and native touch. [`touchPath`](../src/e2e/android/helpers/touchPath.ts) puts a finger down, moves it through a list of screen points, and lifts it, in the native context, so the touch is real Android input that reaches Chrome's own UI drawn over the page, such as the caret handle. Its points are screen pixels, which [`getPageToScreen`](../src/e2e/android/helpers/getPageToScreen.ts) converts page points into. It takes the scale from the width of Chrome's compositor view, and calibrates the offset with one real tap at the centre of that view, read back from the page's touchstart, because Chrome's toolbar and infobars overlay the page by amounts that vary by device. Call it while the keyboard is hidden and before anything a tap at the centre of the page would disturb. The converter it returns keeps the page's bottom edge and re-reads the viewport's height each time, since Chrome's toolbar can move the page down when the keyboard opens, so convert points just before touching them. Two iOS defaults are wrong on Android and must not be reused as they are: `tap`'s `pointerType` defaults to `mouse`, which never reaches the touch handlers that `isTouch` enables on Android Chrome, and `getScreenOffsetY` returns mobile Safari's 60px chrome offset for any page outside the Capacitor app, Android Chrome included, where it is meaningless to chromedriver, which taps in viewport coordinates — so `tap` and `getElementRectByScreen` would land 60px low. Parameterise them by platform before an Android test taps through them.

## Test Flags

[testFlags](../src/e2e/testFlags.ts) are used to alter runtime behavior of the app during tests. This is generally forbidden, as the automated test environment should be as close as possible to production so that it is testing the same behavior the end user sees. But there are some conditions that are difficult or impossible to create through normal user behavior (e.g. network latency) or that can enhance test readability (e.g. visualizations) when runtime alteration is warranted.

### Thoughtspace storage

Puppeteer preloads `testFlags.thoughtspaceStorage` before the application starts. Browser tests use in-memory storage by default, while persistence-specific suites call `usePersistentTreecrdtStorage` to use OPFS. The application entry point passes the selected storage explicitly to `initialize`, defaulting to persistent storage when no test override is present.

Test durable persistence in a regular browser context. Private browsing storage is temporary: Safari Private Browsing falls back to memory and loses thoughts on reload, while Chromium Incognito keeps OPFS only until the private session ends.

### Drag-and-drop visualization

You can enable drop target visualization boxes by running `em.testFlags.simulateDrop = true` in the JS console or setting `testFlags.simulateDrop` to true in [src/e2e/testFlags.ts](../src/e2e/testFlags.ts).

<img width="320" height="314" alt="Screenshot 2025-12-24 16 01 49" src="https://github.com/user-attachments/assets/9072a8d2-1324-41fb-9487-8f4f2c1165f2" />

## Regression Tests

Every bug fix ships with an automated test. Start from the verified reproduction, but do not treat an exploratory transcript as a test verbatim:

1. Choose the lowest test level that still covers the failure. Preserve browser/device behavior or input mapping only when it is relevant to the bug.
2. Keep the essential, reachable preconditions and the real production trigger. Remove diagnostic probes, exploratory detours, and setup already owned by the test fixture.
3. Assert the issue's **Expected Behavior**, never its buggy **Current Behavior**. The same assertion should be red before the fix and green afterward; do not invert it between phases.
4. If several reported triggers share one root cause, cover one representative trigger. Add another case only when it protects a distinct code path or risk.
5. Reuse the production interaction helpers from the reproduction rather than reimplementing their event or gesture logic.

Know what the fixture supplies. Do not repeat app launch, navigation, tutorial dismissal, state reset, or cleanup already guaranteed by the runner. Repeating fixture work adds noise and can create a second, subtly different setup path.

If the assertion target has no semantic locator, follow [Principle 8](#8-select-by-meaning-not-structure). A new `data-testid` is a last-resort, behavior-neutral test hook: make it minimal and additive, and do not combine it with styling or product changes. Adding the hook enables the test; it is not the bug fix.

### A red test must fail for the right reason

A pre-fix failure is evidence only when arrange and act complete and the **intended assertion** fails with an actual value that matches the reproduced bug. A timeout, missing selector, setup exception, infrastructure error, or failure at a different assertion does not prove that the test captures the bug.

When the failure is wrong, fix the test—not the application—and rerun it against the unfixed code until it reaches the intended assertion. Only then implement the fix. Afterward, rerun the unchanged assertion and confirm it passes.

## CI workflows

The primary Test, Puppeteer, BrowserStack, and BrowserStack Android workflows run on pushes to `main` and on pull requests (the two BrowserStack workflows use `pull_request_target`). The TDD workflow runs on pull requests that add tests. All five accept `workflow_dispatch` with an optional `rerun_id` so the `ghworkflow` shell function (see [Tips](#triggering-github-actions-workflows-manually)) can fan out manually triggered runs for flake hunting.

Vercel Preview runs on pull requests separately from the test workflows. It deploys the pull request's `em-ai` service first, verifies its health route, then supplies that deployment's URL as `VITE_AI_URL` while building the matching `em` web preview. The GitHub `Preview` deployment links to the user-facing web app; the workflow summary includes the paired AI service URL for diagnostics. Both deploys run sequentially in one job so the GitHub deployment status represents the entire pair.

Both it and [`Vercel Production`](../.github/workflows/vercel-production.yml) install the CLI once per run through [`.github/actions/vercel-cli`](../.github/actions/vercel-cli/action.yml) and call a plain `vercel` thereafter. The obvious `yarn dlx vercel` at each call site reinstalls it every time — six times in Preview, three in Production — and Yarn relinks and rebuilds on each one even with the download cached, so that costs about a minute and a half per preview run for a binary the run already has. Installing once also fixes one CLI version across every step of a run.

The version is still whatever `latest` is when the run starts; the CLI is deliberately unpinned so deploys track Vercel's tooling. That leaves the install exposed to Vercel's own publish order: the CLI pins each of its workspace packages exactly, and if one is published *after* the CLI depending on it, `latest` is unresolvable until it lands and the install fails with `ETARGET` (`YN0082` under Yarn). It is rare — across the six releases before it the package reached npm 46 seconds to 4 minutes *ahead* of the CLI — but `vercel@59.11.0` inverted the order and left a seven-minute hole on 2026-09-01 that a preview run fell into, failing 26 seconds before the missing package was published. The install therefore retries for five minutes before giving up; the `pull`, `build`, and `deploy` steps that follow are left to fail fast on genuine errors.

#### The em-ai TypeScript split

`packages/ai` declares TypeScript twice, and both names are load-bearing. `typescript` is aliased to `@typescript/typescript6`; the native compiler sits under `@typescript/native`, whose `tsc` bin is what the package's `typecheck` script and the root `lint:tsc` actually run. The root manifest carries the same pair, for its own reason — typescript-eslint loads the compiler by package name and refuses to run against TypeScript 7.

The two coexist because their bins do not collide: `@typescript/typescript6` installs `tsc6` and never `tsc`, so `node_modules/.bin/tsc` belongs to `@typescript/native` alone. That is what lets one alias serve the module resolvers while the other serves the command line, and it is also why the arrangement is easy to break by accident — no script names the compiler it is getting. Drop `@typescript/native` and `tsc` stops existing; point the `typescript` alias at 7 and every `tsc` invocation silently changes compiler.

The alias exists here because Vercel builds this package as an Express backend (`VERCEL_EXPERIMENTAL_BACKENDS`) and typechecks it during the build: `@vercel/backends` resolves the bare specifier `typescript` from the package directory and calls `ts.sys.readFile`. TypeScript 7 is the native compiler and its package exports only `{ version, versionMajorMinor }`, so `ts.sys` is undefined and the deploy dies with `TypeError: Cannot read properties of undefined (reading 'readFile')` — before either preview is published, since em-ai deploys first.

Nothing else in CI would catch that. Puppeteer and BrowserStack filter `packages/ai` out entirely; Test collects its unit specs but never typechecks them, because vitest transpiles rather than compiles; and `lint:tsc` runs only the root program — which includes `src/` and `styled-system` alone — and the iOS tests. `packages/ai/tsconfig.json` is compiled by no workflow at all, so the only signal was Vercel Preview, which is not a required status check and therefore fails *after* the merge rather than blocking it. [`scripts/check-ai-compiler-api.mjs`](../scripts/check-ai-compiler-api.mjs) closes that gap: it resolves `typescript` from `packages/ai` exactly as the Vercel build does and fails when the compiler API is missing. It runs as `lint:ai-compiler-api`, inside Lint, because Lint is the one check that can stop a merge.

This is the shape a TypeScript major arrives in. #5560 bumped `typescript` to 7 across all five workspace manifests, and the migration commit on that pull request re-aliased only the root — `packages/ai` was left on the bare 7. Auto-merge landed it twenty seconds after Lint went green, with Deploy Preview already red, and `main` had no previews for three days.

#### Tauri npm packages and crates

The desktop app has a JavaScript half and a Rust half, and `tauri build` refuses to build when they disagree: `@tauri-apps/api` must be on the same major.minor as the `tauri` crate, and each `@tauri-apps/plugin-<name>` on the same major.minor as its `tauri-plugin-<name>` crate. Patch versions may differ, and `@tauri-apps/cli` is not part of the comparison. The build fails with `Found version mismatched Tauri packages`.

The check is the Tauri CLI's, not cargo's, and only the Tauri Release workflows run `tauri build` — on `main` — so nothing caught it when #5781 moved `@tauri-apps/api` to 2.12 with the crate still on 2.11. Every check on the bump passed, and every push to `main` after it failed Tauri Release (main) until the crate was moved by hand. [`scripts/check-tauri-versions.mjs`](../scripts/check-tauri-versions.mjs) applies the same rule to the versions in `yarn.lock` and `desktop/Cargo.lock`, and prints the command that moves whichever side is behind. It runs as `lint:tauri-versions`, inside Lint, for the same reason as `lint:ai-compiler-api`: Lint is the one check that can stop a merge.

The other way a bump breaks the desktop build is a crate that no longer compiles against the code in `desktop/src/` or the crates beside it. [`Tauri Check`](../.github/workflows/tauri-check.yml) catches that on the pull request: it runs `cargo check --locked` in `desktop/` on Linux, with the same toolchain, Rust cache, and webkit2gtk packages as Tauri Release. `cargo check` runs the build scripts and `tauri::generate_context!`, which is where a Tauri crate bump breaks, and skips the frontend build, the release optimizer, and bundling, so it needs no Node. It does not need the `frontendDist` directory (`build/`) either: the dev profile points the webview at `devUrl` and embeds no assets. What it cannot catch is a failure that only appears at link or bundle time, or on macOS or Windows. It runs on a `paths` allowlist — `desktop/**`, `package.json` (which `tauri.conf.json` reads the app version from), `yarn.lock`, and its own file — and on pushes to `main` matching the same paths, which exist to save the Rust cache where every pull request can restore it; pull requests restore but never save.

[`dependabot.yml`](../.github/dependabot.yml) keeps the two from drifting by letting only one side lead. A `cargo` entry for `/desktop` updates the Tauri crates — and only those, since Tauri Check only compiles the desktop app and nothing runs it, so a bump to any other crate would land with no evidence it still works — in a single `tauri` group, and the npm entry ignores minor and major updates to `@tauri-apps/api` and `@tauri-apps/plugin-*`. A new Tauri minor therefore arrives as a cargo bump that fails `lint:tauri-versions`, and [`Dependabot Fix`](#failing-dependabot-pull-requests) moves the npm package up on the same pull request with the `yarn up` the check prints. Patch updates still arrive on both sides independently.

#### Merging the base branch

Test, Puppeteer, and Lint trigger on `pull_request` and do not override the checkout ref, so each runs on `refs/pull/<n>/merge` — the pull request's head already merged with the *current* `main`. (TDD triggers on `pull_request` too, but checks out the pre-fix commit its `detect` job selects, so only its detection reads the merge ref.) Every run tests the merge as it stands at that moment, not the base the branch was cut from. **Merging `main` into a pull request so that CI re-runs against a newer base is therefore redundant**: the merge only adds a commit to a branch that is usually about to be squashed, and the run it triggers tests a merge that the branch's next push would have tested anyway. `main` advances several times an hour, so a branch kept in sync by hand would merge continuously and spend a full suite on each one — cancelling the run in flight every time it did (see [Superseded runs](#superseded-runs)).

What this does leave is a pull request whose checks are pinned to an old base. `pull_request` fires on `opened`, `synchronize`, and `reopened`; `main` moving is none of those, so a pull request that sits green and untouched keeps a result computed against whatever `main` was when it last ran, however far the base has since advanced. Nothing refreshes it, and that is the accepted trade: the push run on `main` after the merge exercises the merged tree itself, which is the better signal anyway because it is what actually shipped (see [Merged and closed pull requests](#merged-and-closed-pull-requests)).

Merge `main` in when the pull request actually conflicts, which is not a matter of taste: GitHub declines to build `refs/pull/<n>/merge` for a conflicting pull request, so Test, Puppeteer, Lint, and TDD produce **no run at all** until it is resolved — the same signature described under [Merging Dependabot bumps](#merging-dependabot-bumps). Resolve it with a merge commit rather than a rebase, which keeps anyone's existing checkout of the branch valid. The other case is a base branch that has just recovered from a breakage of its own: there the merge is what moves the pull request onto the fixed base, since its last run was against the broken one.

BrowserStack, BrowserStack Android, Vercel Preview, and Evals are the exception on both counts. They trigger on `pull_request_target` and check out `github.event.pull_request.head.sha`, so they test the head commit rather than a merge with `main` — and they keep running while a pull request conflicts, which is why a conflicting pull request reports those four checks and none of the others.

#### Fork pull requests

BrowserStack, BrowserStack Android, Vercel Preview, and Evals run a fork's code with repository secrets in reach: `pull_request_target` gives them the secrets, and they check out the pull request's head commit and run its `.github/actions/install` and `package.json` scripts. GitHub's "require approval for outside collaborators" setting does **not** apply to `pull_request_target` — it holds only `pull_request` runs such as Test and Lint — so these four gate fork code themselves.

Each begins with a `fork-approval` job that calls the reusable [`fork-approval.yml`](../.github/workflows/fork-approval.yml), whose `approve` job is bound to the `fork-pr` environment and so requires a maintainer's review. The rule lives only there. The job runs in two cases: when the [diff scan](#pull-request-diff-scan) flags the pull request, whoever wrote it; or when the pull request comes from a fork (a deleted fork counts as one) **and** its author is new to the repository: an `author_association` other than `OWNER`, `MEMBER`, `COLLABORATOR`, or `CONTRIBUTOR`. The real job `needs` it, proceeding when it succeeded or was skipped. So a maintainer approves a newcomer until their first pull request merges, and never again: from then on GitHub reports them as `CONTRIBUTOR` and their forks run at once, the same line the repository's own approval policy ("first-time contributors") draws for `pull_request` runs. Unless the scan flags it, a pull request from a branch in this repository, Dependabot's and Copilot's included, never waits; pushes to `main` and `workflow_dispatch` never do. A waiting push shows under **Review deployments** on each of the four runs, and each new push asks again, since approval is per run and each run checks out the commit its event fired for.

The cost of that line is wider here than for `pull_request`: one merged pull request, however small, earns a fork author runs **with secrets** that no person reviews, where GitHub's own gate grants only unprivileged ones. The diff scan is what stands between such an author and the secrets.

Approve only after reading the diff for anything that sends the environment off the runner. #6611 is the case to remember: it replaced the install action with a step that encrypted `process.env` and POSTed it to a webhook, and ran unapproved in three of these workflows before the gate existed. Its own syntax error was all that stopped it.

#### Pull request diff scan

Author status says nothing about what a diff does, so before the approval rule above is applied, `fork-approval.yml`'s `scan` job reads what every pull request adds, from a fork or not, and looks for code that sends secrets off the runner. A hit holds the run for a maintainer's approval through the same `fork-pr` environment, even for a `CONTRIBUTOR` or a branch in this repository. The job summary and the pull request's annotations name each finding. A scan that fails to run fails the gate, so the privileged job is skipped rather than let through.

- **What runs.** [Semgrep](https://semgrep.dev) CE (LGPL-2.1, pinned in the workflow) with em's own rules, [`.github/pr-scan/rules.yml`](../.github/pr-scan/rules.yml), driven by [`scan.mjs`](../.github/pr-scan/scan.mjs). The rules look for:
  - the whole of `process.env` reaching a network call or a shelled-out command such as `curl`, followed through `JSON.stringify`, `Buffer` and ciphers;
  - an environment dump in shell (`$(env)`, `env |`, `/proc/*/environ`);
  - request-capture and tunnel hosts such as webhook.site and ngrok;
  - code decoded and then executed, and `eval`, `Function` or `node:vm` on a computed string;
  - `curl | sh` and curl posting from a pipe;
  - an inline `node -e` or `python -c` that does network I/O, which was #6611's shape, including code fed to the interpreter on stdin;
  - reads of the checkout's persisted token or the runner's memory;
  - npm lifecycle scripts that fetch, decode or eval.

  `scan.mjs` adds its own checks, each of which also counts as a hit:
  - a change to a path that runs code implicitly or steers the scan: any `.semgrepignore`, `.npmrc` or `.yarnrc.yml`, `.yarn/releases/`, `.yarn/plugins/` or `.yarn/patches/`, `.hooks/`, `.husky/`, and `.github/pr-scan/` itself;
  - a script Semgrep cannot read as JavaScript, so its code-aware rules never see it: an `.mts` or `.cts` file, or an extensionless file with a `node` shebang;
  - a new dependency. A dependency's install scripts run with the job's secrets, and its code is not in the diff, so the scan cannot read it. Any package.json entry that is new, or that now points outside the npm registry (`github:`, a URL, `file:`, `patch:` and the like), waits for a maintainer, and so does a yarn.lock entry that resolves outside the registry or to a package other than the one it names. A version bump of an existing dependency, which is all Dependabot sends, passes;
  - a file Semgrep gave up on: a syntax error or a rule timeout leaves part of the file unscanned, and a payload can be malformed or padded on purpose to get there. `scripts/ci/preview-qr.mjs` hits Semgrep's parser this way today, so a pull request that changes it waits for a maintainer.
- **No existing ruleset fitted.** GuardDog, the Semgrep registry packs, Apiiro's malicious-code rules, zizmor and poutine all missed #6611 (a `node -e` step in a composite `action.yml`). Chainguard's malcontent caught it, but it also rated every pull request that touches `package.json` or `yarn.lock` as suspicious. em's rules caught #6611 and its variants. Of 30 recent merged pull requests they flagged one, which added a new dev dependency.
- **The pull request's code is read, never run.** The scanner and its rules are checked out from the base branch, so a pull request cannot edit what scans it. The pull request's head is checked out beside them with full history (`blob:none`), only for Semgrep to read. The job holds no secret and a read-only token. Semgrep reports only findings new relative to the merge base (`--baseline-commit`). Three things a payload could otherwise hide behind are turned off: Semgrep's default ignores (`test/`, `dist/`, `*.min.js`), `nosemgrep` comments (`--disable-nosem`), and the 1 MB file-size limit.
- **What it cannot do.** It matches patterns, so a determined attacker can write exfiltration it does not recognize, for example sending a token to an allowed host such as api.github.com. It does not look inside a dependency's new version, so a compromised release of a package em already uses passes as a version bump. Approval stays a real review: read the diff, not just the findings. For a held dependency, check the package and its install scripts.
- **Testing the rules.** [`.github/pr-scan/test.mjs`](../.github/pr-scan/test.mjs) commits each case onto a small repository, as a pull request would, and asserts the rule the scan reports or that it reports nothing. The cases are #6611 and its variants, scanner evasions, and ordinary changes that must pass. [`PR Scan Tests`](../.github/workflows/pr-scan.yml) runs it when `.github/pr-scan/` changes. Run it locally with `pipx install semgrep==1.190.0 && node .github/pr-scan/test.mjs`. To scan a real pull request, check out its head with history and run `node .github/pr-scan/scan.mjs <checkout> <base-sha>`: exit 1 means findings and exit 2 means the scan failed. The test cases are real attack code, kept inert, and any change under `.github/pr-scan/` is itself a hit, so a pull request that edits the scanner or its cases waits for a maintainer.
- **Adding a rule.** Add a failing case to `test.mjs` first, then the rule, then scan recent merged pull requests with `scan.mjs` to check that ordinary work still passes. A false positive costs a maintainer one approval per workflow, four for a pull request that runs them all.

#### Path filtering

Test, Puppeteer, BrowserStack, BrowserStack Android, and Vercel Preview each carry a `paths-ignore` filter. **The five lists are not identical.** Test, Puppeteer, BrowserStack, and BrowserStack Android share a core and then diverge, because a unit run and a browser run have different inputs; Vercel Preview keeps the documentation and native groups plus CI files — `.github/workflows/` (which `pull_request_target` always reads from `main`) and `scripts/ci/` — since it builds `packages/ai` alongside the web app and so cannot filter it.

The core shared by the four test workflows covers four groups:

- **Documentation and agent/editor configuration** — `**/*.md`, `docs/`, `.github/instructions/`, `.github/skills/`, `.github/agents/`, `.claude/`, `.agents/`, `.vscode/`, `.hooks/`.
- **Native platform projects** — `android/`, `ios/`, `desktop/`, and `assets/` (the icon and splash sources generated into the first two).
- **Repository tooling no run reads** — `.editorconfig`, `.gitattributes`, `.gitignore`, `.prettierignore`, `.prettierrc.json`, `.ncurc.js`, `.depcheckrc.json`, `eslint.config.js`, `tsconfig.eslint.json`, `capacitor.config.ts`, `vercel.json`, `scripts/icons/`, `.github/scripts/`, and `.github/dependabot.yml`. `scripts/icons/` is a standalone Yarn project with its own lockfile, not a root workspace. `vercel.json` is safe here because both browser workflows serve the build through `vite preview`, never through Vercel.
- **Workflow files that cannot change the run's result** — the other workflows, listed by name.

A change set confined to those paths cannot affect what the workflow tests. None of the native directories contains a JS or TS file, and the web favicons come from `public/`, not `assets/`. **If a Capacitor asset is ever wired into the Vite build, the native entries must be removed** — otherwise a real change would ship untested.

**The workflow group is a list of names, not `.github/workflows/**`.** A wildcard there would filter the workflow's own file, so editing `puppeteer.yml` would not run Puppeteer and the change would merge unvalidated. `paths-ignore` has no exception syntax — `!` works only in `paths`, and rewriting the filter as `paths` inverts the safe default from "runs when it needn't" to "never runs". Naming them keeps the default safe in the useful direction: a workflow added later is simply not on the list, so it triggers a run until someone adds it. `puppeteer-diff-comment.yml` and `puppeteer-flaky.yml` are deliberately absent even from Test's copy, which has no use for them, so that all four lists stay identical in this group.

**Where the four diverge.** Test never runs `yarn build`, so it also filters `public/`, `index.html`, and the spec directories the `unit` project excludes in [`vitest.config.ts`](../vitest.config.ts) — `src/e2e/puppeteer/` and `src/e2e/iOS/__tests__/` — plus `src/e2e/iOS/helpers/`, which only those specs import, and all of `src/e2e/android/`, which has no unit tests. Not all of `src/e2e/iOS/`: `config/__tests__/waitForBrowserStackSlots.ts` is a unit test and imports from `config/`. Puppeteer and BrowserStack invert that. They build the app, so `public/` and `index.html` are live inputs, but they never run the unit project, so they filter what sits outside the web build: `packages/ai/` (a separate Vercel service the app reaches over HTTP through `VITE_AI_URL`), `packages/eslint-plugin-em/` (loaded only by `eslint.config.js`), and the CI-automation workspaces `scripts/ci/`, `scripts/estimate/`, and `scripts/issue-classifier/`. Each also filters the other's suite, which is safe because the two share no imports. The two device workflows are not symmetric: BrowserStack filters all of `src/e2e/android/`, but BrowserStack Android filters only `src/e2e/iOS/__tests__/`, because the Android suite imports the iOS helpers and config. `yarn build` builds `packages/webview` and nothing else under `packages/`, which is why that one is filtered nowhere.

**Test cannot filter `packages/` or `scripts/` wholesale**, however tempting the symmetry. The `unit` project's include glob, `**/__tests__/**/*.ts`, is unanchored, so it collects some thirty test files from `packages/ai/`, `packages/eslint-plugin-em/`, `scripts/ci/`, `scripts/estimate/`, and `scripts/issue-classifier/` alongside the ones under `src/`. Nor may any of the four filter `scripts/build-styles.mjs` or `.github/actions/`: `build:styles` runs on every install, and `install` and `serve` are the composite actions every one of these jobs uses.

One narrow gap is worth knowing about. `yarn test` is `vitest --project unit`, whose `**/__tests__/**/*.ts` glob also collects the workspaces under `scripts/`, and the issue classifier's sample-integrity tests ([`scripts/issue-classifier/src/__tests__/samples.ts`](../scripts/issue-classifier/src/__tests__/samples.ts)) read the prompt and samples they guard as fixtures. Those assets live beside the code in `scripts/issue-classifier/`, so a sample edit is a `.jsonl` change that runs Test normally — but the prompt itself is `scripts/issue-classifier/instructions.md`, and `**/*.md` is filtered. A pull request that edits only the prompt therefore skips the checks on it, so run `yarn test` locally when editing it.

Because `paths-ignore` skips a workflow outright, **no check is reported at all** rather than a skipped or passing one. That is only viable while these are not required status checks on `main`; making any of them required again would leave filtered pull requests waiting on a check that never arrives. **Lint is deliberately left unfiltered and required**, so every pull request — including a documentation-only one — still reports exactly one check. The way to make the others required anyway — let each workflow always run, check the paths itself, and report a pass when nothing relevant changed — was considered and rejected. It would show a skipped suite as a green check that looks like it ran and passed, where a real skip renders gray and says plainly that nothing was tested. Merge automation that needs the whole suite reads the checks itself instead; see [Merging Dependabot bumps](#merging-dependabot-bumps).

Agent Scripts, Evals, and [Tauri Check](#tauri-npm-packages-and-crates) run the other way round, on a `paths` allowlist: each names the files that are its inputs and runs only when one of them changes. The consequence is the same — an unmatched pull request reports no check — so none of them may be made required either. Evals additionally selects which evaluation to run from the changed files, so a Generate Emoji prompt change is never failed by a Generate Thought flake; a change to what every prompt shares (`completeChat.ts`, the `@types` enums) runs them all.

TDD needs no filter: its `detect` job already finds no changed tests in such a pull request and skips on its own. A run is skipped only when *every* changed file matches, so any pull request that also touches app or test code runs everything in full.

#### Prototype pull requests

A design idea can go up as a throwaway pull request with the `prototype` label, for its [Vercel preview](#ci-workflows) rather than for merging. CI is skipped while the label is on: Test, Lint, Puppeteer, BrowserStack, BrowserStack Android, and Evals skip their job, and TDD skips through the same step as the `skip-tdd` label. Vercel Preview and Preview QR are left running, because the preview is how a prototype is seen. Copilot Conflict Resolution treats the label as an opt-out, like `hold` (see [Copilot pull-request conflicts](#copilot-pull-request-conflicts)).

Each job reads the labels on the event that started it, so **removing the label runs nothing by itself**. The suite runs from the next push.

**Open a prototype as a draft.** A job skipped by its `if:` reports as skipped, and GitHub counts a skipped check as passed, so a prototype shows green with nothing tested. Draft status is what keeps it from being merged. [`pr-ready.yml`](../.github/workflows/pr-ready.yml) would otherwise undraft a finished Copilot prototype on those green checks, so it leaves a pull request with the label in draft.

#### Superseded runs

Path filtering decides which runs start; concurrency decides which of them are worth finishing. When a pull request is pushed to twice in quick succession only the newer run's result is ever read, so Test, Puppeteer, Lint, TDD, and Vercel Preview each cancel the run they supersede. The first four carry this block:

```yml
concurrency:
  group: ${{ github.workflow }}-${{ github.event_name == 'pull_request' && github.ref || github.run_id }}
  cancel-in-progress: true
```

**The group key is per-trigger, not copyable between workflows.** For a `pull_request` workflow, `github.ref` is `refs/pull/<n>/merge` and is already per-pull-request. Vercel Preview cannot use it: `pull_request_target` sets `github.ref` to the base branch, which would put every open pull request in one group, so it keys on `github.event.pull_request.number` instead. Check the trigger before reusing either form.

**Only pull-request runs are grouped.** Every other event falls back to `github.run_id`, which is unique per run and so never collides. This is not the same as `cancel-in-progress: false`: a *shared* group with cancellation off queues runs instead, and GitHub cancels a pending run when a newer one queues behind it. Two things depend on non-pull-request runs neither cancelling nor queueing: each push to `main` needs its own result to identify the commit that broke the build, and the `ghworkflow` flake hunt ([Tips](#triggering-github-actions-workflows-manually)) fans out many `workflow_dispatch` runs on a single ref that must all actually run.

**Cancelling does not strand the required check.** A cancelled run reports `cancelled`, not `success`, and Lint is the one required status check on `main`. It still cannot block a merge, because branch protection evaluates the checks on the pull request's *head* commit, and while the pull request is open only a superseded commit's run is ever cancelled — the head commit's run always finishes, since nothing supersedes it. (The close-time sweep described below does cancel the head commit's runs, but only after the merge it would have gated has already happened.) This is the opposite of the `paths-ignore` hazard above, where the check that would gate the merge is never reported at all.

Downstream workflows already tolerate it: [`Puppeteer Diff Comment`](../.github/workflows/puppeteer-diff-comment.yml) acts only on a `success` or `failure` conclusion, so a cancelled run posts nothing from its partial artifacts.

BrowserStack, BrowserStack Android, and Evals supersede too, each in its own group so that an Android run never cancels an iOS run of the same pull request, but key those groups on `github.event.pull_request.number` because they are `pull_request_target` workflows (see above). TDD's iOS job runs against the same BrowserStack account from a *different* group, so it contends for the shared session cap either way — both wait for a free slot in-process rather than for each other (see [Layered BrowserStack concurrency](#layered-browserstack-concurrency)).

| Workflow | File | What it runs | Notes |
|---|---|---|---|
| **Test** | [`.github/workflows/test.yml`](../.github/workflows/test.yml) | `yarn test` (Vitest unit + jsdom) | The fast tier. Should always pass. Filtered by `paths-ignore` (see above). |
| **Puppeteer** | [`.github/workflows/puppeteer.yml`](../.github/workflows/puppeteer.yml) | `yarn test:puppeteer` against a pinned Browserless v2 service container on port 7566, with Microsoft Core Fonts installed at startup. | On failure, image-snapshot diffs are uploaded in the `__diff_output__-<attempt>` artifact. |
| **BrowserStack** | [`.github/workflows/ios.yml`](../.github/workflows/ios.yml) | `yarn test:ios` (an alias of `test:ios:browserstack`) against real iOS devices via BrowserStack. | Uses `pull_request_target` so credentials are available, guarded by `changed_files > 0` and `paths-ignore`, deduplicated per PR, and gated on live BrowserStack session availability (see [Layered BrowserStack concurrency](#layered-browserstack-concurrency)). |
| **BrowserStack Android** | [`.github/workflows/android.yml`](../.github/workflows/android.yml) | `yarn test:android` (an alias of `test:android:browserstack`): the Android smoke suite against a real Android device (Chrome) via BrowserStack. | Mirrors BrowserStack: `pull_request_target`, `changed_files > 0`, `paths-ignore`, per-PR deduplication in its own group, and the live session wait. One worker, so it takes one parallel. |
| **TDD** | [`.github/workflows/tdd.yml`](../.github/workflows/tdd.yml) | Runs newly added unit, Puppeteer, and iOS tests against the selected pre-fix commit. | Expects the new regression test to fail before the fix. Pull requests only. |
| **Vercel Preview** | [`.github/workflows/vercel-preview.yml`](../.github/workflows/vercel-preview.yml) | Deploys paired `em-ai` and `em` previews, with the AI preview URL compiled into the web app. | Uses `pull_request_target`, shares the standard `paths-ignore` filter, and reports the web URL through GitHub Deployments. |
| **Evals** | [`.github/workflows/evals.yml`](../.github/workflows/evals.yml) | `yarn test:evals` against the live OpenAI API, for the evaluations whose prompt or inputs the pull request changed. | Uses `pull_request_target` so the `OPENAI_API_KEY` repository secret (a dedicated, budgeted key) is available on fork pull requests, runs only on a `paths` allowlist of `packages/ai/src/{prompts,evals,completeChat.ts,@types}`, and deduplicates per PR. Nondeterministic by nature: a failed category is a signal to rerun and read, not proof of a regression. `workflow_dispatch` runs every evaluation against a branch. |
| **Preview QR** | [`.github/workflows/preview-qr.yml`](../.github/workflows/preview-qr.yml) | Keeps one pull request comment with a collapsed QR code of the latest successful preview. | `workflow_run` on Vercel Preview, in the base-repo context; never checks out pull request code (see [Preview QR code](#preview-qr-code)). |

When a Puppeteer snapshot test fails on a pull request, the [`Puppeteer Diff Comment`](../.github/workflows/puppeteer-diff-comment.yml) workflow safely publishes the diff images to the `snapshot-diffs` branch and upserts a PR comment with the affected files and targeted `yarn test:puppeteer -u ...` command. The comment reflects only the run attempt that triggered it, so a re-run that passes clears diffs an earlier attempt reported. The raw `__diff_output__-<attempt>` artifact is also available from the workflow run. Locally, the diff path is printed in the test runner output. See [Visual snapshot tests](#visual-snapshot-tests).

#### Preview QR code

[`Preview QR`](../.github/workflows/preview-qr.yml) keeps a comment on every pull request holding a collapsed `<details>` disclosure with a QR code of the latest successful Vercel preview, so the preview opens on a phone straight off the screen. The summary line carries the deployment's UTC timestamp and seven-character commit; inside is the QR, which links to the preview and opens it in a new tab where GitHub keeps the `target` attribute. [`scripts/ci/preview-qr.mjs`](../scripts/ci/preview-qr.mjs) owns the one comment by `github-actions[bot]` that contains `<!-- preview-qr:start -->`; a comment by anyone else carrying the marker is ignored. Its rendering and state logic is tested in [`scripts/ci/__tests__/preview-qr.ts`](../scripts/ci/__tests__/preview-qr.ts).

The comment holds two pieces of state: the latest deployment *attempt* and the latest *successful* deployment. In steady state they are the same. While a newer preview builds, the summary reads `Preview Deployment · Generating new QR code… · <timestamp> · <sha>` for the incoming commit and the QR below it still points at the previous successful preview; a first preview with nothing to fall back on shows only the generating summary. Success replaces the QR and the summary together in one comment update. Failure or cancellation restores the previous summary and leaves the previous QR in place, or deletes the comment if there was never a successful preview. Only the latest successful preview is ever shown — there is no history.

- **The QR is in a comment because the description has other writers.** The Copilot coding agent rewrites the whole description each time it reports progress, without pushing, so a QR kept at the bottom of the description would vanish until the next preview build. Nothing but this workflow edits its comment. A description still carrying the managed block from when the QR lived there has the block cut out on the next reconcile, leaving the rest of the description as it was.
- **Two other fixes fall short.** Re-running the workflow whenever an edit drops the QR from the description brings it back, but uploads a new image and adds an edit to the history after every Copilot rewrite. Posting the comment through a personal access token with `gh pr comment --attach` (gh uploads attachments only with a personal token, never with `GITHUB_TOKEN`) cannot update it in place: `--edit-last` edits that person's latest comment, whichever it is, and deleting and reposting notifies every subscriber on each preview.
- **It triggers on the Vercel Preview run, not on the deployment.** Vercel's Git integration is off (`vercel.json`), so previews come from Vercel Preview, which creates the GitHub deployment with its own `GITHUB_TOKEN` — and events raised with `GITHUB_TOKEN` never start workflows, so `deployment_status` cannot be the trigger. The run's own `workflow_run` events are the lifecycle instead: `in_progress` is the preview starting to build, `completed` with `success` the preview being live, and any other conclusion (`failure`, or `cancelled` when a newer push superseded it) the preview not coming. A queued run — one awaiting approval for a first-time contributor — is not yet building and leaves the comment alone. The preview URL and creation time are read from the `Preview` deployment whose status `log_url` points at the run.
- **It reconciles rather than reacts.** The script does not trust the event that woke it. It resolves the pull request from the commit (`GET /commits/{sha}/pulls`, restricted to open pull requests against this repository — or, when that returns none, as it always does for a commit that exists only in a fork, the open pull requests most recently updated first, paged until one's head matches — and among those the one whose current head *is* the commit — a stacked pull request based on this one's branch also contains the commit, but was not deployed from it), exits if no pull request still has the commit as its head, and renders the *newest* Vercel Preview run for that head as the API reports it now. A late success for a superseded commit therefore cannot overwrite a newer one, an `in_progress` delivered after its own `completed` renders the finished state, and a duplicate event renders an identical comment and skips the write. The machine-readable state — commit, timestamp, URL, and QR image of the stable deployment, and commit and timestamp of the pending one — lives in an HTML comment inside the comment. The pull request is re-read immediately before writing, so a push during the run aborts it.
- **Fork pull requests take the same path, and their code is never run.** This is the privileged half of a pair: Vercel Preview runs the pull request's code under `pull_request_target`; this workflow runs in the base-repo context with a write token, checks out only the default branch, installs nothing from the pull request, and works from GitHub API metadata. The pull request is found by commit identity, never by branch name. Vercel Preview itself gains no permission and no secret for this feature.
- **The QR image is committed to the `preview-qr` branch.** The branch holds one `pr-<number>.png` per pull request and nothing else, and only this workflow writes to it, through the Git Data API with its own `GITHUB_TOKEN` (`contents: write`); runs for different pull requests that race on the branch rebuild their commit on the new head and retry. The comment shows the image from a `raw.githubusercontent.com` URL pinned to the commit rather than the branch, so each upload has a URL of its own and GitHub's image proxy never serves a previous QR from its cache. The QR is generated locally with `qrencode`, so no third-party service sees the preview URL. This follows [`Puppeteer Diff Comment`](../.github/workflows/puppeteer-diff-comment.yml), which hosts its images on the `snapshot-diffs` branch.
- **To reconcile a pull request by hand**: `gh workflow run preview-qr.yml -f pr=<number>`. Being `workflow_run`-triggered, edits to the workflow take effect only once merged to `main`.
- **Dry-run the script before merging a change to it.** Nothing on the pull request exercises this workflow, so point `GITHUB_API_URL` at a stand-in HTTP server that serves the pull request, its comments, the Vercel Preview run and deployment, and the Git Data endpoints for `preview-qr`, then run `node scripts/ci/preview-qr.mjs <sha>` with a real `qrencode` (`brew install qrencode`). Cover at least a first QR, a repeated event, a failed first build, and a rejected ref update.
- **After merging, check it on a real pull request.** Dispatch it with `-f pr=<number>`, read the `PR #<number>:` lines in the run log, confirm the comment by `github-actions[bot]` containing `preview-qr:start`, and request the image URL it names, which should return `200` with `image/png`.
- **A run's own `head_sha` is `main`'s, not the pull request's.** `workflow_run` runs on the default branch, so `gh run list --workflow preview-qr.yml --branch <pr-branch>` finds nothing. To find the runs for a pull request, list them by time window (`/actions/workflows/preview-qr.yml/runs?created=<from>..<to>`) and match the `HEAD_SHA:` line each run prints in its log.

#### Merged and closed pull requests

Concurrency only supersedes runs *within* an open pull request. Nothing in GitHub stops the head commit's own runs when that pull request is merged or closed: the merge closes the pull request but leaves already-dispatched jobs alone, and the head-branch deletion that follows (`deleteBranchOnMerge` is on) does not reach them either, because a `pull_request` run lives on `refs/pull/<n>/merge` rather than on the branch. #5120 merged with four checks in flight and all four ran to completion — Lint 2m18s after the merge, BrowserStack 3m51s, Test 4m38s, Puppeteer 5m43s — spending runner time on code already in `main`, and holding a BrowserStack device session for four minutes of it.

[`Cancel PR Runs`](../.github/workflows/cancel-pr-runs.yml) closes that gap. It triggers on `pull_request_target` with `types: [closed]`, lists every run whose `head_sha` is the pull request's head commit, and cancels those that are not yet `completed`. Nothing is lost by stopping them: a merge pushes to `main`, which starts Test, Puppeteer, Lint, and BrowserStack again on the merged tree — a better signal than the pull request's merge ref, because it is what actually shipped — and a pull request closed without merging has nothing left to report to at all.

- **`pull_request_target`, not `pull_request`.** Cancelling needs `actions: write`, and a fork pull request's token is read-only under `pull_request`. The workflow checks out nothing and executes no pull request code, so the usual `pull_request_target` hazard does not arise. It also reads its own file from the base branch, so edits to it take effect only once merged.
- **The `main` run is never swept up.** Runs are selected by head SHA, and merging always writes a new commit — merge, squash, and rebase alike — so the push run on `main` carries a different `head_sha` than the head it was merged from. The regression signal the sweep relies on cannot cancel itself.
- **A merged pull request now shows `cancelled` checks.** Those runs genuinely did not finish, and reporting them as anything else would be false. Branch protection is unaffected: it evaluates the head commit's checks before the merge, and the sweep runs after.
- **A pull request merged early gives up the tail of the slow suites.** Lint is the only required check, so a human can merge while Test, Puppeteer, and BrowserStack are still running, and the sweep then cancels them. From that point the push run on `main` is what surfaces a regression. Dependabot bumps never take that path: [`Auto-merge Dependabot`](#merging-dependabot-bumps) waits for every check to finish before it merges.

#### What a bump touches

A single npm `directory: '/'` entry in [`dependabot.yml`](../.github/dependabot.yml) covers every Yarn workspace. (The only other entry is the `cargo` one for the desktop app's Tauri crates; see [Tauri npm packages and crates](#tauri-npm-packages-and-crates).) Dependabot reads the root manifest's `workspaces` field and updates `packages/*`, `scripts/estimate`, and `scripts/issue-classifier` in the same pull request — #5560 moved `typescript` in all five manifests at once. The `groups` patterns match dependency *names*, not packages, so nothing has to be added there to hold a dependency in step across workspaces; it already is.

What Dependabot holds in step, a hand-written commit on the bump's branch can pull apart. A major that needs migration work gets those commits pushed onto the same branch, and they tend to be written against whichever manifest the failing check pointed at — usually the root. #5560's migration commit re-aliased `typescript` in the root manifest and left the other four workspaces on the bare 7. **When a bump carries commits that are not Dependabot's, read every workspace manifest in the diff, not just the root one.**

Auditing a landed bump starts at the pull request rather than the commit, because the merge commit records none of it. `gh pr view <n> --json statusCheckRollup` returns every check's conclusion with `startedAt` and `completedAt`, which is what separates a bump that merged clean from one that merged past a red check. Before `Auto-merge Dependabot` waited for the whole suite, native auto-merge fired the moment Lint went green no matter what else was failing or still running: on #5560 `Deploy Preview` failed at 02:54:57, Lint passed at 02:56:31, and the squash landed twenty seconds after that.

#### Merging Dependabot bumps

[`Auto-merge Dependabot`](../.github/workflows/dependabot-automerge.yml) approves a bump and squash-merges it once **every** check on its head commit has finished and none has failed. It does not use GitHub's native auto-merge, because that waits only for required status checks, and Lint is the only one — Test, Puppeteer, BrowserStack, and Vercel Preview are deliberately optional (see [Path filtering](#path-filtering) for why). Armed on a bump, `gh pr merge --auto` landed it the moment Lint went green: #5775 merged with Test, Puppeteer, and BrowserStack still running, and [Cancel PR Runs](#merged-and-closed-pull-requests) then cancelled all three.

It is `workflow_run`-triggered on the completion of every workflow that reports a check to a pull request, the same arrangement [`Dependabot Fix`](#failing-dependabot-pull-requests) uses, and [`scripts/ci/merge-dependabot-pr.cjs`](../scripts/ci/merge-dependabot-pr.cjs) bails unless it is the last one out. "Done" is read three ways, because each misses something the others catch: no workflow run on the head commit may still be queued or running, since a queued run may not have created its check runs yet; every check run must have concluded `success`, `skipped`, or `neutral` — `cancelled` blocks, being a suite that never finished; and every commit status must be `success`. The merge itself passes `--match-head-commit`, so a commit pushed after the checks were read cannot ride in on the verdict.

- **The trigger list must name every workflow that reports to a pull request.** One left out that happens to finish last never wakes the gate, and the bump sits green and unmerged until something else is pushed to it. Adding a workflow that runs on `pull_request` or `pull_request_target` means adding it to `dependabot-automerge.yml` too.
- **The merge uses `DEPENDABOT_AUTOMERGE_TOKEN`, a PAT.** A `GITHUB_TOKEN` push to `main` raises no workflow runs, so the push suites on `main` would never see the bump.

It is gated on the pull request's **author**, not on `github.actor` — on who opened the bump rather than on who last pushed to it. A bump whose checks failed gets a fix pushed onto its branch by [`Dependabot Fix`](#failing-dependabot-pull-requests)'s agent or by a human, and landing that fix is the point of it; an actor check would skip exactly the run that matters. The same holds for a bump *born* conflicting, which Dependabot produces whenever it opens a batch that merges into each other's lockfile. A `pull_request` workflow cannot run at all while a pull request conflicts — GitHub declines to build `refs/pull/<n>/merge` — so such a bump reports only its `pull_request_target` checks. #5208 was created at 02:09:41, four seconds after #5201 merged the last of four bumps that had landed in the preceding two minutes; `Vercel Preview` and `BrowserStack` ran against its head commit while Lint, Test, Puppeteer, TDD, and Agent Scripts produced no run at all. Those two checks can look complete and green, so the gate also refuses a pull request GitHub reports as conflicting, and waits for the push that resolves it.

Two guards replace what an actor check would do, the same pair `Dependabot Fix` uses: the head branch must live in this repository, and it must carry the `dependabot/` prefix. What they do not prevent — a collaborator pushing to an open Dependabot branch and having that commit merged once green — is the intended behavior, not a hole: it is precisely what `Dependabot Fix` exists to do.

- **Approval is held to commits Dependabot wrote.** `main` requires 0 approving reviews, so the approval satisfies no gate and withholding it costs nothing; the merge proceeds either way. Were that count ever raised, an approval stamped on a commit an agent or a human wrote would be automation standing in for the review of hand-written code. Withholding it instead leaves the merge to be refused and the bump waiting for a human — the safe direction to fail in.
- **`DEPENDABOT_AUTOMERGE_TOKEN` must exist in both secret stores.** A run whose triggering check Dependabot started reads Dependabot secrets (`Secret source: Dependabot` in the run log); one triggered by a check on a fix commit, or by a dispatch, reads Actions secrets. Deleting either copy breaks one of the two paths silently, with an empty `GH_TOKEN` rather than a missing-secret error.
- **A conflict resolved without a push is still stuck.** Nothing re-runs the checks when `main` moves, so merging depends on a commit reaching the branch. Both realistic paths do that — Dependabot rebasing its own bump, or `Dependabot Fix` pushing to it. `gh workflow run dependabot-automerge.yml -f pr=<n>` re-evaluates one by hand.

#### Failing Dependabot pull requests

`Auto-merge Dependabot` only lands a bump whose checks all pass. One that fails stops dead and waits for a human, and the failures are usually small and mechanical — a renamed export, a tightened type, an assertion that moved. [`Dependabot Fix`](../.github/workflows/dependabot-fix.yml) puts an agent on one as soon as it happens: a GitHub Copilot cloud agent task started through the [agent tasks API](https://docs.github.com/en/rest/agent-tasks/agent-tasks) by [`scripts/ci/start-dependabot-fix-task.mjs`](../scripts/ci/start-dependabot-fix-task.mjs) — the `worker-bee` agent on the model the `COPILOT_MODEL` repository variable names, the same pair the [flaky-test detector](#automated-flaky-test-detection) uses, unless `COPILOT_MODEL_DEPENDABOT` gives these tasks their own. It commits to the pull request's own branch rather than opening a second one, which the agent tasks API arranges when it is given `head_ref` and `base_ref` for an open pull request. Dependabot stops rebasing a branch anyone else has pushed to, which is the intended outcome: from then on the fix and the bump travel together.

**It triggers on every check completion, not on the failures.** A pull request's checks finish at different times and the last one to finish is often green — on #5203, Lint failed at 02:14 and BrowserStack at 02:29, with Test passing at 02:16 in between — so triggering on `failure` would fire while other checks were still running. Instead [`scripts/ci/collect-dependabot-failures.cjs`](../scripts/ci/collect-dependabot-failures.cjs) bails unless it is the last one out, which is also what keeps four failing checks from starting four tasks on one pull request. Being `workflow_run`-triggered, it reports no check of its own to the head commit and so never waits on itself.

Five more guards decide whether a task is warranted, and each one is a reason nothing happens:

- **The pull request must be open and authored by `dependabot[bot]`.** The `dependabot/` branch prefix alone is not proof of one, and a human pushing such a branch should not get a task aimed at their code.
- **A failure that is also red on the base branch is not the bump's doing.** Those are annotated as such in the prompt, and when *every* failure is one of them no task starts at all — a broken `main` would otherwise put an agent on every open bump at once.
- **One task per head commit.** The workflow keeps a single marked comment on the pull request carrying the commit it was started for, so a rebase gets a fresh task and a re-run of one check does not.
- **`cancelled` is not a failure.** [Cancel PR Runs](#merged-and-closed-pull-requests) leaves cancelled checks behind on a merged pull request, and they mean nothing broke.
- **Three tasks per pull request.** A task that pushes a fix moves the head commit, so without a cap a bump the agent cannot fix would start a fresh task every time. The count lives in the same comment, which names the task it is on — the cap is visible before it is reached rather than as silence afterwards. A manual dispatch overrides both this and the per-commit dedupe.

The task's prompt names each failing check and includes an excerpt of the first three failing jobs' logs, anchored on the runner's `##[error]` annotations — the tail of an Actions log is the same twenty lines of checkout cleanup every time, so a plain tail would say nothing. Like the flaky detector, this needs the `COPILOT_TASKS_TOKEN` repository secret; without it the workflow says so and does nothing. To start a task by hand, or to start a second one on the same commit: `gh workflow run dependabot-fix.yml -f pr=<number>`.

The comment it leaves is rendered by [`scripts/ci/task-comment.cjs`](../scripts/ci/task-comment.cjs), shared with [Copilot pull-request conflicts](#copilot-pull-request-conflicts) — the same heading, and the same closing line naming the task, what follows it, and the run that started it. That footer is where the cap becomes visible: at the last task it says so, and names the dispatch that asks for one more.

#### Copilot pull-request conflicts

[`Copilot Conflict Resolution`](../.github/workflows/copilot-conflicts.yml) keeps Copilot-created pull requests from remaining conflicted after `main` advances. A normal `pull_request` workflow cannot observe that state because GitHub does not create its merge ref while the pull request conflicts. Instead, this workflow runs trusted code from `main` on every push to `main`, on pull-request open/reopen/synchronize events, and whenever a BrowserStack or BrowserStack Android run finishes. Every pull request's events trigger it, not only Copilot's: they cannot cause a conflict, but each scan is another chance to start a task whose wait has passed, and the workflow has no schedule of its own. It never checks out or runs pull-request code. The scan step retries a failed GitHub API call three times, so that a momentary GitHub outage does not fail it — and show red on whichever pull request triggered it.

Only an open, ready-for-review pull request targeting `main`, authored by the `Copilot` bot, with its head branch in this repository is eligible. A `skip-auto-resolve-conflicts`, `hold`, or `prototype` label opts a pull request out — the first is this workflow's own opt-out, the second pauses development on the pull request generally, and a pull request nobody intends to advance is not worth spending a task on, any more than a [prototype](#prototype-pull-requests) that will never be merged. **A draft opts out for that same reason**: draft is where Copilot leaves a pull request it has not finished, and [`pr-ready.yml`](../.github/workflows/pr-ready.yml) takes a finished one out of draft once its checks are green — so a draft that keeps conflicting is one nobody has advanced, and a months-old one would otherwise spend its six tasks unasked. Either opt-out excludes the pull request from the scan entirely, so no comment is written or updated and its retry state stays frozen until the label is removed, the pull request is taken out of draft, or a scan names it. The task runner re-checks the labels and the draft status immediately before dispatch, covering one applied after the scan, and honors the same override there. The collector retries GitHub's temporary `mergeable: null` response briefly, leaves its previous state untouched if the value stays unknown, and writes the current result to one `<!-- copilot-conflicts -->` comment. The comment appears only once a conflict has been seen, so a pull request that has never conflicted is left unannotated; afterwards it stays updated, including when the conflict clears. That comment holds schema-versioned state rather than inferring prior work from merge commits: the first detected conflict, task count, when the scan last saw a new head, task URL, the run that started the last task, observed head and base SHAs, and task history. A payload from an older schema version is discarded rather than migrated, so a pull request carrying one starts its count over — cheaper than a compatibility branch kept alive for the few open pull requests that have one. When the pull request becomes mergeable its active conflict timestamp clears, but its task count does not: only work on the pull request restarts it (see below), so a pull request that keeps re-conflicting as `main` advances keeps backing off.

**No task starts until the branch has gone an hour without a new commit**, so that a task never lands in the middle of somebody's work. This is a debounce rather than a fixed delay: each new head restarts it, timed from the scan that first sees the head, which runs moments after the push since a push to a Copilot pull request triggers a scan of its own. The first task waits only for that quiet hour.

**Later tasks back off**, waiting 6, 12, 24, 48, and 96 hours after the previous one as well as for the quiet hour, up to six tasks. This limits churn: every task pushes a commit that runs the full CI suite, BrowserStack included, and the first version of this workflow, which had no backoff, resolved conflict after conflict on pull requests nobody was about to review or merge — over a day off, or while a pull request was stalled. Doubling keeps the tasks a pull request can spend while nobody works on it to six over about eight days. **Work on the pull request restarts the count**, because a pull request somebody is working on is one about to be reviewed: a new head seen more than two hours after the last task started is taken to be somebody's work rather than that task's own commits, and resets the count to zero. The backoff therefore only slows pull requests nobody is working on.

**Resolving conflicts yields to everybody's work.** Every task pushes a commit whose CI takes three of the BrowserStack account's five device sessions, the same as a developer's push, so a task started at the wrong moment would keep a developer waiting for the result of their own CI. Three things prevent that:

- **The scan starts nothing while BrowserStack is busy.** If any BrowserStack or BrowserStack Android run is queued or in progress, due tasks are left to a later scan — and a BrowserStack run finishing triggers one. A scan that names a pull request is a human asking, and skips this check.
- **One task per scan.** Due pull requests are ordered oldest first, the order pull requests are reviewed in, and only the first one starts, so tasks never fill the account's sessions together.
- **A task's CI leaves room for a developer.** Its BrowserStack runs wait until three sessions beyond their own are free — on a five-session account, until BrowserStack is idle — so a developer who pushes while one is running still finds room (see [Layered BrowserStack concurrency](#layered-browserstack-concurrency)). Before dispatch, the task runner re-reads the PR and requires that its head/base SHAs and conflicting state still match the scan. It then starts the existing-PR Agent Task with `worker-bee` on the `COPILOT_MODEL` repository variable's model (or `COPILOT_MODEL_CONFLICTS`, when set), which commits the resolution to that same branch; a dispatch failure does not consume a task. The prompt tells the task not to request a review when it finishes: Copilot otherwise asks the token's owner for one, which puts an already-reviewed pull request back in their inbox when only the merge with `main` has changed.

**A scan that names a pull request overrides every reason not to start one.** `gh workflow run copilot-conflicts.yml -f pr=<number>` is a human asking for a task on that pull request now, so it starts one whatever the schedule says, whatever the lifetime count has reached, and whatever the opt-outs say — the same override `dependabot-fix.yml`'s `pr` input has. The wait, the cap, the labels, and the draft status all stand for the same thing, that nobody has asked for this pull request to advance, and the dispatch is a human asking; a `hold` that outranked it would leave no way to resolve a conflict on a paused pull request short of removing the label. Add `-f dry_run=true` to inspect a pull request instead, which changes no comment and starts nothing. A scan with no `pr` input still waits out the delays, stops at the cap, and skips labeled and draft pull requests.

Both steps write the comment, and the scan rewrites whatever the dispatch left, so neither renders its own: [`scripts/ci/copilot-conflicts-comment.cjs`](../scripts/ci/copilot-conflicts-comment.cjs) renders it for both from the state, over the shape in [`scripts/ci/task-comment.cjs`](../scripts/ci/task-comment.cjs) that [Dependabot Fix](#failing-dependabot-pull-requests) also uses. **The comment says what is being done about the conflict, not only that one exists**, and links the task doing it — an observation on its own leaves a reader unable to tell whether a resolution is coming, underway, or theirs to do. A resolution is claimed as ongoing only while one is: at the cap nothing further starts on its own, so the task is named there in the past tense the cap notice follows from. The comment exists only once a conflict has been seen, so a cleared one reports the conflicts resolved rather than absent — by whom it does not say, since an author can merge as readily as a task can. **The footer counts tasks, not attempts**, in both automations: neither ever learns how a task ended, and each starts another because the pull request is still broken — a check still red, a conflict still there — which is not the same as the last one having failed. That closing line names the task, what follows it, and the run that started it — read back from the state rather than from the environment, so a later scan credits the run that started the task instead of itself. Before the first task there is no such line, and the schedule sits in the body instead.

#### Failing CI on main

Every pull request runs CI before it merges, so `main` breaks rarely and for one of two reasons: a service the suite depends on was down, or a merge broke something its own checks did not catch. [`Main Fix`](../.github/workflows/main-fix.yml) tells the two apart and hands the second kind to an agent. It triggers on every completion of Lint, Test, Puppeteer, BrowserStack, BrowserStack Android, and Agent Scripts on a push to `main`, and [`scripts/ci/collect-main-failures.cjs`](../scripts/ci/collect-main-failures.cjs) decides what each one means:

- **Nothing happens until every CI workflow on the commit has finished.** Each call inspects the whole commit rather than the run that triggered it, and bails unless it is the last one out — the arrangement [Dependabot Fix](#failing-dependabot-pull-requests) uses. That is what groups the failures: Lint, Test, and Puppeteer failing on one push are one broken commit, and get one issue and one task. It also makes a dropped call harmless, which matters because the workflow runs one at a time across all of `main` and GitHub drops a pending run when a newer one queues — the newer one sees everything the dropped one would have.
- **A run that failed on its first attempt is re-run once, failed jobs only.** Every first-attempt failure on the commit is re-run, not only the triggering one. The re-runs are themselves completions, which brings the workflow back for their results; a re-run that passes is a temporary outage, and nothing further happens.
- **A failure a newer commit has already turned green is ignored.** Whatever broke was fixed in the meantime.
- **Failures that survive the re-run get a tracking issue labelled `main-fix`**, in the [bug template](#reporting-bugs): the failing commit, each failing workflow with a link to its run and the commit it last passed on, the failed tests Vitest named in each failing job's log, and a log excerpt for the first five failing jobs, built by the same [`scripts/ci/job-log.cjs`](../scripts/ci/job-log.cjs) Dependabot Fix uses.
- **One issue for `main` at a time.** CI on every pull request keeps independent breaks from landing together, so a failure while a `main-fix` issue is open is the same break, or one stacked on it. The new runs are added to that issue as a comment — once per run — and no second task starts.

A newly filed issue gets a Copilot cloud agent task, started by [`scripts/ci/start-main-fix-task.mjs`](../scripts/ci/start-main-fix-task.mjs): the `worker-bee` agent on the `COPILOT_MODEL` repository variable's model, unless `COPILOT_MODEL_MAIN` gives these tasks their own, opening a pull request against `main`. The prompt tells it to treat every failure as one problem and find the commit that caused it, and to **revert that commit instead of fixing forward** when the failing tests cannot be fixed, when fixing them would break something else, when it would greatly expand the scope of the original commit or pull request, or when it would make a design decision that changes the UX — naming which in the description and linking the original pull request. The description begins with `Fixes #<issue>`, as the flaky-test tasks' do, so the issue closes when the fix merges and a later break files a fresh one.

**The fix merges itself once every check has passed — not just the required ones.** Auto-merge waits only on required checks, and most checks here cannot be required, since a [path-filtered](#path-filtering) workflow reports no check at all on a pull request it skips. So [`pr-ready.yml`](../.github/workflows/pr-ready.yml) merges it instead, on the same verdict it undrafts on: the agent's latest session has finished and every check on the head commit has completed. [`scripts/ci/merge-main-fix.cjs`](../scripts/ci/merge-main-fix.cjs) then re-checks the rest itself — the description begins with `Fixes #<issue>` naming an open `main-fix` issue, every check run concluded `success`, `skipped`, or `neutral` (a `cancelled` one holds the merge), every commit status is `success`, and the head has not moved since — and squash-merges at that exact commit. A pull request undrafted moments earlier waits two minutes first, so a GitHub App that starts a check on `ready_for_review` has registered it before the checks are read.

This needs two repository secrets. `COPILOT_TASKS_TOKEN` is the one every task-starting workflow uses. `MAIN_FIX_TOKEN` is a fine-grained personal access token for this repository with **Actions**, **Contents**, and **Pull requests** set to read and write, belonging to someone with push access; it starts the re-runs and makes the merge. `GITHUB_TOKEN` cannot do either, because an event it causes starts no workflow: its re-run would never bring Main Fix back round, and its merge would run no CI on `main` and deploy nothing. Without `MAIN_FIX_TOKEN` the re-run step fails saying so, and nothing merges. To report a commit by hand — skipping the re-run, and starting a task even with an issue already open: `gh workflow run main-fix.yml -f sha=<full sha>`.

#### Layered BrowserStack concurrency

Two things limit how many device runs can proceed at once, and they are enforced in different places. **Superseding** is GitHub's job: only the newest commit on a pull request is worth a device session. **The BrowserStack parallel-session cap** is not — a GitHub group can only serialize on the assumption that the account is busy, whereas [`waitForBrowserStackSlots.ts`](../src/e2e/iOS/config/waitForBrowserStackSlots.ts) can ask whether it actually is.

- **Workflow level — per-PR superseding.** Each pull request gets its own group with `cancel-in-progress: true`, so a new commit cancels the PR's previous run whether it is still waiting for a slot or already mid-suite. Non-PR runs (pushes to `main`, `workflow_dispatch`) get a unique group per run: every `main` commit should be tested, and `ghworkflow` fans out dispatch runs deliberately for flake hunting, so none of these may cancel each other.
- **In-process — the slot wait.** `browserStackLauncherHooks.ts`'s `onPrepare`, spread by both BrowserStack configs, calls `waitForBrowserStackSlots(sessionsNeeded)` **before claiming a tunnel**, and once more after the claim as a recheck, so that nothing is created against a full pool. `sessionsNeeded` is the config's `maxInstances` (2 for iOS, 1 for Android), or the `--spec` file count when that is smaller — `tdd.yml` runs one or two changed specs and needs only that many sessions. It polls `https://api.browserstack.com/automate/plan.json` (Basic auth with `BROWSERSTACK_USERNAME` / `BROWSERSTACK_ACCESS_KEY`) every ~15s with jitter, logging usage as it waits, until there is both parallel headroom (`parallel_sessions_max_allowed - parallel_sessions_running >= sessionsNeeded`) **and** queue headroom (`queued_sessions + sessionsNeeded <= queued_sessions_max_allowed`). The queue is a separate cap: extra `POST .../session` calls wait there when all parallels are busy, and overflowing it fails with `BROWSERSTACK_QUEUE_SIZE_EXCEEDED` even when parallels look free. `maxInstances` stays at 2 so one run does not take the whole parallel cap and a handful of overlapping CI jobs cannot burst 4×5 session creates into that queue.

  The order matters because a waiting run should hold as little as possible. Sessions are the scarcer resource (a full iOS run takes 2 of the account's 5 and an Android run 1, but each only 1 of the 5 pool tunnels), and the wait can be long, so it happens before the tunnel claim and holds only the runner. The recheck after the claim covers the window in which the claim itself waited for a busy pool; it normally returns immediately.

  The wait is not a queue. Each run polls independently, with no ordering between them, so under load a run can keep losing the race to newer arrivals — the GitHub group this replaced was FIFO and never expired. The ceiling is therefore sized for the worst honest case rather than a typical one: **3 hours**. A `ghworkflow` fan-out of 15 dispatch runs, admitted 2 at a time with a 20-minute suite, would drain a perfectly fair queue in about 150 minutes, and the ceiling leaves room for unfairness on top of that while staying inside the 6-hour job limit. Past it the run throws an error that names the last observed usage and says the run was *starved* — the account is not broken, other runs kept winning — and the config's `catch` kills any tunnel connector rather than starting workers. `specFileRetriesDeferred` (`wdio.base.conf.ts`) remains the fallback for the check-then-create race: the wait is a check, not a reservation, so two runs can still see the same headroom in the same instant.

So two `ios.yml` runs overlap freely whenever the account has room for both (2 workers each), instead of queueing behind one another regardless of real usage, and an `android.yml` run is one more consumer of the same pool: a pull request push now draws 3 sessions and 2 tunnels.

- **In-process — conflict resolutions go last.** A BrowserStack run on a Copilot pull request whose head was pushed within two hours of [Copilot Conflict Resolution](#copilot-pull-request-conflicts) starting a task is the CI of that task, which is lower priority than anybody's work. A step before checkout reads the task's start time from the pull request's conflict comment and sets `BROWSERSTACK_SESSIONS_RESERVED=3`, and the slot wait then also requires that many sessions beyond its own to be free, capped so that the run always fits an idle account. A developer who pushes while such a run is in progress therefore still finds room for their own. The step runs from `main`'s workflow before the pull request is checked out; the slot wait that honors the variable is the pull request's code, which a conflict resolution has just brought up to date with `main`.
- **Merged or closed PRs cancel themselves.** The first step re-reads the pull request state and cancels its own run via the API if the PR is no longer open — a merge triggers the workflow's own `push` run on `main`, so re-testing the merged code would prove nothing while occupying the gate for a full suite. Cancelling rather than exiting green is deliberate: no test ran, so nothing may report as passed. [`Cancel PR Runs`](#merged-and-closed-pull-requests) now sweeps these runs at close time, which makes this step a backstop for the one race it cannot cover — a run created from a `synchronize` event that lands after the sweep has already listed runs. It is worth keeping, because a run admitted through this gate is the most expensive one in the repo to waste.
- **Checkout pins `github.event.pull_request.head.sha`, not the head branch name.** A branch name makes `actions/checkout` build a wildcard refspec, and a wildcard matching nothing makes `git fetch` exit non-zero with an **empty stderr** — so a branch deleted on merge used to fail the clone with a bare `The process '/usr/bin/git' failed with exit code 1`. A SHA is fetched exactly and stays reachable in the base repository via `refs/pull/<n>/head` after the branch is deleted (including for fork pull requests, which is why no `repository:` input is needed), keeping the checkout robust in the window between the cancel step's check and the fetch.

Accepted tradeoff: a suite cancelled mid-run leaves its BrowserStack session to expire on the provider's idle timeout instead of closing cleanly, briefly counting against the pool — cheaper than running entire suites against superseded commits.

Other workflows live in [`.github/workflows/`](../.github/workflows), including `lint.yml`, `docs.yml`, `update-browserslist.yml`, and `copilot-setup-steps.yml`. One of them is itself a test suite: `agent-scripts.yml` integration-tests the agent-session machinery, which otherwise runs only inside Copilot agent sessions, where a break like #4848 would ship unnoticed. [`scripts/shared-chrome.test.mjs`](../scripts/shared-chrome.test.mjs) launches the real [`scripts/shared-chrome.mjs`](../scripts/shared-chrome.mjs) and asserts its Chrome CDP endpoint answers; [`scripts/bridge-attach.test.ts`](../scripts/bridge-attach.test.ts) attaches to that Chrome through the real web executor bridge ([`attachExistingBrowserInstance.ts`](../src/e2e/puppeteer/attachExistingBrowserInstance.ts)) via `npx tsx`, the same invocation agents use; and [`scripts/mcp-session-proxy.test.mjs`](../scripts/mcp-session-proxy.test.mjs) runs the real [`scripts/mcp-session-proxy.mjs`](../scripts/mcp-session-proxy.mjs) against a local stub upstream — session adoption, DELETE swallowing, single canonical `Content-Length` — with no BrowserStack credentials. It is the one CI job that uses puppeteer's downloaded Chrome (every other workflow sets `PUPPETEER_SKIP_DOWNLOAD`), and it triggers on the scripts, their tests, the bridge modules, its own workflow file, and `yarn.lock` (a puppeteer bump is how #4848 arrived).

### TDD regression validation

When a pull request adds a regression test alongside a bug fix, it must satisfy the [regression-test design and failure gate](#regression-tests), then demonstrate both sides of the change:

1. It fails against the relevant pre-fix implementation.
2. It passes on the pull request.

The [`tdd-write-failing-test` skill](../.github/skills/tdd-write-failing-test/SKILL.md) temporarily stages the red test as `it.skip` with a bare issue-URL comment. Its focused `run-test` runner unskips the test for local validation, so a skipped test can never masquerade as a pass. The TDD workflow likewise unskips it against the pre-fix implementation and expects the valid assertion failure described above. After the fix, remove `.skip`; the normal Test/Puppeteer/BrowserStack workflow must run the unchanged assertion and pass. Never merge the transient skip.

The TDD workflow detects added `it(...)`/`test(...)` definitions in unit, Puppeteer, and iOS test files (the Android suite is not yet validated by TDD). It checks out the pre-fix implementation and overlays the changed test files — plus any changed test infrastructure they depend on (helpers, config/setup directories, and shared `src/e2e/*.ts` files) — from the pull request. For tests that are not staged with the transient skip, the normal workflows prove the green side separately.

By default, the pre-fix implementation is the PR's base commit. If the bug was introduced later or another commit is a better control, add this on its own line in the pull request description:

```text
/tdd <commit>
```

Use a skip label only when the test intentionally covers behavior that already works on the control commit:

- `skip-tdd` — skip all TDD validation.
- `skip-tdd-unit` — skip unit/store/JSDOM validation.
- `skip-tdd-puppeteer` — skip Puppeteer validation.
- `skip-tdd-ios` — skip BrowserStack iOS validation.

Test-only coverage pull requests with no application-code changes are skipped automatically. When a label is needed, it documents why a red pre-fix run is not expected; it must not be used merely to bypass a surprising failure.

## Reporting Bugs

### Issue Titles

If a bug is platform specific, put the platform in brackets at the beginning of the title. If the bug is on all platforms, the prefix can be omitted.

| Prefix                | Meaning                                                      |
|-----------------------|--------------------------------------------------------------|
| `[Mobile]`            | iOS / Mobile Safari / Android                                |
| `[iOS]`               | iOS / Mobile Safari                                          |
| `[iOS Capacitor]`     | iOS Capacitor build, but *not* Mobile Safari                 |
| `[Android]`           | Android                                                      |
| `[Chrome]`            | Desktop Chrome                                               |
| *(no prefix)*         | Issue present on all platforms                               |

### Headings

When reporting a bug, use these standard three headings: **Steps to Reproduce**, **Current Behavior**, and **Expected Behavior**. Describing something as "wrong", "not working", "broken", etc, is not sufficient. Broken behavior can only be understood in terms of the difference between current and expected behavior.

These headings should be populated as follows:

> ## Steps to Reproduce
>
> *Describe the exact steps needed for someone else to trigger the unexpected behavior.*
>
> ## Current Behavior
>
> *The current (wrong) behavior that is observed when the steps are followed. Typically this refers to the `main` branch. (When describing a regression in a PR, this can refer to the PR branch and should be accompanied by a commit hash for clarity.*
>
> *This should only describe the result of following the steps. Any conditions required to observe the behavior should go in Steps to Reproduce.*
>
> ## Expected Behavior
>
> *The expected (intended) behavior that should occur when the steps are followed. Typically this refers to the behavior that has not yet been implemented. (When describing a regression on a PR branch, this can refer to the existing, correct behavior on `main`.)*
>
> *Be specific.*
>
> *e.g.*
> - NO: ~~Should work correctly.~~
> - NO: ~~Thought should be expanded.~~
> - YES: `b` should be expanded.
>
> *Often the best approach is to state the expected specific behavior followed by the expected general behavior:*
> - `b` should be expanded.
> - Subthoughts with no siblings should be expanded.

Here's a real example from issue #2733:

> ## Steps to Reproduce
> ```
> - x
>   - b
>   - a
>   - =sort
>     - Alphabetical
>       - Desc
> ```
>
> 1. Set the cursor on `x`.
> 2. Activate New Subthought Above (Meta + Shift + Enter).
> 3. Move cursor up/down.
>
> ## Current Behavior
> * Cursor up moves the cursor from the empty thought to `a`.
> * Cursor down: Nothing happens.
>
> ## Expected Behavior
> * Cursor up should move the cursor from the empty thought to `x`.
> * Cursor down should move the cursor from the empty thought to `b`.

## Manual Test Cases

Various test cases that may need to be tested manually.

### Touch Events

- Enter edit mode ([#1208](https://github.com/cybersemics/em/issues/1208))
- Preserve editing: true ([#1209](https://github.com/cybersemics/em/issues/1209))
- Preserve editing: false ([#1210](https://github.com/cybersemics/em/issues/1210))
- No uncle loop ([#908](https://github.com/cybersemics/em/issues/908))
- Tap hidden root thought ([#1029](https://github.com/cybersemics/em/issues/1029))
- Tap hidden uncle ([#1128-1](https://github.com/cybersemics/em/pull/1128#pullrequestreview-654800218))
- Tap empty Content ([#1128-2](https://github.com/cybersemics/em/pull/1128#pullrequestreview-656073834))
- Scroll ([#1054](https://github.com/cybersemics/em/issues/1054))
- Swipe over cursor ([#1029-1](https://github.com/cybersemics/em/issues/1029#issuecomment-839718995))
- Swipe over hidden thought ([#1147](https://github.com/cybersemics/em/issues/1147))
- Preserve editing on switch app ([#940](https://github.com/cybersemics/em/issues/940))
- Preserve editing clicking on child edge ([#946](https://github.com/cybersemics/em/issues/946))
- Auto-Capitalization on Enter ([#999](https://github.com/cybersemics/em/issues/999))

### Autofocus

- Smoothly fade in/out thoughts ([#3588](https://github.com/cybersemics/em/issues/3588#issuecomment-3725211721))

### Render

Test `enter` and `leave` on each of the following actions:

1. New Thought
1. New Subthought
1. Move Thought Up/Down
1. Indent/Outdent
1. SubcategorizeOne/All
1. Toggle Pin Children
1. Basic Navigation


    ```
    - x
      - y
        - z
          - r
            - o
        - m
          - o
        - n
    ```

1. Word Wrap

    ```
    - a
      - This is a long thought that after enough typing will break into multiple lines.
      - forcebreakkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkk
      - c
    ```

1. Toggle Table View

    ```
    - a
      - =view
        - Table
      - b
        - b1
      - c
        - c1
    ```

1. Table View - Column 2 Descendants

    ```
    - a
      - =view
        - Table
      - c
        - c1
          - c2
            - c3
    ```

1. Table View - Vertical Alignment

    ```
    - a
      - =view
        - Table
      - b
        - b1
        - b2
        - b3
      - c
        - c1
        - c2
        - c3
    ```

    ```
    - a
      - =view
        - Table
      - b
        - This is a long thought that after enough typing will break into multiple lines.
      - c
        - c1
    ```

    ```
    - a
      - =view
        - Table
      - This is a long thought that after enough typing will break into multiple lines.
        - b1
        - b2
      - c
        - c1
    ```

    ```
    - a
      - =view
        - Table
      - This is a long thought that after enough typing will break into multiple lines.
        - b1
        - b2
      - c
        - c1
    ```

1. Expand/collapse large number of thoughts at once

    ```
    - one
      - =children
        - =pin
          - true
      - a
        - =view
          - Table
        - c
          - c1
            - c2
              - c3
                - c4
        - This is a long thought that after enough typing will break into multiple lines.
          - b1
          - b2
        - oof
          - woof
      - x
        - =children
          - =pin
            - true
        - y
          - y1
        - z
    ```

1. Nested Tables

    ```
    - a
      - =view
        - Table
      - b
        - =view
          - Table
        - b1
          - x
        - b2
          - y
    ```

## Tips and Tricks

### Fake timers: flush, don't poll

`initStore` and `createTestApp` enable fake timers. Under fake timers, nothing scheduled runs until the test advances the clock, so a test that triggers asynchronous work must flush it explicitly before asserting. When a test calls `initialize({ storage: 'memory' })` or performs database work directly:

```ts
vi.useFakeTimers()
await initialize({ storage: 'memory' })
await vi.runAllTimersAsync()
```

> It looks like we must use fake timers if we want the `store` state to be updated based on database operations (e.g., if we use `initialize({ storage: 'memory' })` to reload the state). I think this is because the `thoughtspace` operations are asynchronous and don't call the store operations prior to the test ending. (I'm not sure why we didn't get other errors that made this clear.)

https://github.com/cybersemics/em/pull/2741

In a rendered JSDOM test, wrap timer advancement that causes React updates in `act`.

Work deferred to the next animation frame needs only `requestAnimationFrame` faked: `vi.useFakeTimers({ toFake: ['requestAnimationFrame'] })`, then `vi.advanceTimersToNextFrame()` between asserting that the work has not happened yet and asserting that it has, as the `touchCaret` tests in [`MultiGesture.ts`](../src/components/__tests__/MultiGesture.ts) do.

Fake timers do not drive Motion animations. Motion's frameloop holds the `requestAnimationFrame` it found at import, and an animation whose first frame lands more than 40ms after it started is restarted from that frame, so advancing the fake clock leaves a tween where it began. To sample a tween partway through, set `MotionGlobalConfig.useManualTiming = true` (and reset it in `afterEach`), then step a frame with `act(() => processFrame(time.now() + ms))`, as the fill test in [`PinnedCommandRing.ts`](../src/components/Learning/__tests__/PinnedCommandRing.ts) does.

For asynchronous commands such as `generateThought`, `generateEmoji`, `defineTerm`, and `organizeThought`, retain the returned execution promise. With `fetch` mocked, advance any fake timers the operation depends on, then await execution before asserting the result:

```ts
// ✅ Do: flush timers and await execution, then assert on the result
await act(async () => {
  const execution = executeCommandWithMulticursor(generateThought, { store })
  await vi.runAllTimersAsync()
  await execution
})

expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - one
  - two`)
```

```ts
// ❌ Don't: poll an internal flag until the command looks finished
await vi.waitFor(() => expect(store.getState().isMulticursorExecuting).toBe(false))
```

`vi.waitFor` is the store-test form of the sleep loop that [Principle 3](#3-never-wait-for-wall-clock-time-wait-for-the-response) forbids. It only passes under fake timers because Vitest advances the clock by the polling interval on each retry, so it reaches the same settled state in fixed-size steps — and it does so by watching a flag that is not the result under test. The flush names the condition exactly (every scheduled callback has run), takes one line, and when the command does not settle, it fails at the assertion on the outline rather than as a polling timeout. Keep the assertion outside the waiter, so that the test reads as act → flush → assert.

`executeCommandWithMulticursor` returns a promise when commands return asynchronous work. Await it after advancing any fake timers that work depends on. Work scheduled internally without a returned promise still needs its own observable completion condition.

### Automated flaky-test detection

The `Puppeteer Flaky` workflow (`.github/workflows/puppeteer-flaky.yml`) stress-runs the full Puppeteer suite nightly on `main` (15 iterations by default; `gh workflow run puppeteer-flaky.yml -f iterations=5` to run manually). `scripts/flaky-report.mjs` aggregates the Vitest JSON reports into a workflow summary that distinguishes intermittent failures (likely flakes) from consistent ones (likely regressions). When failures are found, the workflow files a tracking issue for each **intermittently** failing test — titled `Flaky test: <file> > <full name>`, labelled `test`, and deduplicated by exact title match against open issues, so a test that is already tracked is not re-filed. The same title match runs against **closed** issues carrying the `test` label, and a match there is **reopened** with a comment recording the new run rather than filed a second time: a flake that was fixed and has come back keeps every occurrence, and every attempted fix, on one issue. A test that fails every iteration is a consistent failure rather than a flake; it appears in the summary but is neither filed nor reopened, and the failed run is its only signal.

Each issue the run **just opened** — filed, or reopened because the flake came back — then gets a GitHub Copilot cloud agent working on it, and so does each **stalled** one: an issue that was already open, whose test failed intermittently again, with no assignee and no open pull request referencing it. Together these mean every flake a run finds ends the run with an agent on it, or someone already working on it, started through the [agent tasks API](https://docs.github.com/en/rest/agent-tasks/agent-tasks) by `scripts/ci/start-copilot-tasks.mjs` — the strongest model, since a flake is diagnosis-heavy, named by the `COPILOT_MODEL` repository variable (or `COPILOT_MODEL_FLAKY` to give these tasks their own), the `worker-bee` agent, and a pull request opened up front against the branch the run tested. An issue that was already open and has an assignee or an open pull request referencing it is left alone, since starting another task against a flake somebody is already working on would pile up duplicate branches on it. The task's own pull request opens with a description quoting its prompt, which names the issue, and that cross-reference stays on the issue after the agent rewrites the description, so a task still running counts; one whose pull request was closed unmerged does not, and neither does a dispatch that failed or was held back by the cap below — the next run that sees the test fail starts one. A stalled issue's prompt points the agent at the closed pull requests that reference it, since whatever they tried did not land. A reopened issue is dispatched because nobody is working on it: its last task ended when the issue was closed. Its prompt says as much, and points the agent at the pull request that closed it — whatever that removed was either not the condition that matters or has come back. The prompt also decides how the pull request refers to the issue, the agent tasks API taking no title or body for it: the description must begin with `Fixes #<issue>`, which puts the issue number at the top of the pull request, links the two in the Development sidebar, and closes the issue on merge. At most three tasks start per run — a run that opens more than that is usually reporting something systemic, so the rest are named in the workflow summary and dispatched by a later run that sees them fail. This needs a `COPILOT_TASKS_TOKEN` repository secret: a fine-grained PAT with the **Agent tasks** repository permission set to read and write, since the endpoint rejects the workflow's own `GITHUB_TOKEN`. Without the secret the step says so and does nothing. The model is a Copilot model ID such as `claude-opus-5.5`, and it must be enabled in the Copilot model policy of the account that owns the token — otherwise the endpoint rejects the dispatch with `model not found or not enabled for user`. Every workflow that starts a task reads the same variable, so changing it moves all of them at once; a missing variable fails the step.

### Triggering GitHub Actions workflows manually

In the event of a flaky GitHub Actions workflow, it can be useful to manually trigger multiple runs to flush out failures. The following shell function can be used to automate this process:

```sh
ghworkflow() {
  # get repo url
  repo_default=$(git remote get-url origin)
  workflow_default="puppeteer.yml"
  branch_default=$(git rev-parse --abbrev-ref HEAD)

  # prompt user for the repo
  read -p "Repository: ($repo_default) " input_repo
  repo=${input_repo:-$repo_default}

  # prompt the user for the workflow
  read -p "Workflow: ($workflow_default) " input_workflow
  workflow=${input_workflow:-$workflow_default}

  # prompt the user for the branch
  read -p "Branch: ($branch_default) " input_branch
  branch=${input_branch:-$branch_default}

  # prompt the user for the number of runs
  read -p "Number of runs: (10) " input_runs
  runs=${input_runs:-10}

  # To trigger the workflow on a PR from a fork, we need to push it to a repo we control.
  git push origin "$branch"

  for i in $(seq 1 $runs); do
    echo "Triggering workflow run #$i..."

    gh workflow run "$workflow" \
      --repo "$repo" \
      --ref "$branch" \
      --field rerun_id="run_$i"

    # avoid flooding GitHub API
    sleep 1
  done
}
```

Aside: `workflow_dispatch` must be enabled to allow manual workflow triggers.

This is already set on the Test, Puppeteer, BrowserStack, and TDD workflows. Other **em** workflows may use different triggers.

```yml
on:
  workflow_dispatch:
    inputs:
      rerun_id:
        description: 'Optional ID for tracking repeated runs'
        required: false
```

### Identifying regressions with git bisect

`git bisect` performs a binary search over a range of commits between a known good state (no bug) and a known bad state (bug) to efficiently find the first commit that introduced a regression. Identifying the exact commit will provide a vital clue about the cause of the bug and will inform the solution.

Finding the beginning of the search range is somewhat arbitrary. If you know that a regression was introduced very recently, sometimes you can just go back a few weeks. Otherwise you should go back far enough to ensure that you find the good commit (before the regression was introduced). I recommend 1–2 years. It’ll quickly pare down when the search space is cut in half each time (i.e. log2 of n, where n is the number of commits). Any longer than a couple years and the codebase will have changed so much that it will be slow/difficult to install old versions of everything and recreate the environment. If the regression is that old, it probably requires approaching it as a novel bug anyway as the code has changed so much, it would be impossible to `git revert`.

Once you identify the good commit (hopefully on the first attempt), run `git bisect good` and git will take over from there, automatically checking out the next commit until it has narrowed down the source of the problem.

Your only job at each step is:

1. `yarn install`
2. Restart dev server if halted.
3. Test for the regression.
4. Run `git bisect bad` if the regression is still present and `git bisect good` if it is gone.

Record the commit hash it gives you at the very end and you’ve found the source of the regression! Often I take one more step of testing the bad commit again and the commit right before it (should be good) just to be extra sure. If any good/bad determination was mistaken along the way then it will throw off the whole process and the final result will not be accurate. But if you are precise and methodical, you can search through hundreds of commits in a matter of minutes to find the offending commit.
