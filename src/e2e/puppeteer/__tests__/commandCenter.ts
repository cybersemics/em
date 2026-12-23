import { KnownDevices } from 'puppeteer'
import clearThoughtCommand from '../../../commands/clearThought'
import noteCommand from '../../../commands/note'
import openCommandCenterCommand from '../../../commands/openCommandCenter'
import selectBetweenCommand from '../../../commands/selectBetween'
import click from '../helpers/click'
import clickNote from '../helpers/clickNote'
import clickThought from '../helpers/clickThought'
import clickToolbar from '../helpers/clickToolbar'
import closeKeyboard from '../helpers/closeKeyboard'
import deviceEmulation from '../helpers/deviceEmulation'
import gesture from '../helpers/gesture'
import getPixels from '../helpers/getPixels'
import keyboard from '../helpers/keyboard'
import longPressThought from '../helpers/longPressThought'
import paste from '../helpers/paste'
import waitForAlert from '../helpers/waitForAlert'
import waitForBackgroundImage from '../helpers/waitForBackgroundImage'
import waitForBrowserSettled from '../helpers/waitForBrowserSettled'
import waitForCommandCenterClosed from '../helpers/waitForCommandCenterClosed'
import waitForCommandCenterOpen from '../helpers/waitForCommandCenterOpen'
import waitForEditable from '../helpers/waitForEditable'
import waitForNoteFocus from '../helpers/waitForNoteFocus'
import waitForSelector from '../helpers/waitForSelector'
import waitUntil from '../helpers/waitUntil'
import { page } from '../session'

vi.setConfig({ testTimeout: 20000, hookTimeout: 20000 })

deviceEmulation.useForSuite(KnownDevices['iPhone 15 Pro'])

