# iOS Safari Viewport

How mobile Safari places fixed elements while the virtual keyboard is open, what it reports to the page, and what has and has not worked against it. Read this before changing anything that is `position: fixed` or `position: sticky` on iOS, or before reading the viewport entries of a [Debug Log](debug-log.md) from an iPhone. The general rule that follows from it, that emulating fixed positioning is a last resort, lives in the CSS section of the [code standards](../.github/instructions/code-standards.instructions.md); the rendering-cost rules live in their Performance section.

The figures below are samples from one iPhone in Safari (a 393×852 screen, a 793pt layout viewport, a 424pt visual viewport with the keyboard up). They show the shape of the behaviour, not thresholds.

## Two viewports

- **The layout viewport** is what `position: fixed` and `position: sticky` are laid out against. Its height is `document.documentElement.clientHeight`, and opening the keyboard does not change it.
- **The visual viewport** is the part the user can see. `visualViewport.height` shrinks when the keyboard opens, and `visualViewport.offsetTop` says how far down the layout viewport the visible area sits.

While the keyboard is up, iOS pans the visual viewport within the layout viewport as the user scrolls: `offsetTop` ranges from 0 to `clientHeight - visualViewport.height`. A fixed element anchored to the bottom therefore sits anywhere from flush with the visible bottom to hidden behind the keyboard. With the keyboard closed, the two viewports coincide again; in every keyboard close captured so far the geometry returned to `offsetTop` 0 and equal heights at once.

## What Safari reports

- **`window.innerHeight` is not the layout viewport height.** While scrolling at the end of the page with the keyboard up, `innerHeight` has been seen to fall from 793 to 611 while `clientHeight` stayed 793. Use `clientHeight` for anything fixed elements are positioned against.
- **`getBoundingClientRect()` is measured from the top of the visual viewport**, not the layout viewport. A fixed element anchored to the bottom is laid out correctly when `rect.bottom + visualViewport.offsetTop === clientHeight`, and is flush with the bottom of the screen when `rect.bottom === visualViewport.height`.
- **Panning the visual viewport fires `scroll` on `window.visualViewport`, not on `window`.** A listener that must see every scroll has to listen on both, as `initEvents` does.
- **`visualViewport` fires `resize` repeatedly while the user scrolls with the keyboard up**, not only when the keyboard opens and closes. Anything hooked to that event runs mid-scroll. Work that should happen once per keyboard open or close belongs on the app's keyboard state (`state.isKeyboardOpen`) changing, after the keyboard animation has finished.

## Dialogs with native form controls

Native inputs and textareas open the keyboard independently of the thought editor's edit mode. The feedback dialog
supplies its measured keyboard visibility to `usePositionFixed`, which places the overlay at the current document
scroll position while the keyboard is visible. The dialog owns its safe-area padding. Its scroll-driven position
updates are throttled to 100 ms and include visual-viewport scroll events. Body overflow locking does not prevent
Safari from panning to a refocused field. The feedback form also updates its height on the leading viewport resize,
with a 100 ms throttle, so closing the keyboard expands the form without a trailing debounce delay.

In iOS Capacitor, Feedback locks scrolling on the root and body while the dialog is open. WebKit can otherwise pan
the document after an app switch and draw the caret above the field even though the fixed dialog stays in place.
The form's own scroll region remains available.

## Rubber-band overscroll uncovers what is below a fixed background

When the user bounces past the end of the page, the visual viewport moves below the bottom of the layout viewport (`offsetTop` beyond `clientHeight - visualViewport.height`), with the keyboard open or closed. A full-screen fixed background ends at the layout viewport's bottom, so the bounce uncovers a band of plain page background beneath it. That band is a visible defect, not acceptable platform behaviour.

The fix that works is to extend the background below the layout viewport in CSS. [`BackgroundGlow`](../src/components/BackgroundGlow.tsx) hangs a vertically mirrored copy of the glow below itself with an `::after` that inherits the background image, so the brightest edge continues across the seam and a bounce reveals more glow. Nothing is positioned from JavaScript. The extension can be tall: WebKit splits a large layer into tiles and only draws the tiles near the visible area, so the off-screen part costs nothing measurable.

