import path from 'path'
import { KnownDevices } from 'puppeteer'
import newThoughtCommand from '../../../commands/newThought'
import { AlertText, TIMEOUT_LONG_PRESS_THOUGHT } from '../../../constants'
import sleep from '../../../util/sleep'
import configureSnapshots from '../configureSnapshots'
import click from '../helpers/click'
import clickNote from '../helpers/clickNote'
import clickThought from '../helpers/clickThought'
import command from '../helpers/command'
import deviceEmulation from '../helpers/deviceEmulation'
import dragAndDropThought from '../helpers/dragAndDropThought'
import exportThoughts from '../helpers/exportThoughts'
import gesture from '../helpers/gesture'
import getEditingText from '../helpers/getEditingText'
import hideHUD from '../helpers/hideHUD'
import longPressThought from '../helpers/longPressThought'
import longPressWord from '../helpers/longPressWord'
import paste from '../helpers/paste'
import press from '../helpers/press'
import screenshot from '../helpers/screenshot'
import scrollTo from '../helpers/scrollTo'
import setSelection from '../helpers/setSelection'
import simulateDragAndDrop from '../helpers/simulateDragAndDrop'
import waitForAlert from '../helpers/waitForAlert'
import waitForEditable from '../helpers/waitForEditable'
import waitForSelector from '../helpers/waitForSelector'
import withDebugLog from '../helpers/withDebugLog'
import { page } from '../session'

// TODO: Why do the uncle tests fail with the default threshold of 0.18?
// 'd' fails with slight rendering differences for some reason.
// Temporarily increase the failure threshold.
// Hardcoding the opacity transition to 0 in Subthought.tsx does not help, so durations are not the problem.
// puppeteer-screen-recorder does not reveal any active animations.
// Adding sleep(1000) before the snapshot does not help.
const UNCLE_DIFF_THRESHOLD = 0.4

// Override EXPAND_HOVER_DELAY
const MOCK_EXPAND_HOVER_DELAY = 100

expect.extend({
  toMatchImageSnapshot: configureSnapshots({ fileName: path.basename(__filename).replace('.ts', '') }),
})

vi.setConfig({ testTimeout: 60000, hookTimeout: 20000 })

/**
 * Waits until the element with the given text content is not visible in the UI, i.e. unmounted, or hidden by display: none, visibility: hidden, or opacity: 0 on itself or any ancestor.
 *
 * Poll because hover-collapse happens asynchronously. It only occurs after the hover delay expires and React finishes rendering, so a fixed sleep can be flaky on CI.
 *
 * @param text The exact text content to search for.
 * @param selector The CSS selector to search within (defaults to '[data-editable]', which selects thoughts).
 * @throws If the element is still visible after the timeout.
 */
const waitUntilElementNotVisible = async (text: string, selector = '[data-editable]'): Promise<void> => {
  // match the waitForEditable timeout, which accounts for parallel test load
  const timeout = 6000
  await page
    .waitForFunction(
      (text, selector) => {
        const elements = Array.from(document.querySelectorAll(selector))
        const element = elements.find(el => el.innerHTML === text)

        // If element doesn't exist, it's not visible
        if (!element) return true

        // Check if the element or any of its ancestors has display: none, visibility: hidden, or opacity: 0
        let currentNode: Element | null = element
        while (currentNode) {
          const style = window.getComputedStyle(currentNode)
          if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
            return true
          }
          // Move up to parent node
          currentNode = currentNode.parentElement
        }

        return false
      },
      { timeout },
      text,
      selector,
    )
    .catch(() => {
      throw new Error(`Element "${text}" is still visible after ${timeout}ms. Expected it to be hidden or unmounted.`)
    })
}
/* From jest-image-snapshot README:
    
  Jest supports automatic retries on test failures. This can be useful for browser screenshot tests which tend to have more frequent false positives. Note that when using jest.retryTimes you'll have to use a unique customSnapshotIdentifier as that's the only way to reliably identify snapshots.

*/

