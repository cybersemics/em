import { Key } from 'webdriverio'
import paste from '../helpers/paste'
import waitForEditable from '../helpers/waitForEditable'

/** Counts the thoughts whose text is exactly the given value. */
const editableCount = (value: string) =>
  browser.execute(
    (value: string) =>
      Array.from(document.querySelectorAll('[data-editable]')).filter(el => el.textContent === value).length,
    value,
  )

/**
 * Waits for exactly the given number of thoughts to have the given text. Reports every thought's text on timeout, so a
 * paste of the wrong clipboard is distinguishable from a paste that did not happen.
 */
const waitForEditableCount = async (value: string, n: number): Promise<void> => {
  try {
    await browser.waitUntil(async () => (await editableCount(value)) === n, { timeout: 10000, interval: 250 })
  } catch {
    const rendered = await browser.execute(() =>
      Array.from(document.querySelectorAll('[data-editable]')).map(el => el.textContent),
    )
    throw new Error(
      `Expected ${n} thoughts to be ${value}, but found ${await editableCount(value)}. Rendered: ${JSON.stringify(rendered)}`,
    )
  }
}

/** Selects the whole text of the thought with the given value, as a drag across it would. */
const selectThoughtText = (value: string) =>
  browser.execute((value: string) => {
    const editable = Array.from(document.querySelectorAll('[data-editable]')).find(el => el.textContent === value)!
    const range = document.createRange()
    range.selectNodeContents(editable)
    window.getSelection()!.removeAllRanges()
    window.getSelection()!.addRange(range)
  }, value)

describe('Copy Cursor', () => {
  // https://github.com/cybersemics/em/issues/6584
  it.skip('copies the cursor when run from the Command Universe', async () => {
    await paste(`
      - a
      - b
    `)

    // Copy the text of b, so that a Copy Cursor that writes nothing leaves b on the clipboard.
    await (await waitForEditable('b')).click()
    await selectThoughtText('b')
    await browser.keys([Key.Command, 'c'])

    // Run Copy Cursor on a from the Command Universe.
    await (await waitForEditable('a')).click()
    await browser.keys([Key.Command, 'p'])
    await (await browser.$('input[aria-label="Search for a command"]')).waitForExist()
    await browser.keys('Copy Cursor'.split(''))
    await browser.keys(Key.Enter)

    // Paste into a new subthought of b, where a copy of a is not a duplicate sibling to be merged.
    await (await waitForEditable('b')).click()
    await browser.keys([Key.Command, Key.Enter])
    await browser.keys([Key.Command, 'v'])

    await waitForEditableCount('a', 2)
  })

  it('copies the cursor with Cmd+C', async () => {
    await paste(`
      - a
      - b
    `)

    // Copy the text of b, so that a Copy Cursor that writes nothing leaves b on the clipboard.
    await (await waitForEditable('b')).click()
    await selectThoughtText('b')
    await browser.keys([Key.Command, 'c'])

    await (await waitForEditable('a')).click()
    await browser.keys([Key.Command, 'c'])

    await (await waitForEditable('b')).click()
    await browser.keys([Key.Command, Key.Enter])
    await browser.keys([Key.Command, 'v'])

    await waitForEditableCount('a', 2)
  })

  // https://github.com/cybersemics/em/issues/3993
  it('copies every selected thought with Cmd+C after Select All', async () => {
    await paste(`
      - a
      - b
      - c
    `)

    // Copy the text of c, so that a Copy Cursor that writes nothing leaves c on the clipboard.
    await (await waitForEditable('c')).click()
    await selectThoughtText('c')
    await browser.keys([Key.Command, 'c'])

    // Select All (Cmd+Alt+A) from a, then copy the selection.
    await (await waitForEditable('a')).click()
    await browser.keys([Key.Command, Key.Alt, 'a'])
    await browser.keys([Key.Command, 'c'])

    // Clear the selection (Escape), so that New Subthought adds one subthought rather than one under each selected thought.
    await browser.keys(Key.Escape)

    // Paste into a new subthought of c.
    await (await waitForEditable('c')).click()
    await browser.keys([Key.Command, Key.Enter])
    await browser.keys([Key.Command, 'v'])

    await waitForEditableCount('a', 2)
    await waitForEditableCount('b', 2)
  })
})
