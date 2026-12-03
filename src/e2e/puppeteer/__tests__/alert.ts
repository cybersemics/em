import clickThought from '../helpers/clickThought'
import command from '../helpers/command'
import paste from '../helpers/paste'
import press from '../helpers/press'
import waitForAlert from '../helpers/waitForAlert'
import { page } from '../session'

vi.setConfig({ testTimeout: 20000, hookTimeout: 20000 })

describe('alert', () => {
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

    const { alertRight, text, thoughtsClipped, viewportWidth } = await page.evaluate(() => {
      const content = document.querySelector('[data-testid="alert-content"]')!
      const thoughts = Array.from(content.querySelectorAll('[data-testid="alert-thought"]'))
      return {
        alertRight: content.parentElement!.getBoundingClientRect().right,
        text: content.textContent,
        thoughtsClipped: thoughts.map(thought => thought.scrollWidth > thought.clientWidth),
        viewportWidth: window.innerWidth,
      }
    })

    expect(text).toBe('"Trip" is read-only so "Book dinner" may not be indented.')
    expect(thoughtsClipped).toEqual([false, false])
    expect(alertRight).toBeLessThanOrEqual(viewportWidth)
  })

  it('cuts each long thought to one line in a two-thought alert on a narrow screen', async () => {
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

    const { alertRight, fontSize, thoughtHeights, thoughtsClipped, viewportWidth } = await page.evaluate(() => {
      const content = document.querySelector('[data-testid="alert-content"]')!
      const thoughts = Array.from(content.querySelectorAll('[data-testid="alert-thought"]'))
      return {
        alertRight: content.parentElement!.getBoundingClientRect().right,
        fontSize: parseFloat(getComputedStyle(content).fontSize),
        thoughtHeights: thoughts.map(thought => thought.getBoundingClientRect().height),
        thoughtsClipped: thoughts.map(thought => thought.scrollWidth > thought.clientWidth),
        viewportWidth: window.innerWidth,
      }
    })

    // Each thought is cut with an ellipsis instead of wrapping, so it is one line high, well under two lines of text.
    expect(thoughtsClipped).toEqual([true, true])
    thoughtHeights.forEach(height => expect(height).toBeLessThan(fontSize * 2))
    expect(alertRight).toBeLessThanOrEqual(viewportWidth)
  })
})