describe('drag', () => {
  beforeEach(hideHUD)

  it('Alert', async () => {
    await paste(`
      - a
      - b
      - c
      - d
    `)

    await dragAndDropThought('a', null, { hold: true, position: 'none', showAlert: true })

    const image = await screenshot()
    expect(image).toMatchImageSnapshot()
  })

  it('DragAndDropThought', async () => {
    await paste(`
      - a
      - b
      - c
      - d
    `)

    await dragAndDropThought('a', 'd', { hold: true, position: 'after' })

    const image = await screenshot()
    expect(image).toMatchImageSnapshot()
  })

  // https://github.com/cybersemics/em/issues/6504
  it.each([
    [
      'a literal note',
      `
      - a
        - =note
          - Note
      - b
    `,
      `
- b
- a
  - =note
    - Note
`,
    ],
    [
      'a path-based note',
      `
      - a
        - =note
          - =path
            - c
        - c
          - Note
      - b
    `,
      `
- b
- a
  - =note
    - =path
      - c
  - c
    - Note
`,
    ],
    [
      'an inherited note',
      `
      - p
        - =children
          - =note
            - Note
        - a
        - b
    `,
      `
- p
  - =children
    - =note
      - Note
  - b
  - a
`,
    ],
  ])('drags a thought after the caret was in %s', async (_description, text, expected) => {
    await paste(text)
    await clickNote('Note')
    // Move the caret with a second click, inside the note that already has it.
    await click('[aria-label="note-editable"]', { offset: 1 })
    expect(await page.evaluate(() => window.getSelection()?.focusOffset)).toBe(1)

    await dragAndDropThought('b', 'a', { position: 'before' })

    expect(await exportThoughts()).toBe(expected)

    // A drag does not leave the note, so the caret returns to where it was in the note once the drag ends.
    await page.waitForFunction(() => document.activeElement?.matches('[contenteditable="true"]'))
    expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('note-editable')
    expect(await page.evaluate(() => window.getSelection()?.focusOffset)).toBe(1)
  })

  // https://github.com/cybersemics/em/issues/5229
  it('cancels a drop on the dragged thought own position', async () => {
    await paste(`
      - aaa
      - bbb
      - ccc
    `)

    await clickThought('aaa')

    // hover the drop target directly below aaa, i.e. aaa's own position
    await dragAndDropThought('aaa', 'aaa', { hold: true, position: 'after' })

    // release on the same drop target
    await dragAndDropThought('aaa', 'aaa', { position: 'after', skipMouseDown: true })

    const exported = await exportThoughts()
    expect(exported).toBe(`
- aaa
- bbb
- ccc
`)

    // moveThought throws "afterId must be null or a child of the destination context" if the no-op drop is not
    // cancelled. The error escapes to the window and is shown in the error banner, and the outline above is unchanged
    // either way, so also check that no banner is showing now that the drop has been processed.
    const errorBanner = await page.evaluate(() => document.querySelector('[role="alert"]')?.textContent ?? null)
    expect(errorBanner).toBeNull()
  })

  it('DropChild', async () => {
    await paste(`
      - a
      - b
      - c
      - d
    `)

    await dragAndDropThought('a', 'b', { hold: true, position: 'child' })

    const image = await screenshot()
    expect(image).toMatchImageSnapshot()
  })

  it('DropEnd', async () => {
    await paste(`
      - x
      - a
        - b
        - c
    `)

    await clickThought('a')

    await dragAndDropThought('x', 'c', { hold: true, position: 'after' })

    const image = await screenshot()
    expect(image).toMatchImageSnapshot()
  })

  it('DropUncle', async () => {
    await paste(`
      - a
        - b
          - c
            - x
          - d
        - e
    `)

    await clickThought('b')
    await clickThought('c')
    await dragAndDropThought('c', 'e', { hold: true, position: 'before', dropUncle: true })

    const image = await screenshot()
    expect(image).toMatchImageSnapshot({
      customDiffConfig: {
        threshold: UNCLE_DIFF_THRESHOLD,
      },
    })
  })

  it('drop hover after table', async () => {
    await paste(`
      - x
      - a
        - =view
          - Table
        - =pin
          - true
        - b
          - c
        - d
          - e
    `)

    await clickThought('x')
    await dragAndDropThought('x', 'd', { hold: true, position: 'after', dropUncle: true })

    const image = await screenshot()
    expect(image).toMatchImageSnapshot()
  })

  it('drop hover after column two thought', async () => {
    await paste(`
      - x
      - a
        - =view
          - Table
        - =pin
          - true
        - b
          - c
        - d
          - e
    `)

    await clickThought('x')
    await dragAndDropThought('x', 'c', { hold: true, position: 'after' })

    const image = await screenshot()
    expect(image).toMatchImageSnapshot()
  })

  it('drop hover after table column one', async () => {
    await paste(`
      - x
      - a
        - =view
          - Table
        - =pin
          - true
        - b
          - c
        - d
          - e
    `)

    await clickThought('x')
    await dragAndDropThought('x', 'd', { hold: true, position: 'after' })

    const image = await screenshot()
    expect(image).toMatchImageSnapshot()
  })

  it('drop hover after first thought of column one', async () => {
    await paste(`
      - x
      - a
        - =view
          - Table
        - =pin
          - true
        - b
          - c
        - d
          - e
    `)

    await simulateDragAndDrop({ drop: true })

    await clickThought('x')
    await dragAndDropThought('x', 'd', { hold: true, position: 'before' })

    const image = await screenshot()
    expect(image).toMatchImageSnapshot()
  })

  it('drop hover of first child of col2', async () => {
    await paste(`
    - x
    - a
      - =view
        - Table
      - =pin
      - b
        - c
          - =pin
          - d
    `)

    await clickThought('x')
    await dragAndDropThought('x', 'd', { hold: true, position: 'before' })

    const image = await screenshot()
    expect(image).toMatchImageSnapshot()
  })

  it('drop target last child in cliff', async () => {
    await paste(`
      - a
        - b
          - c
            - d
              - e
              - f
      - x
    `)

    await simulateDragAndDrop({ drop: true })

    await clickThought('a')
    await clickThought('b')
    await dragAndDropThought('e', 'f', { hold: true, position: 'after' })

    const image = await screenshot()
    expect(image).toMatchImageSnapshot()
  })

  it('drop target last visible child', async () => {
    await paste(`
      - a
      - b
      - c
    `)

    await simulateDragAndDrop({ drop: true })

    await dragAndDropThought('b', 'c', { hold: true, position: 'after' })

    const image = await screenshot()
    expect(image).toMatchImageSnapshot()
  })

  it('should show alert', async () => {
    await paste(`
      - a
      - b
    `)

    // First, drag thought 'a' after thought 'b' (resulting in b followed by a)
    await dragAndDropThought('a', 'b', {
      position: 'after',
      showAlert: true,
    })

    await dragAndDropThought('a', null, {
      hold: true,
      position: 'none',
      showAlert: true,
    })

    const image = await screenshot()
    expect(image).toMatchImageSnapshot()
  })

  it('renders destination link in moved alert', async () => {
    await paste(`
      - a
        - b
      - c
      - d
    `)

    await press('Escape')

    await dragAndDropThought('d', 'a', {
      position: 'child',
      showAlert: true,
    })

    await waitForAlert('"d" moved to "a"')

    const destinationLinkText = await page.$eval(
      '[data-testid=alert-content] [data-thought-link]',
      el => el.textContent,
    )
    expect(destinationLinkText).toBe('a')

    await page.click('[aria-label=nav] [data-testid=home] a')
    await page.waitForFunction(() => !document.querySelector('[data-editing=true] [data-editable]'))
    expect(await getEditingText()).toBeUndefined()

    await page.click('[data-testid=alert-content] [data-thought-link]')
    expect(await getEditingText()).toBe('a')
  })

  // https://github.com/cybersemics/em/issues/5856
  it('names an empty thought as empty thought in moved alert', async () => {
    await paste(`
      - a
        - =pin
          - true
        -
      -
        - =pin
          - true
        - c
    `)

    await press('Escape')

    // the empty thought under a is the first empty thought
    await dragAndDropThought('', 'c', {
      position: 'after',
      showAlert: true,
    })

    await waitForAlert('moved to')

    const alertText = await page.$eval('[data-testid=alert-content]', el => el.textContent)
    expect(alertText).toBe('Empty thought moved to empty thought.')

    const destinationLinkText = await page.$eval(
      '[data-testid=alert-content] [data-thought-link]',
      el => el.textContent,
    )
    expect(destinationLinkText).toBe('empty thought')
  })

  it('should allow dropping before first thought in table row', async () => {
    await paste(`
      - x
      - a
        - =view
          - Table
        - =pin
          - true
        - b
          - c
        - d
          - e
    `)

    await dragAndDropThought('x', 'e', { hold: true, position: 'before' })

    const image = await screenshot()
    expect(image).toMatchImageSnapshot()
  })

  it('holding the mouse on a bullet highlights it, ready to drag', async () => {
    await paste('- a')
    await waitForEditable('a')

    // Only the bullet carries longPressProps on desktop — Thought gives them to the editable just when isTouch — so
    // this is the whole of the mouse route into DragHold, and nothing else covered it.
    const bullet = await page.$('[aria-label="bullet"]')
    if (!bullet) throw new Error('Bullet not found.')
    const boundingBox = await bullet.boundingBox()
    if (!boundingBox) throw new Error('Bullet has no bounding box.')

    await page.mouse.move(boundingBox.x + boundingBox.width / 2, boundingBox.y + boundingBox.height / 2)
    await page.mouse.down()
    // waitForFunction resolves to a JSHandle, so collapse it to a boolean rather than asserting on the handle
    const highlighted = await page.waitForFunction(
      (el: Element) => el.getAttribute('data-highlighted') === 'true',
      { timeout: 5000 },
      bullet,
    )

    await page.mouse.up()

    expect(highlighted).toBeTruthy()
  })
})

