import { KnownDevices } from 'puppeteer'
import deviceEmulation from '../helpers/deviceEmulation'
import { page } from '../session'

vi.setConfig({ testTimeout: 20000, hookTimeout: 60000 })

deviceEmulation.useForSuite(KnownDevices['iPhone 15 Pro'])

// https://github.com/cybersemics/em/issues/6463
it('the toolbar backdrop below the toolbar buttons is hit-testable', async () => {
  const hit = await page.evaluate(() => {
    const backdrop = document.querySelector('[data-testid="toolbar-backdrop"]')
    if (!backdrop) throw new Error('Toolbar backdrop not found')
    const { left, right, bottom } = backdrop.getBoundingClientRect()
    // the bottom row of the backdrop lies below the toolbar buttons, so nothing in the toolbar covers it
    const element = document.elementFromPoint((left + right) / 2, bottom - 1)
    // compare against the backdrop itself, so a button or scroller that comes to cover this point fails the test
    return element === backdrop ? 'toolbar-backdrop' : element?.id || element?.tagName || null
  })
  expect(hit).toBe('toolbar-backdrop')
})
