import clickThought from '../helpers/clickThought'
import paste from '../helpers/paste'
import press from '../helpers/press'
import refresh from '../helpers/refresh'
import waitForCursor from '../helpers/waitForCursor'
import waitForSuperscripts from '../helpers/waitForSuperscripts'
import waitForUrlCursor from '../helpers/waitForUrlCursor'
import { page } from '../session'
import { usePersistentTreecrdtStorage } from '../setup'

vi.setConfig({ testTimeout: 20000 })
usePersistentTreecrdtStorage()

// https://github.com/cybersemics/em/issues/6473
it('excludes matching note text after reload and counts it only while hidden thoughts are shown', async () => {
  await paste(`
    - a
      - =note
        - a
    - b
      - a
  `)
  await clickThought('a')
  await waitForUrlCursor('a')
  await refresh()
  const badge = await page.waitForSelector('[role=superscript]')
  expect(await badge!.evaluate(el => el.textContent)).toBe('2')

  await press('h', { alt: true, shift: true })
  await waitForSuperscripts(['3', '3'])
  await press('h', { alt: true, shift: true })
  await waitForSuperscripts(['2'])
})

// https://github.com/cybersemics/em/issues/6505
it('counts a buffered match but excludes a nested meta match in another collapsed branch', async () => {
  await paste(`
    - a
    - b
      - c
        - d
          - e
            - =note
              - a
    - x
      - y
        - z
          - w
            - a
  `)
  await clickThought('a')
  await waitForUrlCursor('a')
  await refresh()
  const badge = await page.waitForSelector('[role=superscript]')
  expect(await badge!.evaluate(el => el.textContent)).toBe('2')
  await press('h', { alt: true, shift: true })
  await waitForSuperscripts(['3'])
  await clickThought('b')
  await waitForCursor('b')
  await clickThought('a')
  await waitForCursor('a')
  await press('h', { alt: true, shift: true })
  await waitForSuperscripts(['2'])
})