describe('drop', () => {
  beforeEach(hideHUD)

  // TODO: Fails intermittently due to hold: false
  // See previous attempts to fix: https://github.com/cybersemics/em/pull/2701
  it.skip('DragAndDropThought', async () => {
    await simulateDragAndDrop({ drag: true, drop: true })

    await paste(`
      - a
      - b
      - c
      - d
    `)

    await dragAndDropThought('a', 'd', { position: 'after' })

    const image = await screenshot()
    expect(image).toMatchImageSnapshot()
  })

  // On main a note is drawn inside the row of the thought it belongs to, so a drop on the note is a drop on that thought (#5491).
  it('places a thought dropped on a note before the thought the note belongs to', async () => {
    await paste(`
      - a
      - b
      - c
        - =note
          - Note C
      - d
    `)

    await dragAndDropThought('a', 'Note C', { position: 'before', hold: true })

    // The drop hover is drawn above the thought the note belongs to, in its row, rather than between the thought and its note.
    await waitForSelector('[data-testid="drop-hover"]')
    expect(
      await page.$$eval('[data-testid="drop-hover"]', hovers =>
        hovers.map(hover => hover.closest('[aria-label="child"]')?.querySelector('[data-editable]')?.textContent),
      ),
    ).toEqual(['c'])

    await page.mouse.up()

    expect(await exportThoughts()).toBe(`
- b
- a
- c
  - =note
    - Note C
- d
`)
  })

  describe('drop targets', () => {
    it('DragAndDropThought and DropChild', async () => {
      await simulateDragAndDrop({ drop: true })
      await paste(`
        - a
        - b
        - c
        - d
      `)

      const image = await screenshot()
      expect(image).toMatchImageSnapshot()
    })

    it('DropEnd', async () => {
      await simulateDragAndDrop({ drop: true })
      await paste(`
        - a
          - b
            - c
      `)

      await dragAndDropThought('c', 'c', { hold: true, position: 'after' })

      const image = await screenshot()
      expect(image).toMatchImageSnapshot()
    })

    it('DropUncle', async () => {
      await simulateDragAndDrop({ drop: true })
      await paste(`
        - a
          - b
            - c
              - x
            - d
          - e
      `)

      await clickThought('b')
      await clickThought('c')

      const image = await screenshot()
      expect(image).toMatchImageSnapshot({
        customDiffConfig: {
          threshold: UNCLE_DIFF_THRESHOLD,
        },
      })
    })
  })

  // https://github.com/cybersemics/em/issues/5089
  it('drops a thought dragged out of a cyclic context', async () => {
    await paste(`
      - a
        - m
          - x
      - b
        - m
          - y
    `)

    await clickThought('a')
    await clickThought('m')
    await command('toggleContextView')
    // move the cursor to the cyclic context a/m~/a so that x is rendered
    await press('ArrowDown')
    await waitForEditable('x')

    await dragAndDropThought('x', 'm', { position: 'before' })

    const exported = await exportThoughts()
    expect(exported).toBe(`
- a
  - x
  - m
- b
  - m
    - y
`)
  })
})