## Fixed elements can render stale after the keyboard opens

After the keyboard first opens, Safari can draw a fixed element as if it scrolled with the page, and keep doing so for seconds after the keyboard closes, until something makes it repaint. The layout is right and only the drawing is stale: the element corrected itself after a few taps with no viewport change, and no ancestor had a `transform`, `filter` or `contain` that would legitimately make it scroll. In a log that measures the element, the signature is `rect.bottom + scrollY` holding constant across scrolls. This is not fixed. [#3325](https://github.com/cybersemics/em/issues/3325), the toolbar and nav bar losing their fixed position after the keyboard closes, may be the same bug.

The untested candidate is a change that only the compositor has to handle, run once after each keyboard open or close has finished: keep a do-nothing 3D transform on the element at all times, and swap it for a different do-nothing value and back. Whether that clears the stale drawing, and whether it really skips layout on iOS, has not been measured.

## The top edge of a Home Screen web app dims unless an opaque fixed element is hit-testable there

On iOS 27, a Home Screen web app samples the fixed element at the top of the page to decide how to draw the edge under the status bar. If hit testing at the top falls through to scrolling content, it draws a dark fade instead, over the upper half of the toolbar ([#6463](https://github.com/cybersemics/em/issues/6463)). The toolbar's container has `pointer-events: none` so that thoughts beside an open dropdown stay tappable, so its opaque backdrop (`data-testid="toolbar-backdrop"` in [`Toolbar`](../src/components/Toolbar.tsx)) keeps `pointer-events: auto` for WebKit to find. The fade is chosen when the app starts and stays until something re-samples the edge, which is why creating a couple of thoughts cleared it and relaunching the app brought it back. It does not appear in Safari itself, on iOS 26, or in Chromium, so the e2e test checks that the backdrop is hit-testable rather than the pixels; confirm a change here in an iOS 27 simulator, on a Home Screen web app, from a cold start.

## The keyboard can be reported open but not drawn after an app switch

When the PWA comes back after a long time in the background while a thought was being edited, iOS refocuses that thought and shrinks `visualViewport.height` to the keyboard-open size (424 on a 393×852 iPhone), but it does not draw the keyboard. The page cannot tell this apart from a real keyboard, so the keyboard toolbar sits above a keyboard that is not there. The one capture of this came back after 57 minutes; a 52-second return in the same log refocused and shrank the viewport too. `initEvents` therefore ends edit mode with `selection.clear` 100ms after the app becomes active again, if it was hidden for at least 30 seconds with `state.isKeyboardOpen` true. It runs only in Safari outside Capacitor, and it skips shorter switches so that a quick trip to another app to copy something keeps the keyboard. The 30-second threshold is a guess. Each `lifecycle` entry that leaves `hidden` records `hiddenFor` in milliseconds, which shows how long the app was away when a return goes wrong.

## The visual viewport can be left corrupt after an app switch

When the PWA is backgrounded, iOS briefly lays the page out in landscape for the app switcher snapshot. On return, `visualViewport.height` has been seen to read `innerHeight` minus the landscape width (-59 on a 393×852 iPhone) for the rest of the session ([#5972](https://github.com/cybersemics/em/issues/5972)). With a visual viewport that small, iOS lets the visible area pan far below the bottom of the layout viewport. The footer, which is in normal flow, scrolls into view, while the background glow and the nav bar stay anchored to the layout viewport's bottom mid-screen, with a band of plain page background between them.

The page does not have to scroll for it to happen. The first two broken captures followed a large autocrop shift during the snapshot that the app reversed on return, which made autocrop look like the trigger. Measuring autocrop against the long edge of the screen, so that the snapshot no longer shifted or scrolled the page ([#6062](https://github.com/cybersemics/em/pull/6062)), did not prevent it, and was reverted. In the capture that ruled it out, `scrollY` held at 795 through the snapshot and the resume, no autocrop or cursor scroll ran, and `visualViewport.height` went from 793 to -59 one frame after resume, with `orientation` portrait and `visualViewportWidth` 393 in the `frame` entry. The only page change across the snapshot was the document height, which follows the viewport height through the space below the last thought (1803 in landscape, 2218 in portrait). What separates a broken resume from a healthy one is still unknown.

The app cannot repair the corruption (see dead ends below), so it keeps the bad height from reaching its own decisions. In all three broken captures `visualViewport.offsetTop` was still 0 on return, so the nav bar was still at the bottom of the screen, and what moved it was the app's next cursor scroll, after which `offsetTop` jumped to between 283 and 705: `scrollCursorIntoView` measured against the negative height, judged an on-screen cursor to be below the visible area, and scrolled far down the page, panning the visible area below the layout viewport. The height can get worse later in the same session: after the page was frozen behind the share sheet and then resumed with the keyboard opening, it read -33554432, a cursor scroll targeted `top: 33555502`, and the page hung and was reloaded five seconds later. The reload did not clear the corruption: the new page read the same height from its first viewport entry, since the bad state belongs to the web view rather than the page. `scrollCursorIntoView` and `viewportStore` therefore treat a `visualViewport.height` of zero or less as unreported, and use `innerHeight` and no keyboard instead. Scrolling by hand to the end of the page can still pan the visible area below the nav bar.

## Dead ends

- **Positioning the element from JavaScript as the page scrolls** (absolute positioning recomputed from `scrollY`, a transform tracking `visualViewport`, a scroll-linked animation). Safari scrolls on its own thread and tells the page afterwards, so the element lands at least a frame late and jitters during flicks and bounces. The toolbar has been through this repeatedly ([#3758](https://github.com/cybersemics/em/issues/3758), [#3325](https://github.com/cybersemics/em/issues/3325), [#4091](https://github.com/cybersemics/em/pull/4091)); [`usePositionFixed`](../src/hooks/usePositionFixed.ts) is the one sanctioned emulation, for elements that must stay pinned and have no alternative.
- **Remounting the element to force a repaint**, such as by bumping its `key`. It does repaint, but it also lays the element out again.
- **Rewriting the viewport meta tag to clear the corrupt viewport after an app switch.** Adding `shrink-to-fit=no` and restoring it on the next frame, at the settled snapshot after resume and at the end of each scroll ([#6024](https://github.com/cybersemics/em/pull/6024)), ran five times in one session on a device and left `visualViewport.height` at -59 each time. `visualViewport.scale` stayed 1, so the corruption is not a zoom glitch.
- **Keeping the page still across the app switcher snapshot.** Measuring autocrop against the long edge of the screen so that the landscape snapshot did not shift or scroll the page ([#6062](https://github.com/cybersemics/em/pull/6062)) left the corruption in place: the next capture broke with `scrollY` unchanged throughout. It was reverted.
- **Hooking a repair to `visualViewport` resize.** It fires dozens of times a second while scrolling with the keyboard up.
- **A taller background image instead of the mirror.** Each glow is drawn at 1179×2556; hanging 200pt more off the bottom adds roughly 8% to every image's download and 2.8 MB decoded at that size, and every artwork has to be redrawn to continue the glow. The mirror costs neither.

## Techniques

- **Read the viewport entries of the Debug Log.** They record `clientHeight`, `innerHeight`, the visual viewport's width, height and offset, `scrollY`, `scrollHeight`, the reported screen orientation and the keyboard state on every resize, on resume, on every frame of the second after resume in which the visual viewport changed, and at the start and end of every scroll. Tally them by geometry to find the states that differ from the rest.
- **Measure the element in question only while the question is open.** A temporary field such as an element's `getBoundingClientRect().bottom` on the scroll start and end entries is what proved the stale-drawing bug above. Remove it once the question is answered, since it is a layout read after every scroll.
- **Test on a device through the pull request's preview.** Every pull request gets a Vercel preview, posted as a bot comment with a QR code, and logging auto-enables on `*.vercel.app`, so a capture from the preview carries the new instrumentation.
- **Check a CSS-only fix in headless Chromium first** by offsetting the fixed layer with a `translateY` in a standalone page and taking a screenshot (`/opt/pw-browsers/chromium --headless --screenshot=…` in the cloud environment, where Playwright itself is not installed). It shows seams and placement, not Safari's behaviour, so it does not replace the device test.
- **Measure rendering cost on the device** with Safari Web Inspector: the Layers tab for a layer's memory, Timelines for whether a change triggers layout.
