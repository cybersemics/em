import { Clipboard } from '@capacitor/clipboard'
import { Capacitor } from '@capacitor/core'
import ClipboardJS from 'clipboard'
import { isSafari, isTouch } from '../browser'
import { EM_CLIPBOARD_TYPE } from '../constants'
import { registerReset } from '../stores/ministore'
import * as selection from './selection'

interface CopyOptions {
  /** Rich text/html representation written alongside the plain text. When provided, the clipboard is written deterministically (text/plain + text/html, plus the EM_CLIPBOARD_TYPE marker) rather than relying on the browser's native copy event. */
  html?: string
}

/** Copies text and html (plus the EM_CLIPBOARD_TYPE marker) to the clipboard using a focused, visually-hidden
 * contenteditable and a programmatic execCommand('copy'). The setData() calls write the exact text/plain,
 * text/html, and EM_CLIPBOARD_TYPE marker. Used on every non-Safari browser: Chrome (and Chromium, including the
 * Puppeteer automation that the e2e suite relies on) honors setData() during a programmatic copy.
 */
const copyRichExecCommand = (text: string, html: string): void => {
  const selectionState = selection.save()

  /** Writes the plain text, html, and EM_CLIPBOARD_TYPE marker onto the copy event. */
  const onCopy = (e: ClipboardEvent) => {
    e.preventDefault()
    e.clipboardData?.setData('text/plain', text)
    e.clipboardData?.setData('text/html', html)
    // Mark the source as em so the paste handler keeps its formatting and colors.
    e.clipboardData?.setData(EM_CLIPBOARD_TYPE, 'true')
  }

  // Render the html into a focused, visually-hidden contenteditable so the browser copies genuine rich content.
  const container = document.createElement('div')
  container.setAttribute('contenteditable', 'true')
  container.innerHTML = html
  container.style.position = 'fixed'
  container.style.top = '0'
  container.style.left = '0'
  container.style.width = '1px'
  container.style.height = '1px'
  container.style.opacity = '0'
  container.style.overflow = 'hidden'
  container.style.pointerEvents = 'none'
  container.style.whiteSpace = 'pre-wrap'
  container.setAttribute('aria-hidden', 'true')
  document.body.appendChild(container)
  container.focus()
  selection.selectNode(container)

  document.addEventListener('copy', onCopy, true)
  document.execCommand('copy')
  document.removeEventListener('copy', onCopy, true)

  if (container.parentNode) document.body.removeChild(container)
  selection.restore(selectionState)
}

/** Copies text and html to the clipboard on desktop Safari.
 *
 * Safari ignores setData() during a programmatic execCommand('copy'), so the rich path used on Chrome does not
 * work here. However, Copy Cursor runs on the Cmd+C keydown with permitDefault, so the browser fires its own
 * genuine, user-
 * initiated copy event — and Safari *does* honor setData() in that event. The Editable's onCopy handler
 * (useOnCopy) handles it when an editable is focused, but with a multicursor the copy event targets <body>
 * (no editable is focused), so useOnCopy never runs and the browser serializes the empty collapsed selection
 * to an empty document — the root cause of #3993 on Safari.
 *
 * To handle the copy regardless of which element is focused, we register a capture-phase document listener
 * that intercepts the user-initiated copy event, preventDefault()s the empty serialization, and writes the
 * exact text/plain, text/html, and EM_CLIPBOARD_TYPE marker — all honored by Safari because the event is user-initiated.
 *
 * Crucially, Safari dispatches the Cmd+C copy event on a later task than setTimeout(0), so the listener must
 * stay registered well beyond the current tick. It removes itself as soon as the copy event fires, and a
 * generous timeout removes it otherwise (e.g. the command was triggered from the command palette, which fires
 * no copy event) so it cannot affect an unrelated later copy. If copyRichSafari is called again before the
 * previous listener has fired or timed out, the previous listener and its timeout are cancelled first so that
 * only the latest text is written.
 */
// Tracks the pending Safari copy listener/timeout so a later copyRichSafari call can cancel it before registering a new one.
let pendingSafariCopy: { onCopy: (e: ClipboardEvent) => void; timeoutId: ReturnType<typeof setTimeout> } | null = null