/* Multiple drop hovers pinned in a single snapshot for comparison of their relative position and width.
   testFlags.pinDropHovers keeps each drop hover visible after it has been hovered during a drag, so a
   single screenshot can capture more than one. The drop hover colors alternate by depth, which visually
   distinguishes the pinned bars. See: https://github.com/cybersemics/em/issues/3115. */
describe('pinned drop hovers', () => {
  beforeEach(hideHUD)

  it('DropChild of d and DropEnd after d', async () => {
    await paste(`
      - x
      - a
        - b
        - c
        - d
    `)

    await simulateDragAndDrop({ pinDropHovers: true })

    await clickThought('a')

    // hover the DropChild of the leaf thought d (drop as a child of d)
    await dragAndDropThought('x', 'd', { hold: true, position: 'child' })

    // then hover the DropEnd at the end of a's children (drop as a sibling after d)
    await dragAndDropThought('x', 'd', { hold: true, position: 'after', skipMouseDown: true })

    const image = await screenshot()
    expect(image).toMatchImageSnapshot()
  })

  it('cliff DropEnd and root sibling ThoughtDrop', async () => {
    // pin a and b open so that c is visible without the cursor, creating a multi-level cliff below c
    await paste(`
      - x
      - a
        - =pin
          - true
        - b
          - =pin
            - true
          - c
      - d
    `)

    await simulateDragAndDrop({ pinDropHovers: true })

    // hover the cliff DropEnd below the deepest thought c
    await dragAndDropThought('x', 'c', { hold: true, position: 'after' })

    // then hover the ThoughtDrop before the root thought d
    await dragAndDropThought('x', 'd', { hold: true, position: 'before', skipMouseDown: true })

    const image = await screenshot()
    expect(image).toMatchImageSnapshot()
  })
})

