import { KnownDevices } from 'puppeteer'
import click from '../helpers/click'
import command from '../helpers/command'
import deviceEmulation from '../helpers/deviceEmulation'
import keyboard from '../helpers/keyboard'
import scrollIntoView from '../helpers/scrollIntoView'
import useTestFlags from '../helpers/useTestFlags'
import waitForSelector from '../helpers/waitForSelector'
import { page } from '../session'

vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 })

deviceEmulation.useForSuite(KnownDevices['iPhone 12'])
useTestFlags({
  stubCommands: [
    'openMobileCommandUniverse',
    ...Array.from({ length: 24 }, (_, index) => ({
      label: `Command ${String(index + 1).padStart(2, '0')}`,
      gesture: 'r' as const,
      description: 'A command with a gesture diagram.',
    })),
  ],
})

// This guards the existing retention behavior through the real IntersectionObserver, which JSDOM cannot exercise.
it('evicts scrolled-away diagrams and retains mounted diagrams through detail history', async () => {
  await command('openMobileCommandUniverse')
  await waitForSelector('input[aria-label="Search for a command"]')
  await click('input[aria-label="Search for a command"]')
  await keyboard.type('C')
  const middle = 'button[aria-label="Command 12"] [data-testid="command-gesture"] svg'
  const last = 'button[aria-label="Command 24"] [data-testid="command-gesture"] svg'
  await waitForSelector('button[aria-label="Command 12"]')
  await scrollIntoView('button[aria-label="Command 12"]', { block: 'center' })
  await waitForSelector(middle)
  expect(await page.$(last)).toBe(null)

  await scrollIntoView('button[aria-label="Command 24"]', { block: 'center' })
  await waitForSelector(last)
  await waitForSelector(middle, { hidden: true })
  expect(await page.$(middle)).toBe(null)

  const mounted = await page.$$eval('[data-testid="command-gesture"] svg', diagrams => diagrams.length)
  expect(mounted).toBeGreaterThan(0)
  expect(mounted).toBeLessThan(24)
  await click('button[aria-label="Command 24"]')
  await waitForSelector('[data-page-focus]')
  // Let the hidden surface's observer exit and the resulting React effects run before asserting retention.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  expect(await page.$$('[data-testid="command-gesture"] svg')).toHaveLength(mounted)

  await click('button[aria-label="Back"]')
  await waitForSelector(last)
  await click('button[aria-label="Forward"]')
  await waitForSelector('[data-page-focus]')
  // Let the hidden surface's observer exit and the resulting React effects run before asserting retention.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  expect(await page.$$('[data-testid="command-gesture"] svg')).toHaveLength(mounted)
  await click('button[aria-label="Back"]')
  await waitForSelector(last)

  await scrollIntoView('button[aria-label="Command 12"]', { block: 'center' })
  await waitForSelector(middle)
  await waitForSelector(last, { hidden: true })
  expect(await page.$(last)).toBe(null)
})
