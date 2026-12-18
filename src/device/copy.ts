import { Clipboard } from '@capacitor/clipboard'
import { Capacitor } from '@capacitor/core'
import ClipboardJS from 'clipboard'
import { isSafari } from '../browser'
import { EM_CLIPBOARD_TYPE } from '../constants'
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
  // Async, so that a context without the async Clipboard API, such as an insecure one, rejects rather than throws.
  writeItem: (data: Record<string, string | Blob | Promise<Blob>>) => Promise<void> = async data =>
    navigator.clipboard.write([new ClipboardItem(data)]),
): Promise<void> => {
  /** Writes the text and html, with the marker if withMarker is set. */
  const write = (withMarker: boolean) =>
    writeItem({
      'text/plain': text,
      'text/html': html,
      ...(withMarker ? { [EM_CLIPBOARD_TYPE]: 'true' } : null),
    })
  return write(true)
    .catch(() => write(false))
    .catch(async () => {
      if (Capacitor.isNativePlatform()) await Clipboard.write({ string: await (await text).text() })
    })
}

/** Copies text and html to the clipboard on WebKit: Safari on iOS and macOS, and the iOS and macOS apps.
 *
 * A copy made outside a copy event, such as Copy Cursor run from the Command Center, the Command Universe or the
 * toolbar, has no event to write into, and Copy Cursor prevents the one Cmd+C would fire (see copyCursor). The
 * programmatic copy in copyRichExecCommand would work in Safari during the gesture, which keeps setData() during
 * execCommand('copy') (measured on iOS 26 and 27, and in desktop Safari 18.4, 26.4 and 27.0). But execCommand('copy')
 * returned false 1s after the tap on iOS 17 and 26, so a copy that waits for a pull could not rely on it. The async
 * Clipboard API does work, measured on an iOS device: the html round-trips with underline, strikethrough and colors
 * intact, WebKit only prepending inline style normalization to the outer element.
 *
 * Every WebKit shell refuses a write made too long after the gesture. The Capacitor WebView refused one issued after an
 * await (#3960). Mobile Safari, measured on iOS 17, 26 and 27, accepts one after awaits on resolved promises or a 0ms
 * timer. On iOS 17 it refuses one after an IndexedDB read or a fetch (25 to 90ms), on iOS 26 it accepts those but
 * refuses one 1s after the tap, and on iOS 27 it accepts one for about 5s. Desktop Safari 18.4 and 26.4 refuse a write
 * made 1s after a click, and 27.0 accepts one. A caller that does not know what to copy until something has loaded must
 * therefore use copyDeferred.
 *
 * The EM_CLIPBOARD_TYPE marker is written too. WebKit does not support it as a ClipboardItem type, but it keeps the
 * type's name for a paste from the same origin, which is all a paste checks (measured on iOS 26 and 27, and in desktop
 * Safari 18.4, 26.4 and 27.0). If a write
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
  if (isSafari()) {
    copyRichAsyncClipboard(text, html)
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
 * what the user asked for. In WebKit a clipboard write issued after that wait can be refused: the iOS Capacitor WebView
 * refused one issued after an await, and Safari on iOS 17 refuses one issued after a wait as short as an IndexedDB
 * read (see copyRichAsyncClipboard). So in Safari, on iOS and macOS, the write is registered now, in the same task as
 * the gesture, and satisfied from `content` once it resolves (#3960). Safari accepted such a write with its content
 * arriving 1s later, on iOS 17, 26 and 27 and in desktop Safari 18.4, 26.4 and 27.0. Every other platform waits for
 * the content and takes its usual path, none of them being gesture-bound.
 *
 * The iOS and desktop Safari copy tests copy thoughts that are already loaded, so removing the deferral would leave CI
 * green while breaking copy formatting in the app, and in Safari for a copy that has to pull.
 */
export const copyDeferred = (content: Promise<{ text: string; html: string }>): void => {
  if (isSafari()) {
    writeAsyncClipboard(
      content.then(({ text }) => new Blob([text], { type: 'text/plain' })),
      content.then(({ html }) => new Blob([html], { type: 'text/html' })),
    )
  } else {
    content.then(({ text, html }) => copyRich(text, html))
  }
}

export default copy
