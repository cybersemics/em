import { page } from '../session'

/** The letters that macOS composes as dead keys with Option on the US layout. Option + `, the other one, is not a letter. */
type DeadKeyLetter = 'e' | 'i' | 'n' | 'u'

/**
 * Presses Option and a letter that macOS composes as a dead key, e.g. Option + N for ˜, the way WebKit dispatches it:
 * the accent is composed into the focused editable first, and the keydown follows while the composition is still in
 * progress. Puppeteer's own key presses are never composed, so they cannot press a dead key.
 */
const pressDeadKey = async (letter: DeadKeyLetter, accent: string) => {
  const code = `Key${letter.toUpperCase()}`
  const client = await page.createCDPSession()
  try {
    await client.send('Input.imeSetComposition', {
      text: accent,
      selectionStart: accent.length,
      selectionEnd: accent.length,
    })
    // modifiers: 1 is Alt (Option). keyCode 229 marks a keydown that the input method is handling.
    await client.send('Input.dispatchKeyEvent', {
      type: 'rawKeyDown',
      modifiers: 1,
      key: accent,
      code,
      windowsVirtualKeyCode: 229,
    })
    await client.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      modifiers: 1,
      key: accent,
      code,
      // the keyCode of a letter is its uppercase character code
      windowsVirtualKeyCode: letter.toUpperCase().charCodeAt(0),
    })
  } finally {
    await client.detach()
  }
}

export default pressDeadKey