/** Removes the pending Safari copy listener and clears its fallback timeout. Idempotent. */
const clearPendingSafariCopy = (): void => {
  if (!pendingSafariCopy) return
  clearTimeout(pendingSafariCopy.timeoutId)
  document.removeEventListener('copy', pendingSafariCopy.onCopy, true)
  pendingSafariCopy = null
}

// A pending listener outlives the test that registered it, and jsdom takes the Safari path, so remove it at every test
// boundary rather than let it intercept a copy event in the next test.
registerReset(clearPendingSafariCopy)

/** Copies text and html to the clipboard on Safari/WebKit via a capture-phase document copy listener (see comment above). */
const copyRichSafari = (text: string, html: string): void => {
  // Cancel any pending listener/timeout from a previous invocation so only the latest copy is written.
  clearPendingSafariCopy()

  /** Writes the plain text, html, and EM_CLIPBOARD_TYPE marker onto the user-initiated copy event. */
  const onCopy = (e: ClipboardEvent) => {
    clearPendingSafariCopy()
    e.preventDefault()
    e.clipboardData?.setData('text/plain', text)
    e.clipboardData?.setData('text/html', html)
    // Mark the source as em so the paste handler keeps its formatting and colors.
    e.clipboardData?.setData(EM_CLIPBOARD_TYPE, 'true')
  }

  // Capture phase so the listener runs even when the copy event targets <body> (multicursor has no focused editable).
  document.addEventListener('copy', onCopy, true)

  // Safari dispatches the Cmd+C copy event on a later task, so keep the listener alive for a generous window.
  // onCopy self-cancels on the first copy event; this timeout only clears the listener if no copy event ever
  // arrives (e.g. the command was triggered from the command palette) so it cannot affect an unrelated later copy.
  const timeoutId = setTimeout(clearPendingSafariCopy, 1000)
  pendingSafariCopy = { onCopy, timeoutId }
}

/** Copies plain text to the clipboard, via the native plugin in the Capacitor app and a programmatic ClipboardJS execCommand('copy') elsewhere. */
const copyPlain = (text: string): void => {
  const selectionState = selection.save()
  if (Capacitor.isNativePlatform()) {
    Clipboard.write({ string: text })
  } else {
    const dummyButton = document.createElement('button')
    const clipboard = new ClipboardJS(dummyButton, { text: () => text })
    dummyButton.click()
    clipboard.destroy()
  }
  selection.restore(selectionState)
}

/**
 * Writes text and html through the async Clipboard API with the EM_CLIPBOARD_TYPE marker, and again without it if that
 * write is rejected. The values may be promises, for a write that is registered before its content is known.
 *
 * If the write without the marker is rejected too, the app copies the plain text through the Capacitor Clipboard
 * plugin, which writes natively rather than through WebKit, so whatever refused the write does not apply to it. Mobile
 * Safari has no such fallback. Measured on iOS 17, 26 and 27, a plain-text write through the async API, or through
 * execCommand('copy'), was refused in every case where the write without the marker was, since what decided was when
 * the write was made rather than what it held.
 *
 * @param writeItem Writes the data of one ClipboardItem. A test passes its own, since jsdom has no Clipboard API.
 */
export const writeAsyncClipboard = (
  text: Blob | Promise<Blob>,
  html: Blob | Promise<Blob>,
  writeItem: (data: Record<string, Blob | Promise<Blob>>) => Promise<void> = data =>
    navigator.clipboard.write([new ClipboardItem(data)]),
): Promise<void> => {
  /** Writes the text and html, with the marker if withMarker is set. */
  const write = (withMarker: boolean) =>
    writeItem({
      'text/plain': text,
      'text/html': html,
      ...(withMarker ? { [EM_CLIPBOARD_TYPE]: new Blob(['true'], { type: 'text/em' }) } : null),
    })
  return write(true)
    .catch(() => write(false))
    .catch(async () => {
      if (Capacitor.isNativePlatform()) await Clipboard.write({ string: await (await text).text() })
    })
}

