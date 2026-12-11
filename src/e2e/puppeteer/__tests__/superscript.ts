import clickThought from '../helpers/clickThought'
import paste from '../helpers/paste'
import refresh from '../helpers/refresh'
import waitForEditable from '../helpers/waitForEditable'
import { page } from '../session'
import { usePersistentTreecrdtStorage } from '../setup'

vi.setConfig({ testTimeout: 20000, hookTimeout: 20000 })
usePersistentTreecrdtStorage()

// https://github.com/cybersemics/em/issues/6473
it('does not count a note with the same text after a refresh', async () => {
  await paste(`
    - a
      - =note
        - a
    - b
      - a
  `)
  await waitForEditable('a')
  await clickThought('a')

  await refresh()

  await waitForEditable('a')

  // a appears in two visible contexts, the home context and b. The text of its note is in a meta attribute, so it should not be counted.
  try {
    await page.waitForFunction(
      () =>
        JSON.stringify(Array.from(document.querySelectorAll('[role="superscript"]'), sup => sup.textContent)) ===
        '["2"]',
      { timeout: 6000 },
    )
  } catch {
    const superscripts = await page.$$eval('[role="superscript"]', sups => sups.map(sup => sup.textContent))
    throw new Error(`Expected a single superscript "2", but found ${JSON.stringify(superscripts)}.`)
  }
})
