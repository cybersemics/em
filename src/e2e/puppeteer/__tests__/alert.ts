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
  it('shrinks only the thoughts when an alert with two thoughts is wider than a narrow screen', async () => {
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

    const { alertRight, lineOverflows, thoughtsClipped, viewportWidth } = await page.evaluate(() => {
      const content = document.querySelector('[data-testid="alert-content"]')!
      const line = content.querySelector('[data-alert-line]')!
      const thoughts = Array.from(content.querySelectorAll('[data-testid="alert-thought"]'))
      return {
        alertRight: content.parentElement!.getBoundingClientRect().right,
        lineOverflows: line.scrollWidth > line.clientWidth,
        thoughtsClipped: thoughts.map(thought => thought.scrollWidth > thought.clientWidth),
        viewportWidth: window.innerWidth,
      }
    })

    // Both thoughts shrink, and the line does not overflow, so the text around them stays whole.
    expect(thoughtsClipped).toEqual([true, true])
    expect(lineOverflows).toBe(false)
    expect(alertRight).toBeLessThanOrEqual(viewportWidth)
  })
})
