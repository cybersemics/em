import clickThought from '../helpers/clickThought'
import command from '../helpers/command'
import multiselectThoughts from '../helpers/multiselectThoughts'
import paste from '../helpers/paste'
import press from '../helpers/press'
import shiftClickThought from '../helpers/shiftClickThought'
import waitForAlert from '../helpers/waitForAlert'
import waitForEditable from '../helpers/waitForEditable'
import { page } from '../session'

vi.setConfig({ testTimeout: 20000, hookTimeout: 20000 })

describe('alert', () => {
  // The alert is centred across the top of a phone. On a tablet or larger it sits in the top-left corner beside the
  // toolbar, with its Cancel on a row of its own, so there is nothing to centre.
  // EXPERIMENT: narrow non-touch viewport instead of touch emulation
  beforeEach(async () => {
    await page.setViewport({ width: 400, height: 800 })
  })

  // https://github.com/cybersemics/em/issues/6233
  it('centers the Cancel label in the multiselect alert', async () => {
    await paste(`
      - a
      - b
    `)

    await clickThought('a')
    await command('selectAll')
    await waitForAlert('thoughts selected')

    const { alertCenter, cancelCenter } = await page.evaluate(() => {
      const alert = document.querySelector('[data-testid="alert-content"]')!.parentElement!
      const cancel = Array.from(alert.querySelectorAll('a')).find(a => a.textContent === 'Cancel')!
      // measure the label itself rather than the button, since the button fills the alert and only its text is off center
      const label = document.createRange()
      label.selectNodeContents(cancel)
      const alertRect = alert.getBoundingClientRect()
      const labelRect = label.getBoundingClientRect()
      return {
        alertCenter: alertRect.left + alertRect.width / 2,
        cancelCenter: labelRect.left + labelRect.width / 2,
      }
    })

    expect(cancelCenter).toBeCloseTo(alertCenter, 0)
  })

  it('shows short thoughts in full in a two-thought alert on a narrow screen', async () => {
    await page.setViewport({ width: 375, height: 812 })
    await paste(`
      - Trip
        - =readonly
        - a
        - Book dinner
    `)

    await clickThought('Book dinner')
    await press('Tab')
    await waitForAlert('may not be indented.')

    const { alertRight, text, viewportWidth } = await page.evaluate(() => {
      const content = document.querySelector('[data-testid="alert-content"]')!
      return {
        alertRight: content.parentElement!.getBoundingClientRect().right,
        text: content.textContent,
        viewportWidth: window.innerWidth,
      }
    })

    expect(text).toBe('"Trip" is read-only so "Book dinner" may not be indented.')
    expect(alertRight).toBeLessThanOrEqual(viewportWidth)
  })

  it('cuts long thoughts to the ellipsize default on a narrow screen', async () => {
    await page.setViewport({ width: 375, height: 812 })
    await paste(`
      - a parent thought that is far too long to fit on a narrow screen
        - =readonly
        - a
        - a child thought that is far too long to fit on a narrow screen
    `)

    await clickThought('a child thought that is far too long to fit on a narrow screen')
    await press('Tab')
    await waitForAlert('may not be indented.')

    const { alertRight, text, viewportWidth } = await page.evaluate(() => {
      const content = document.querySelector('[data-testid="alert-content"]')!
      return {
        alertRight: content.parentElement!.getBoundingClientRect().right,
        text: content.textContent,
        viewportWidth: window.innerWidth,
      }
    })

    expect(text).toBe('"a parent thoug..." is read-only so "a child though..." may not be indented.')
    expect(alertRight).toBeLessThanOrEqual(viewportWidth)
  })

  it('fits a long thought on one line beside the toolbar on a wide screen', async () => {
    await page.setViewport({ width: 1280, height: 800 })
    await paste(`
      - a thought that is far too long to show in full in the alert beside the toolbar on a wide screen
        - =immovable
      - b
    `)

    await clickThought(
      'a thought that is far too long to show in full in the alert beside the toolbar on a wide screen',
    )
    await command('moveThoughtDown')
    await waitForAlert('is immovable.')

    const { lineHeight, textHeight, thoughts } = await page.evaluate(() => {
      const content = document.querySelector('[data-testid="alert-content"]')!
      const style = getComputedStyle(content)
      return {
        lineHeight: parseFloat(style.lineHeight),
        // The content box includes the alert's vertical padding, so it is subtracted to leave the height of the text.
        textHeight:
          content.getBoundingClientRect().height - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom),
        thoughts: Array.from(content.querySelectorAll('[data-testid="alert-thought"]')).map(
          thought => thought.textContent!,
        ),
      }
    })

    // The thought is cut, but to more than the ellipsize default, since the alert has room for it.
    expect(thoughts).toHaveLength(1)
    expect(thoughts[0].endsWith('...')).toBe(true)
    expect(thoughts[0].length).toBeGreaterThan(16)
    // The character estimate must hold in a real browser: the alert's 28rem width fits the cut message on one line.
    expect(textHeight).toBeLessThan(lineHeight * 2)
  })

  // Below the lg breakpoint the alert spans the screen. From lg it sits beside the toolbar, capped at 28rem.
  it('lets an alert with no thought use more than 30em on a wide phone', async () => {
    await page.setViewport({ width: 590, height: 800 })
    await paste(`
      - a
        - b
        - c
    `)

    // Selecting a parent and Shift-clicking its child selects across two levels, which Select Between refuses.
    await waitForEditable('c')
    await multiselectThoughts('a')
    await shiftClickThought('c')
    await waitForAlert('only works when the selected thoughts are at the same level.')

    const { alertRight, fontSize, textWidth, viewportWidth } = await page.evaluate(() => {
      const content = document.querySelector('[data-testid="alert-content"]')!
      const style = getComputedStyle(content)
      return {
        alertRight: content.parentElement!.getBoundingClientRect().right,
        fontSize: parseFloat(style.fontSize),
        // The content box includes the alert's horizontal padding, so it is subtracted to leave the width of the text.
        textWidth:
          content.getBoundingClientRect().width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
        viewportWidth: window.innerWidth,
      }
    })

    // 31em rather than 30em, so the check does not hinge on subpixel rounding at the 30em cap.
    expect(textWidth).toBeGreaterThan(31 * fontSize)
    expect(alertRight).toBeLessThanOrEqual(viewportWidth)
  })
})