describe('hover expansion', () => {
  beforeEach(async () => {
    await hideHUD()

    // inject MOCK_EXPAND_HOVER_DELAY
    await page.evaluate(value => {
      window.em.testFlags.expandHoverDelay = value
    }, MOCK_EXPAND_HOVER_DELAY)
  })

  // Clean up after each test by releasing the mouse button
  afterEach(async () => {
    // Release mouse button if it's still down
    await page.mouse.up()

    // TODO: "collapses nested thoughts when dragging away" fails intermittently with 10ms
    await sleep(100)
  })

  it('expands a thought on hover down during drag', async () => {
    await paste(`
        - A
          - A1
          - A2
        - B
        - C
        `)

    // Start dragging thought C
    await dragAndDropThought('C', 'A', { hold: true, position: 'child' })

    // Wait for the expansion to commit before starting the next drag.
    await waitForEditable('A1')

    // Verify that A1 and A2 are visible (A has expanded)
    const a1Editable = await waitForEditable('A1')
    const a2Editable = await waitForEditable('A2')

    expect(a1Editable).toBeTruthy()
    expect(a2Editable).toBeTruthy()
  })

  it('collapses a thought when dragging away', async () => {
    await paste(`
          - A
            - A1
            - A2
          - B
          - C
          `)
    // First expand thought A by dragging over it
    await dragAndDropThought('C', 'A', { hold: true, position: 'child' })

    // Wait for the expansion to commit before starting the next drag.
    await waitForEditable('A1')

    // Now drag to thought B instead
    await dragAndDropThought('C', 'B', { hold: true, position: 'after', skipMouseDown: true })

    // Verify that A1 and A2 are no longer visible (A has collapsed)
    await waitUntilElementNotVisible('A1')
    await waitUntilElementNotVisible('A2')
  })

  it('collapses nested thoughts when dragging away', async () => {
    await paste(`
    - A
      - A1
        - A1-1
        - A1-2
      - A2
    - B
    - C
    `)

    // First expand thought A by dragging over it
    await dragAndDropThought('C', 'A', { hold: true, position: 'child' })

    // Wait for the expansion to commit before starting the next drag.
    await waitForEditable('A1')

    // Now move to A1 using the dragAndDropThought function with skipMouseDown
    await dragAndDropThought('C', 'A1', { hold: true, position: 'child', skipMouseDown: true })

    // Verify that A1-1 and A1-2 are visible (A1 has expanded)
    const a11Editable = await waitForEditable('A1-1')
    const a12Editable = await waitForEditable('A1-2')

    expect(a11Editable).toBeTruthy()
    expect(a12Editable).toBeTruthy()

    // Now drag to A2
    await dragAndDropThought('C', 'A2', { hold: true, position: 'child', skipMouseDown: true })

    // Verify that A1-1 and A1-2 are no longer visible (A1 has collapsed)
    await waitUntilElementNotVisible('A1-1')
    await waitUntilElementNotVisible('A1-2')

    // Now drag completely away to B
    await dragAndDropThought('C', 'B', { hold: true, position: 'after', skipMouseDown: true })

    // Verify that all A's children (A1 and A2) are no longer visible (A has collapsed)
    await waitUntilElementNotVisible('A1')
    await waitUntilElementNotVisible('A2')
  })
})