describe('command center', () => {
  // https://github.com/cybersemics/em/issues/3444
  it('creates a note when the Note command is tapped with a single thought selected', async () => {
    await paste('- Hello')
    await clickThought('Hello')

    await gesture(openCommandCenterCommand)
    await waitForSelector('[data-testid=command-center-panel]')

    await click('[data-testid="command-center-panel"] [aria-label="Note"]')

    // the Note command either creates the note or shows an error alert
    await waitUntil(() => !!document.querySelector('[aria-label="note"], [data-testid="alert-content"]'))

    const alertText = await page.evaluate(
      () => document.querySelector('[data-testid="alert-content"]')?.textContent ?? null,
    )
    expect(alertText).toBeNull()

    await waitForSelector('[aria-label="note"]')

    // the caret is placed in the new note, so typing goes into the note rather than back into the thought
    await keyboard.type('World')
    await waitUntil(() => document.querySelector('[aria-label="note-editable"]')?.textContent === 'World')
  })

  // https://github.com/cybersemics/em/issues/3445
  it('stays open when the Delete command is tapped', async () => {
    await paste(`
        - a
        - b
        `)
    await clickThought('a')

    await gesture(openCommandCenterCommand)
    await waitForSelector('[data-testid=command-center-panel]')

    await click('[data-testid="command-center-panel"] [aria-label="Delete"]')

    // wait for the thought to be deleted before asserting on the Command Center
    await waitForAlert('Deleted 1 thought')

    // The delete is what would dismiss the Command Center, and its alert renders in the same update, so a wrongly
    // dismissed sheet is already sliding shut by now and never reports itself as open again.
    await waitForCommandCenterOpen()
  })

  // When the user swipes up from the bottom edge of the screen to switch apps on iOS, the page receives a
  // touchstart on whatever thought is under the finger but no touchmove, since the system claims the gesture.
  // The press outlasts the long press timer, and the touchcancel that follows must not activate multiselect,
  // which would open the Command Center underneath the app switcher.
  it('does not open when the system cancels a touch during a long press (iOS app switcher gesture)', async () => {
    await paste(`
        - a
        - b
        `)

    const a = await waitForEditable('a')
    await longPressThought(a, { cancel: true, edge: 'right' })

    // Wait for the long press to fully wind down before asserting. The body's data-drag-hold attribute mirrors the
    // long press: it is 'true' while the thought is held and returns to 'false' when the press ends. The end of the
    // press is also where a cancelled press would wrongly toggle the multiselect, in the same update, so once the
    // attribute is back to 'false' the wrong selection, and the Command Center it opens, would already be rendered.
    await waitUntil(() => document.body.getAttribute('data-drag-hold') === 'false')

    const highlightedBullets = await page.$$('[aria-label="bullet"][data-highlighted="true"]')
    expect(highlightedBullets.length).toBe(0)

    await waitForCommandCenterClosed()
  })

  // The iOS app switcher swipe can also be delivered to the page as a complete touch sequence
  // (touchstart → touchmove → touchend), which the gesture engine recognizes as the Open Command
  // Center gesture (swipe up) and commits right before the app suspends. Touches that begin in the
  // bottom system-gesture strip — present exactly on devices with a home indicator, i.e. a nonzero
  // safe-area-inset-bottom — must not start a gesture.
  it('does not open when a swipe starts at the bottom edge of the screen (iOS app switcher gesture)', async () => {
    await paste(`
        - a
        - b
        `)

    // the Open Command Center command requires a cursor
    await clickThought('a')

    // emulate a home-indicator device: the app reads the inset from the --safe-area-inset-bottom
    // custom property, which env(safe-area-inset-bottom) initializes on real devices
    await page.evaluate(() => document.documentElement.style.setProperty('--safe-area-inset-bottom', '34px'))

    const { innerWidth, innerHeight } = await page.evaluate(() => ({
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
    }))

    // swipe up starting at the very bottom of the viewport, as the app switcher swipe does
    await gesture('u', { xStart: innerWidth / 4, yStart: innerHeight - 5 })

    // A recognized swipe commits on touchend, which the gesture has already delivered, so a wrongly opened Command
    // Center would already be rendered here.
    await waitForCommandCenterClosed()

    // control: the same swipe starting above the system-gesture strip must still open the Command Center
    await gesture('u', { xStart: innerWidth / 4, yStart: innerHeight - 200 })
    await waitForCommandCenterOpen()
  })

  // https://github.com/cybersemics/em/issues/5260
  it('does not reopen when the keyboard is dismissed after Clear Thought', async () => {
    await paste('- a')
    await clickThought('a')

    await gesture(openCommandCenterCommand)
    await waitForCommandCenterOpen()

    // Clear Thought empties the thought for retyping and dismisses the sheet so the keyboard has the screen
    await gesture(clearThoughtCommand)
    await waitForEditable('')
    await waitForCommandCenterClosed()

    // dismiss the keyboard, as tapping a blank area does
    await closeKeyboard()

    // the blur exits the cleared state, restoring the thought's value
    await waitForEditable('a')

    // the sheet stays dismissed and the thought is no longer selected
    expect(await page.$('[data-testid=command-menu-panel]')).toBeNull()
    expect(await page.$$('[aria-label="bullet"][data-highlighted="true"]')).toHaveLength(0)
  })

  // https://github.com/cybersemics/em/issues/5646
  it('does not re-enter edit mode when a focus arrives while it is shown', async () => {
    await paste('- Hello world beautiful')
    await clickThought('Hello world beautiful')

    await gesture(openCommandCenterCommand)
    await waitForCommandCenterOpen()

    // A double tap just before the swipe leaves a word selection that the browser commits asynchronously, so it
    // focuses the editable after the Command Center has already opened. Emulation commits the selection
    // synchronously, before the swipe, so the focus is delivered here to place it where the device places it.
    // Re-entering edit mode raises the keyboard and closes the sheet, which is undone two animation frames later,
    // so the sheet only dips out of 'open' — observe it across the whole window rather than reading it after.
    const onscreen = await page.evaluate(async () => {
      const sheet = document.querySelector('[data-testid="command-center-panel"]')!
      const sheetStates: (string | null)[] = []
      const observer = new MutationObserver(() => sheetStates.push(sheet.getAttribute('data-sheet-state')))
      observer.observe(sheet, { attributeFilter: ['data-sheet-state'] })

      ;(document.querySelector('[data-editable]') as HTMLElement).focus()

      await new Promise(requestAnimationFrame)
      await new Promise(requestAnimationFrame)
      await new Promise(resolve => setTimeout(resolve))
      observer.disconnect()

      return {
        focusedEditable: document.activeElement?.closest('[data-editable]')
          ? document.activeElement!.getAttribute('aria-label')
          : null,
        sheetStates,
      }
    })

    // Focusing an editable is what raises the keyboard on Android, so the focus has to be dismissed without the
    // Command Center ever leaving the screen.
    expect(onscreen).toEqual({ focusedEditable: null, sheetStates: [] })
  })

  // https://github.com/cybersemics/em/issues/5755
  it('closes when the Note command enters edit mode', async () => {
    await paste('- a')
    await clickThought('a')

    await gesture(openCommandCenterCommand)
    await waitForCommandCenterOpen()

    await clickToolbar('Note')
    await waitForNoteFocus()
    await waitForBrowserSettled()

    // the note has the keyboard, so the thought is no longer selected and the sheet is dismissed
    expect(await page.$$('[aria-label="bullet"][data-highlighted="true"]')).toHaveLength(0)
    await waitForCommandCenterClosed()
  })

  // https://github.com/cybersemics/em/pull/5756#issuecomment-5964399980
  it('does not make room for the keyboard while it closes for the Note command', async () => {
    await paste('- a')
    await clickThought('a')

    await gesture(openCommandCenterCommand)
    await waitForCommandCenterOpen()

    // The keyboard that the note raises arrives while the sheet is sliding out. Headless Chrome has no virtual keyboard
    // whose inset could be measured, so capture whether the sheet pads its content by the keyboard inset at the moment
    // it starts closing, which grows the sheet back up the screen as soon as the keyboard appears.
    const closingPaddingBottom = page.evaluate(
      () =>
        new Promise<string>(resolve => {
          const sheet = document.querySelector('[data-testid="command-center-panel"]')!
          const observer = new MutationObserver(() => {
            if (sheet.getAttribute('data-sheet-state') !== 'closing') return
            observer.disconnect()
            resolve((sheet.querySelector('.react-modal-sheet-content-scroller') as HTMLElement).style.paddingBottom)
          })
          observer.observe(sheet, { attributeFilter: ['data-sheet-state'] })
        }),
    )

    await clickToolbar('Note')

    expect(await closingPaddingBottom).toBe('')
  })

  // https://github.com/cybersemics/em/pull/5756#issuecomment-5964322349
  it('dismisses the keyboard when it is opened from a note', async () => {
    await paste('- One')
    await clickThought('One')

    await gesture(noteCommand)
    await waitForNoteFocus()

    await gesture(openCommandCenterCommand)
    await waitForCommandCenterOpen()
    await waitForBrowserSettled()

    // the caret leaves the note so that the keyboard closes, and the thought that the note belongs to is selected
    const caret = await page.evaluate(() =>
      document.activeElement instanceof HTMLElement && document.activeElement.isContentEditable
        ? document.activeElement.getAttribute('aria-label')
        : null,
    )
    expect(caret).toBeNull()
    expect(await page.$$('[aria-label="bullet"][data-highlighted="true"]')).toHaveLength(1)
  })

  // https://github.com/cybersemics/em/issues/6413
  it('dismisses the keyboard when Select Between opens it from a note', async () => {
    await paste(`
      - a
        - =note
          - Lorem ipsum dolor sit amet
      - b
      - c
    `)
    await clickNote('Lorem ipsum dolor sit amet')
    await waitForNoteFocus()

    await gesture(selectBetweenCommand)
    await waitForCommandCenterOpen()
    await waitForBrowserSettled()

    // the caret leaves the note so that the keyboard closes, as it does when Select All is drawn from the same note
    const caret = await page.evaluate(() =>
      document.activeElement instanceof HTMLElement && document.activeElement.isContentEditable
        ? document.activeElement.getAttribute('aria-label')
        : null,
    )
    expect(caret).toBeNull()
  })

  it('keeps the Command Center open after copying a thought from a focused note', async () => {
    await paste(`
      - a
        - =note
          - A note
    `)
    await click('[aria-label="note-editable"]')
    await waitForNoteFocus()
    await gesture(openCommandCenterCommand)
    await waitForCommandCenterOpen()

    await page.locator('[data-testid="command-center-panel"] [aria-label="Copy"]').click()
    await waitForAlert('Copied 1 thought')
    await waitForBrowserSettled()

    expect(await page.$('[aria-label="note-editable"]:focus')).toBeNull()
    expect(await page.$$('[aria-label="bullet"][data-highlighted="true"]')).toHaveLength(1)
    await waitForCommandCenterOpen()
  })

  // https://github.com/cybersemics/em/issues/6587
  it('does not black out its glow behind an alert in landscape', async () => {
    await page.setViewport({ width: 852, height: 393, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
    await paste('- a')
    await clickThought('a')

    await gesture(openCommandCenterCommand)
    await waitForCommandCenterOpen()
    await click('[data-testid="command-center-panel"] [aria-label="Favorite"]')
    await waitForAlert('Added')
    await waitForBackgroundImage('.notification__glow')
    // wait for the alert to finish fading in
    await waitUntil(() => {
      const wrapper = document.querySelector('[data-notification-opacity-wrapper]')
      return !!wrapper && getComputedStyle(wrapper).opacity === '1'
    })

    /** The brightness of each pixel, from 0 to 255. */
    const brightness = (pixels: number[][]) => pixels.map(([r, g, b]) => (r + g + b) / 3)
    /** The average of a list of numbers. */
    const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length

    // The left margin of the screen is empty beside the alert's text, where its dark backdrop is, and below it.
    const besideAlert = average(brightness(await getPixels({ x: 2, y: 38, width: 10, height: 10 })))
    const belowAlert = average(brightness(await getPixels({ x: 2, y: 80, width: 10, height: 10 })))
    expect(belowAlert).toBeGreaterThan(20)
    expect(besideAlert).toBeGreaterThan(belowAlert * 0.7)

    // The start of the menu button, which the alert covers, extends to the left of the alert's text.
    const menuButton = brightness(await getPixels({ x: 14, y: 12, width: 8, height: 26 }))
    expect(Math.max(...menuButton) - Math.min(...menuButton)).toBeLessThan(40)
  })
})
