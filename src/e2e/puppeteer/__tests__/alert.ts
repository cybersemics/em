import { KnownDevices } from 'puppeteer'
import clickThought from '../helpers/clickThought'
import clickToolbar from '../helpers/clickToolbar'
import command from '../helpers/command'
import deviceEmulation from '../helpers/deviceEmulation'
import emulateSafari from '../helpers/emulateSafari'
import paste from '../helpers/paste'
import waitForAlert from '../helpers/waitForAlert'
import waitUntil from '../helpers/waitUntil'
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
})

// The alert is centred across the top of a phone, and sits in the top-left corner of a tablet.
describe.each([
  { name: 'phone', device: KnownDevices['iPhone 15 Pro'] },
  { name: 'tablet', device: KnownDevices['iPad Pro 11 landscape'] },
])('alert in Mobile Safari on a $name', ({ device }) => {
  deviceEmulation.useForSuite(device)

  // https://github.com/cybersemics/em/issues/6698
  it('does not make the page scrollable sideways while the keyboard is open', async () => {
    await emulateSafari()
    await paste(`
      - a
    `)

    // the first tap sets the cursor, and the second places the caret and opens the keyboard
    await clickThought('a')
    await clickThought('a')
    await waitUntil(() => !!document.activeElement?.getAttribute('aria-label')?.startsWith('editable-'))

    await clickToolbar('Add to Favorites')
    await waitForAlert('favorites')

    const overflow = await page.evaluate(() => {
      const { scrollWidth, clientWidth } = document.documentElement
      return scrollWidth - clientWidth
    })
    expect(overflow).toBe(0)
  })
})
