import click from '../helpers/click'
import clickThought from '../helpers/clickThought'
import command from '../helpers/command'
import dismissAlert from '../helpers/dismissAlert'
import dragFavoriteToDropGutter from '../helpers/dragFavoriteToDropGutter'
import getAlertGlow from '../helpers/getAlertGlow'
import getPixels from '../helpers/getPixels'
import openSidebar from '../helpers/openSidebar'
import paste from '../helpers/paste'
import press from '../helpers/press'
import waitForAlert from '../helpers/waitForAlert'
import waitForBackgroundImage from '../helpers/waitForBackgroundImage'
import waitForSelector from '../helpers/waitForSelector'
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

// https://github.com/cybersemics/em/issues/6587
it('keeps the Undo alert glow unchanged when opening the Redo chooser on desktop', async () => {
  await page.setViewport({ width: 1200, height: 768 })
  await paste('- a')
  await clickThought('a')

  // Undo two different edits from the same point so Redo offers both branches.
  await press('b', { meta: true })
  await press('z', { meta: true })
  await press('i', { meta: true })
  await press('z', { meta: true })
  await waitForAlert('Undo: Italic')
  const closed = await getAlertGlow()

  await press('z', { meta: true, shift: true })
  await waitForSelector('[data-sheet-state="open"] [data-redo-chooser]')
  await waitForBackgroundImage('[data-sheet-state="open"]', 'command-center/overlay.webp')
  await waitForAlert('Undo: Italic')
  const open = await getAlertGlow()
  expect(Math.max(...open.map((value, i) => Math.abs(value - closed[i])))).toBeLessThan(10)
})

describe('alert over the sidebar', () => {
  // https://github.com/cybersemics/em/issues/6647
  it('does not leave a box around the alert text in the glow of the sidebar', async () => {
    await page.setViewport({ width: 1200, height: 768 })
    await paste('- a')
    await clickThought('a')
    await click('[aria-label="Add to Favorites"]')
    await dismissAlert()
    await openSidebar()

    /** Samples the empty strip above the toolbar icons, just past the end of the alert's text. */
    const getGlowBesideText = async () =>
      (
        await getPixels(
          { x: 340, y: 0, width: 40, height: 12 },
          { preserveFilters: true, captureBeyondViewport: false },
        )
      ).flat()

    await dragFavoriteToDropGutter('a')
    await waitForAlert('Removed 1 thought from favorites')
    await waitForBackgroundImage('[data-testid="sidebar"]', 'overlay-layer-1-favorites.avif')
    await getAlertGlow()
    const open = await getGlowBesideText()

    await press('Escape')
    await waitForSelector('[data-testid="sidebar"]', { hidden: true })
    await waitForAlert('Removed 1 thought from favorites')
    const closed = await getGlowBesideText()
    const difference = Math.max(...open.map((value, i) => Math.abs(value - closed[i])))
    expect(difference).toBeLessThan(10)
  })

  // https://github.com/cybersemics/em/issues/6647
  it.each([
    { layout: 'desktop', width: 1200, height: 768 },
    { layout: 'portrait phone', width: 393, height: 852 },
  ])('does not darken the Favorites star or the glow below it on $layout', async ({ width, height }) => {
    await page.setViewport({ width, height })
    await paste('- a')
    await clickThought('a')
    await click('[aria-label="Add to Favorites"]')
    await dismissAlert()
    await openSidebar()
    await waitForBackgroundImage('[data-testid="sidebar"]', 'overlay-layer-1-favorites.avif')

    /** Reads the brightest pixel in the upper half of the star, which is the closest to the alert, and the empty margin below the star. */
    const getHeading = async () => {
      const { x, y, width, height } = await page.$eval('[data-testid="sidebar-favorites"] svg', el => {
        const { x, y, width, height } = el.getBoundingClientRect()
        return { x, y, width, height }
      })
      const options = { preserveFilters: true, captureBeyondViewport: false }
      const star = await getPixels({ x, y, width, height: height / 2 }, options)
      const glow = await getPixels({ x: 2, y: y + height + 8, width: 10, height: 20 }, options)
      return { star: Math.max(...star.map(([r, g, b]) => (r + g + b) / 3)), glow: glow.flat() }
    }

    const before = await getHeading()
    await dragFavoriteToDropGutter('a')
    await waitForAlert('Removed 1 thought from favorites')
    // The alert's glow is sampled only once it has faded in, so the heading is read under the whole alert.
    await getAlertGlow()
    const after = await getHeading()

    // The star is translucent, so it loses a little brightness with the glow behind it.
    expect(after.star).toBeGreaterThan(before.star * 0.8)
    expect(Math.max(...before.glow.map((value, i) => value - after.glow[i]))).toBeLessThan(10)
  })
})