/** Copies text and html to the clipboard on mobile WebKit — mobile Safari and the iOS Capacitor app.
 *
 * Neither rich path above is used here. The copy is triggered by a Command Center tap rather than Cmd+C, so no
 * user-initiated copy event fires for copyRichSafari to intercept. The programmatic copy in copyRichExecCommand works
 * in mobile Safari during the tap, where Safari on iOS 26 and 27 keeps setData() during execCommand('copy') (measured,
 * despite the comment on copyRichSafari). But execCommand('copy') returned false 1s after the tap on iOS 17 and 26, so
 * a copy that waits for a pull could not rely on it. The async Clipboard API does work, measured on an iOS device: the
 * html round-trips with underline, strikethrough and colors intact, WebKit only prepending inline style normalization
 * to the outer element.
 *
 * Both shells refuse a write made too long after the tap. The Capacitor WebView refused one issued after an await
 * (#3960). Mobile Safari, measured on iOS 17, 26 and 27, accepts one after awaits on resolved promises or a 0ms timer.
 * On iOS 17 it refuses one after an IndexedDB read or a fetch (25 to 90ms), on iOS 26 it accepts those but refuses one
 * 1s after the tap, and on iOS 27 it accepts one for about 5s. A caller that does not know what to copy until something
 * has loaded must therefore use copyDeferred.
 *
 * The EM_CLIPBOARD_TYPE marker is written too. WebKit does not support it as a ClipboardItem type, but it keeps the
 * type's name for a paste from the same origin, which is all a paste checks (measured on iOS 26 and 27). If a write
 * with it is ever rejected, it is written again without it. The copy without it keeps its formatting, but a paste
 * reads it as HTML from outside em and drops its colors, so the iOS copy test runs on the newest iOS in CI as well as
 * on the suite's default device.
 */
const copyRichAsyncClipboard = (text: string, html: string): void => {
  writeAsyncClipboard(new Blob([text], { type: 'text/plain' }), new Blob([html], { type: 'text/html' }))
}

/** Copies text and html (plus the EM_CLIPBOARD_TYPE marker) to the clipboard for a
 * rich (structured) copy. Each branch exists because the mechanism below it is the only one that platform
 * honors; see the comment on each.
 */
const copyRich = (text: string, html: string): void => {
  if (isSafari() && isTouch) {
    copyRichAsyncClipboard(text, html)
  } else if (isSafari()) {
    copyRichSafari(text, html)
  } else {
    // Chromium, which includes the Android Capacitor WebView and the Puppeteer automation the e2e suite uses.
    copyRichExecCommand(text, html)
  }
}

/** Copies a string to the clipboard. When html is provided, also writes text/html so that structured content pastes correctly, including on the mobile platforms whose clipboard previously carried plain text alone. */
const copy = (text: string, { html }: CopyOptions = {}): void => {
  if (html != null) {
    copyRich(text, html)
  } else {
    copyPlain(text)
  }
}

/** Copies content that is not known yet, for a caller that must wait for something to load before it can export
 * what the user asked for. A clipboard write issued after that wait can be refused: the iOS Capacitor WebView refused
 * one issued after an await, and mobile Safari on iOS 17 refuses one issued after a wait as short as an IndexedDB read
 * (see copyRichAsyncClipboard). So the write is registered now, in the same task as the gesture, and satisfied from
 * `content` once it resolves (#3960). Mobile Safari accepted such a write with its content arriving 1s later, on iOS
 * 17, 26 and 27. Every other platform waits for the content and takes its usual path, none of them being
 * gesture-bound.
 *
 * The iOS copy test copies thoughts that are already loaded, so removing the deferral would leave CI green while
 * breaking copy formatting in the app, and in mobile Safari for a copy that has to pull.
 */
export const copyDeferred = (content: Promise<{ text: string; html: string }>): void => {
  if (isSafari() && isTouch) {
    writeAsyncClipboard(
      content.then(({ text }) => new Blob([text], { type: 'text/plain' })),
      content.then(({ html }) => new Blob([html], { type: 'text/html' })),
    )
  } else {
    content.then(({ text, html }) => copyRich(text, html))
  }
}

export default copy
