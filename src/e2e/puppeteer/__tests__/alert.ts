import clickThought from '../helpers/clickThought'
import command from '../helpers/command'
import getAlertGlow from '../helpers/getAlertGlow'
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