describe('mobile only', () => {
  // Android, where the caret exemption is limited to an empty thought. On iOS Safari it covers every caret (#3763).
  deviceEmulation.useForSuite(KnownDevices['Pixel 5'])

  it('does not start a long press when the press lands on the caret of an empty thought', async () => {
    // Records the Debug Log to diagnose an intermittent CI failure (#5762). Remove once the flake is fixed.
    await withDebugLog(async () => {
      await paste('- hello world')
      const textEditable = await waitForEditable('hello world')
      await gesture(newThoughtCommand)
      const emptyEditable = (await waitForEditable('')).asElement()
      if (!emptyEditable) throw new Error('Empty editable not found.')

      const boundingBox = await emptyEditable.boundingBox()
      if (!boundingBox) throw new Error('Editable has no bounding box.')

      // An empty thought renders its caret at the start of its content, so the left inside edge is a press on it. The
      // bullet overlaps the editable's first 2px and takes a touch there, which is a press on the bullet, not the caret.
      await page.touchscreen.touchStart(boundingBox.x + 4, boundingBox.y + boundingBox.height / 2)
      // A long press that must NOT happen offers nothing to wait for, so hold well past the delay that would start one.
      await sleep(TIMEOUT_LONG_PRESS_THOUGHT * 2)
      // Read the highlight while the finger is still down; releasing clears it and would pass either way.
      const highlighted = await emptyEditable.evaluate(el =>
        el.parentElement
          ?.closest('[aria-label="thought-container"]')
          ?.querySelector('[aria-label="bullet"]')
          ?.getAttribute('data-highlighted'),
      )
      await page.touchscreen.touchEnd()

      expect(highlighted).not.toBe('true')

      // The same press on the caret of a thought with text still starts a long press, since a long press there selects
      // a word and the menu is reachable that way. longPressThought throws if the bullet never highlights.
      await clickThought('hello world')
      // Focus the editable before selecting, otherwise the browser discards the selection on a
      // non-focused contenteditable under mobile emulation.
      await page.evaluate(() =>
        (document.querySelector('[data-editing=true] [data-editable]') as HTMLElement | null)?.focus(),
      )
      await setSelection(0, 0)
      await longPressThought(textEditable, { edge: 'left' })
    })
  })

  // https://github.com/cybersemics/em/issues/5976
  it('long press on a word in the thought text starts drag-and-drop instead of selecting the word', async () => {
    await paste(`
      - Second thought with several words in it
      - Third thought here
    `)
    const source = await waitForEditable('Second thought with several words in it')
    const target = await waitForEditable('Third thought here')

    const finger = await longPressWord(source, 'thought')

    // read while the finger is still down, when the native word selection would be shown
    const selectedText = await page.evaluate(() => window.getSelection()?.toString())
    expect(selectedText).toBe('')

    const targetBox = await target.asElement()?.boundingBox()
    if (!targetBox) throw new Error('Target thought has no bounding box.')
    const steps = 10
    for (let i = 1; i <= steps; i++) {
      await page.touchscreen.touchMove(
        finger.x + ((targetBox.x + 20 - finger.x) * i) / steps,
        finger.y + ((targetBox.y + targetBox.height / 2 - finger.y) * i) / steps,
      )
    }

    await page.waitForSelector('body[data-drag-in-progress="true"]', { timeout: 5000 }).catch(async () => {
      const dragHold = await page.evaluate(() => document.body.dataset.dragHold)
      throw new Error(`Drag-and-drop did not start when the finger moved (data-drag-hold="${dragHold}").`)
    })
    await page.touchscreen.touchEnd()
  })
})

