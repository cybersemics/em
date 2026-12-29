import fs from 'fs'
import click from '../helpers/click'
import hideHUD from '../helpers/hideHUD'
import screenshot from '../helpers/screenshot'
import { page } from '../session'

vi.setConfig({ testTimeout: 60000, hookTimeout: 20000 })

const openPinnedCommandTooltip = async () => {
  await page.evaluate(() => window.em.store.dispatch({ type: 'pinCommand', commandId: 'toggleContextView' }))
  await click('[data-testid="pinned-command"]')
  await page.waitForSelector('[role="dialog"][aria-label="Gesture for Open Portal"]:not([aria-hidden="true"])')
  await hideHUD()
}

const RUN = process.env.RUN_ID || 'x'
it.each(Array.from({ length: Number(process.env.REPEAT || 20) }, (_, i) => i))('landscape %i', async i => {
  if (process.env.DELAY) {
    await page.setRequestInterception(true)
    page.on('request', req => {
      if (req.url().includes(process.env.DELAY!)) setTimeout(() => req.continue(), 3000)
      else req.continue()
    })
    await page.reload()
    await page.waitForSelector('#skip-tutorial').then(() => page.click('#skip-tutorial')).catch(() => {})
  }
  await page.setViewport(process.env.PORTRAIT ? { width: 390, height: 844 } : { width: 844, height: 390 })
  await openPinnedCommandTooltip()
  fs.writeFileSync(`/tmp/shots/${RUN}-${i}.png`, await screenshot())
})
