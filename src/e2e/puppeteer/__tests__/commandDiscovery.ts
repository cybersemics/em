import { KnownDevices } from 'puppeteer'
import click from '../helpers/click'
import clickThought from '../helpers/clickThought'
import deviceEmulation from '../helpers/deviceEmulation'
import exportThoughts from '../helpers/exportThoughts'
import { startGesture } from '../helpers/gesture'
import paste from '../helpers/paste'
import waitForSelector from '../helpers/waitForSelector'
import { page } from '../session'

vi.setConfig({ testTimeout: 30000, hookTimeout: 20000 })

deviceEmulation.useForSuite(KnownDevices['iPhone 15 Pro'])

const dialog = '[role=dialog][aria-label="Discovered New Subthought (above)"]'
const openCommand = '[aria-label="Open New Subthought (above) in the Command Universe"]'
const charged = '[aria-label="Fully charged command"]'

describe('command discovery', () => {
  it('the ghost stays in the Gesture Menu at full charge and reveals the command only on release', async () => {
    await paste('Hello')
    await clickThought('Hello')

    // New Subthought (above) is undiscovered on a fresh profile, so the Gesture Menu shows it as the ghost.
    const touch = await startGesture({ yStart: 150 })
    await touch.move('rdu')

    await waitForSelector('[aria-label="Undiscovered command"]')
    expect(await page.$eval('[data-testid=gesture-menu-content]', menu => menu.textContent)).not.toMatch(
      /hold to discover/i,
    )
    await waitForSelector(charged)
    expect(await page.$(dialog)).toBeNull()

    await touch.end()
    await waitForSelector(dialog)
    // Discovery must not also execute New Subthought (above).
    expect(await exportThoughts()).toBe('\n- Hello\n')
  })

  it.each([
    ['name', openCommand],
    ['description', '::-p-text(Create a new subthought in the current thought.)'],
    ['instructions', '::-p-text(Repeat the swipe in the gesture zone to activate it.)'],
  ])('dragging the %s to the ring pins the command and closes discovery', async (_, selector) => {
    await paste('Hello')
    await clickThought('Hello')
    const touch = await startGesture({ yStart: 150 })
    await touch.move('rdu')
    await waitForSelector(charged)
    await touch.end()
    await waitForSelector(openCommand)

    const start = await page.$eval(selector, element => {
      const rect = element.getBoundingClientRect()
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    })
    const ring = await page.evaluate(() => ({ x: window.innerWidth - 36, y: window.innerHeight - 50 }))

    // A long press picks the command up, and the drag carries it into the ring.
    await page.touchscreen.touchStart(start.x, start.y)
    await new Promise(resolve => setTimeout(resolve, 700))
    for (let step = 1; step <= 20; step++) {
      await page.touchscreen.touchMove(
        start.x + ((ring.x - start.x) * step) / 20,
        start.y + ((ring.y - start.y) * step) / 20,
      )
    }
    await page.touchscreen.touchEnd()

    await waitForSelector(dialog, { hidden: true })
    await waitForSelector('[aria-label="Show gesture for New Subthought (above)"]')
  })

  it('tapping the command once the discovery has finished opens it in the Command Universe and closes Command Discovery', async () => {
    await paste('Hello')
    await clickThought('Hello')
    const touch = await startGesture({ yStart: 150 })
    await touch.move('rdu')
    await waitForSelector(charged)
    await touch.end()

    await waitForSelector(openCommand)
    await click(openCommand)

    await waitForSelector(dialog, { hidden: true })
    await waitForSelector('[aria-label="Pin Command"]')
  })
})