describe('scroll at edge', () => {
  deviceEmulation.useForSuite(KnownDevices['iPhone 15 Pro'])

  // https://github.com/cybersemics/em/issues/6281
  it('keeps dragging while the page scrolls at the bottom edge, and stops scrolling when the finger leaves the edge', async () => {
    await paste(Array.from({ length: 40 }, (_, i) => `- ${i + 1}`).join('\n'))
    await waitForEditable('40')
    await page.evaluate(() => window.scrollTo(0, 0))

    const source = await waitForEditable('3')
    const box = await source.asElement()?.boundingBox()
    if (!box) throw new Error('Thought 3 has no bounding box.')
    const x = box.x + 1
    const y = box.y + box.height / 2

    await page.touchscreen.touchStart(x, y)

    // A finger on iOS Safari drifts a pixel or two while it is held, and Safari delivers each of those moves. Chromium
    // suppresses every move within its own touch slop, so Puppeteer cannot send one. Dispatch it on the page instead.
    await page.evaluate(
      ({ x, y }) => {
        const target = document.elementFromPoint(x, y)!
        const touch = new Touch({ identifier: 0, target, clientX: x, clientY: y + 2 })
        target.dispatchEvent(
          new TouchEvent('touchmove', {
            touches: [touch],
            targetTouches: [touch],
            changedTouches: [touch],
            bubbles: true,
            cancelable: true,
          }),
        )
      },
      { x, y },
    )

    await page.waitForSelector('body[data-drag-hold="true"]', { timeout: 5000 })

    const { innerHeight, scrollYStart } = await page.evaluate(() => ({
      innerHeight: window.innerHeight,
      scrollYStart: window.scrollY,
    }))

    // drag to the bottom edge until the page scrolls
    const steps = 10
    const edgeY = innerHeight - 20
    for (let i = 1; i <= steps; i++) {
      await page.touchscreen.touchMove(x, y + ((edgeY - y) * i) / steps)
    }
    await page.waitForFunction(scrollYStart => window.scrollY > scrollYStart + 50, { timeout: 5000 }, scrollYStart)

    // drag back to the middle of the screen
    const middleY = innerHeight / 2
    for (let i = 1; i <= steps; i++) {
      await page.touchscreen.touchMove(x, edgeY + ((middleY - edgeY) * i) / steps)
    }

    const dragInProgress = await page.evaluate(() => document.body.dataset.dragInProgress)

    // Measure the scroll over a few frames with the finger held still away from the edge.
    const scrolled = await page.evaluate(async () => {
      const before = window.scrollY
      for (let i = 0; i < 10; i++) await new Promise(requestAnimationFrame)
      return window.scrollY - before
    })

    await page.touchscreen.touchEnd()

    expect(dragInProgress).toBe('true')
    expect(scrolled).toBe(0)
  })

  // https://github.com/cybersemics/em/issues/6281
  it('keeps dragging while the page scrolls at the bottom edge when the moves that start the drag cannot be cancelled', async () => {
    await paste(Array.from({ length: 40 }, (_, i) => `- ${i + 1}`).join('\n'))
    await waitForEditable('40')
    await page.evaluate(() => window.scrollTo(0, 0))

    const source = await waitForEditable('3')
    const box = await source.asElement()?.boundingBox()
    if (!box) throw new Error('Thought 3 has no bounding box.')
    const x = box.x + 1
    const y = box.y + box.height / 2

    await page.touchscreen.touchStart(x, y)

    // iOS Safari delivers the small moves of a held finger, and when the finger then moves quickly as the drag begins,
    // it can deliver those moves as non-cancelable. Puppeteer sends neither: Chromium suppresses every move within its
    // own touch slop, and every move it sends is cancelable. Dispatch them on the page instead.
    /** Dispatches a touchmove of the held finger to a given y position. */
    const dispatchTouchMove = (moveY: number, cancelable: boolean) =>
      page.evaluate(
        ({ x, y, moveY, cancelable }) => {
          const target = document.elementFromPoint(x, y)!
          const touch = new Touch({ identifier: 0, target, clientX: x, clientY: moveY })
          target.dispatchEvent(
            new TouchEvent('touchmove', {
              touches: [touch],
              targetTouches: [touch],
              changedTouches: [touch],
              bubbles: true,
              cancelable,
            }),
          )
        },
        { x, y, moveY, cancelable },
      )

    await dispatchTouchMove(y + 2, true)
    await page.waitForSelector('body[data-drag-hold="true"]', { timeout: 5000 })

    const { innerHeight, scrollYStart } = await page.evaluate(() => ({
      innerHeight: window.innerHeight,
      scrollYStart: window.scrollY,
    }))

    // drag quickly to the bottom edge until the page scrolls
    await dispatchTouchMove((y + innerHeight) / 2, false)
    await dispatchTouchMove(innerHeight - 20, false)
    await page.waitForFunction(scrollYStart => window.scrollY > scrollYStart + 50, { timeout: 5000 }, scrollYStart)

    const dragInProgress = await page.evaluate(() => document.body.dataset.dragInProgress)

    await page.touchscreen.touchEnd()

    expect(dragInProgress).toBe('true')
  })

  // https://github.com/cybersemics/em/issues/6281
  it('moves the drop target onto the thoughts that scroll under a finger held still on the alert at the bottom edge', async () => {
    await paste(Array.from({ length: 40 }, (_, i) => `- ${i + 1}`).join('\n'))
    await waitForEditable('40')
    await page.evaluate(() => window.scrollTo(0, 0))

    const source = await waitForEditable('1')
    const box = await source.asElement()?.boundingBox()
    if (!box) throw new Error('Thought 1 has no bounding box.')
    const x = box.x + 1
    const y = box.y + box.height / 2

    await page.touchscreen.touchStart(x, y)

    // A finger on iOS Safari drifts a pixel or two while it is held, and Safari delivers each of those moves. Chromium
    // suppresses every move within its own touch slop, so Puppeteer cannot send one. Dispatch it on the page instead.
    await page.evaluate(
      ({ x, y }) => {
        const target = document.elementFromPoint(x, y)!
        const touch = new Touch({ identifier: 0, target, clientX: x, clientY: y + 2 })
        target.dispatchEvent(
          new TouchEvent('touchmove', {
            touches: [touch],
            targetTouches: [touch],
            changedTouches: [touch],
            bubbles: true,
            cancelable: true,
          }),
        )
      },
      { x, y },
    )

    await waitForAlert(AlertText.DragAndDrop)

    // drag quickly onto the alert at the bottom edge, and hold the finger still there
    const innerHeight = await page.evaluate(() => window.innerHeight)
    const edgeY = innerHeight - 40
    await page.touchscreen.touchMove(x, (y + edgeY) / 2)
    await page.touchscreen.touchMove(x, edgeY)

    /** Returns the text of the thought that is the drop target, if any. */
    const dropTarget = () =>
      page.evaluate(() => document.querySelector('[data-drop-over="true"] [data-editable]')?.textContent ?? null)

    // wait for a drop target, then for the page to scroll a few thoughts further under the finger
    await page.waitForSelector('[data-drop-over="true"] [data-editable]', { timeout: 5000 })
    const dropTargetBefore = await dropTarget()
    const scrollYBefore = await page.evaluate(() => window.scrollY)
    await page.waitForFunction(scrollYBefore => window.scrollY > scrollYBefore + 150, { timeout: 5000 }, scrollYBefore)
    const dropTargetAfter = await dropTarget()

    await page.touchscreen.touchEnd()

    expect(dropTargetBefore).not.toBeNull()
    expect(dropTargetAfter).not.toBeNull()
    expect(dropTargetAfter).not.toBe(dropTargetBefore)
  })

  it('shows the drop hover above the alert while the finger is held on the alert', async () => {
    await paste(Array.from({ length: 40 }, (_, i) => `- ${i + 1}`).join('\n'))
    await waitForEditable('40')
    await page.evaluate(() => window.scrollTo(0, 0))

    const source = await waitForEditable('1')
    const box = await source.asElement()?.boundingBox()
    if (!box) throw new Error('Thought 1 has no bounding box.')
    const x = box.x + 1
    const y = box.y + box.height / 2

    await page.touchscreen.touchStart(x, y)

    // A finger on iOS Safari drifts a pixel or two while it is held, and Safari delivers each of those moves. Chromium
    // suppresses every move within its own touch slop, so Puppeteer cannot send one. Dispatch it on the page instead.
    await page.evaluate(
      ({ x, y }) => {
        const target = document.elementFromPoint(x, y)!
        const touch = new Touch({ identifier: 0, target, clientX: x, clientY: y + 2 })
        target.dispatchEvent(
          new TouchEvent('touchmove', {
            touches: [touch],
            targetTouches: [touch],
            changedTouches: [touch],
            bubbles: true,
            cancelable: true,
          }),
        )
      },
      { x, y },
    )

    await waitForAlert(AlertText.DragAndDrop)

    // drag quickly onto the alert at the bottom edge, and hold the finger still there
    const innerHeight = await page.evaluate(() => window.innerHeight)
    const edgeY = innerHeight - 40
    await page.touchscreen.touchMove(x, (y + edgeY) / 2)
    await page.touchscreen.touchMove(x, edgeY)

    // Wait for the page to scroll, then measure the drop hover and the alert in the same frame.
    const scrollYBefore = await page.evaluate(() => window.scrollY)
    await page.waitForFunction(scrollYBefore => window.scrollY > scrollYBefore + 150, { timeout: 5000 }, scrollYBefore)
    await page.waitForSelector('[data-testid="drop-hover"]', { timeout: 5000 })
    const { dropHoverBottom, alertTop } = await page.evaluate(() => {
      const alert = document.querySelector('[data-testid="alert-content"]')!.closest('[data-drop-above]')!
      return {
        dropHoverBottom: document.querySelector('[data-testid="drop-hover"]')!.getBoundingClientRect().bottom,
        alertTop: alert.getBoundingClientRect().top,
      }
    })

    await page.touchscreen.touchEnd()

    expect(dropHoverBottom).toBeLessThanOrEqual(alertTop)
  })
  // https://github.com/cybersemics/em/issues/6281
  it('stops edge scrolling when the dragged thought enters the quick-delete gutter', async () => {
    await paste(Array.from({ length: 40 }, (_, i) => `- ${i + 1}`).join('\n'))
    await waitForEditable('40')
    await scrollTo(0)

    const source = await waitForEditable('3')
    const box = await source.asElement()?.boundingBox()
    if (!box) throw new Error('Thought 3 has no bounding box.')
    const y = box.y + box.height / 2
    const { width, height } = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
    const xGutter = width - 12
    const edgeY = height - 64
    const finger = await page.touchscreen.touchStart(box.x + 4, y)

    try {
      await waitForAlert(AlertText.DragAndDrop)
      await finger.move(width / 2, height / 2)
      const start = await page.evaluate(() => scrollY)
      await finger.move(width / 2, edgeY)
      await page.waitForFunction(start => scrollY >= start + 35, {}, start)

      await finger.move(xGutter, edgeY)
      await waitForAlert('Drop to delete 3')
      await finger.move(xGutter, height / 2)

      const scrolled = await page.evaluate(async () => {
        const before = scrollY
        for (let i = 0; i < 10; i++) await new Promise(requestAnimationFrame)
        return scrollY - before
      })
      expect(scrolled).toBe(0)
    } finally {
      await finger.end()
    }
  })
})
