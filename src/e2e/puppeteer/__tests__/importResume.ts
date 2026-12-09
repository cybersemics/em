import clickThought from '../helpers/clickThought'
import exportThoughts from '../helpers/exportThoughts'
import paste from '../helpers/paste'
import press from '../helpers/press'
import refresh from '../helpers/refresh'
import setClipboard from '../helpers/setClipboard'
import useTestFlags from '../helpers/useTestFlags'
import waitForAlert from '../helpers/waitForAlert'
import waitForEditable from '../helpers/waitForEditable'
import { page } from '../session'
import { usePersistentTreecrdtStorage } from '../setup'

vi.setConfig({ testTimeout: 60000 })

// Persisting each thought is what makes an import slow enough to still be running when the page is refreshed, and when
// the app resumes the imports a previous session left unfinished, half a second after the thoughts load.
usePersistentTreecrdtStorage()

// A paste shorter than the resumable threshold is committed atomically, so there is nothing to resume. Lower the
// threshold so that these short pastes, whose refresh points are chosen thought by thought, are imported resumably.
useTestFlags({ importResumableThreshold: 0 })

/** Returns an outline of the given values, indented by the given number of levels. */
const outline = (values: string[], depth = 0) => values.map(value => `${'  '.repeat(depth)}- ${value}`).join('\n')

// https://github.com/cybersemics/em/issues/5174
it('resumes an interrupted paste after a refresh', async () => {
  const children = Array.from({ length: 10 }, (_, i) => `t${i + 1}`)
  const siblings = Array.from({ length: 5 }, (_, i) => `u${i + 1}`)

  await paste(`
    - x
  `)
  await clickThought('x')
  await press('Enter')
  await waitForEditable('')

  await setClipboard({ text: `- a\n${outline(children, 1)}\n${outline(siblings)}` })
  await press('Insert', { shift: true })
  // refresh partway through the children of a, so that the import resumes them into the a it imported before the refresh
  await waitForEditable('t7', { timeout: 20000 })

  // The thoughtspace is not idle until the import finishes, so a refresh that waits for idle would land after it.
  await refresh({ immediate: true })
  await waitForAlert('Importing from clipboard', { timeout: 20000 })
  // The final progress alert is cleared as soon as the import finishes, so it can be cleared before it is seen. Wait for
  // the last thought instead.
  await waitForEditable('u5', { timeout: 30000 })

  expect(await exportThoughts()).toBe(`
- x
- a
${outline(children, 1)}
${outline(siblings)}
`)
})

it('imports a paste made as soon as the app loads only once', async () => {
  const values = Array.from({ length: 10 }, (_, i) => `t${i + 1}`)

  await press('Enter')
  await waitForEditable('')

  await setClipboard({ text: outline(values) })
  await press('Insert', { shift: true })
  // The final progress alert is cleared as soon as the import finishes, so it can be cleared before it is seen. Wait for
  // the last thought instead.
  await waitForEditable('t10', { timeout: 30000 })

  expect(await exportThoughts()).toBe(`
${outline(values)}
`)
})

// https://github.com/cybersemics/em/issues/6297
it('resumes a paste into an empty thought before its next sibling', async () => {
  const children = Array.from({ length: 10 }, (_, i) => `t${i + 1}`)

  await paste(`
    - x
    - y
  `)
  await clickThought('x')
  await press('Enter')
  await waitForEditable('')

  // Only a is imported before y ahead of the refresh, and its sibling b after it. Importing several thoughts before the
  // same sibling ahead of the refresh would put them in reverse order (#5471).
  await setClipboard({ text: `- a\n${outline(children, 1)}\n- b` })
  await press('Insert', { shift: true })
  // Refresh partway through the children of a, so that both the rest of them and b are imported after the refresh. An
  // import interrupted after its first thought is covered by the #6298 test.
  await waitForEditable('t3', { timeout: 20000 })

  // Reload on a slow CPU, so that the import resumes before a is loaded. The resumed import then has to load a itself
  // to put the remaining children into it. The resume starts on a timer, which the throttling does not slow down.
  await page.emulateCPUThrottling(10)
  try {
    // The thoughtspace is not idle until the import finishes, so a refresh that waits for idle would land after it.
    await refresh({ immediate: true })
    await waitForAlert('Importing from clipboard', { timeout: 60000 })
    // The few thoughts left import quickly enough that the final progress alert can be cleared before it is seen, so
    // wait for the last thought instead.
    await waitForEditable('b', { timeout: 90000 })
  } finally {
    await page.emulateCPUThrottling(null)
  }

  expect(await exportThoughts()).toBe(`
- x
- a
${outline(children, 1)}
- b
- y
`)
  // the throttled reload and import take longer than the other tests
}, 180000)

// https://github.com/cybersemics/em/issues/6298
it('resumes a paste interrupted after its first thought into the thought it was pasted into', async () => {
  const values = Array.from({ length: 10 }, (_, i) => `t${i + 1}`)

  await paste(`
    - x
  `)
  await clickThought('x')
  await press('Enter')
  await waitForEditable('')

  await setClipboard({ text: outline(values) })
  await press('Insert', { shift: true })
  // The second thought is imported only once the first is saved and its checkpoint recorded, so refreshing as soon as it
  // is shown interrupts the import after its first thought.
  await waitForEditable('t2', { timeout: 20000 })

  // The thoughtspace is not idle until the import finishes, so a refresh that waits for idle would land after it.
  await refresh({ immediate: true })
  await waitForAlert('Importing from clipboard', { timeout: 20000 })
  // The few thoughts left import quickly enough that the final progress alert can be cleared before it is seen, so
  // wait for the last thought instead.
  await waitForEditable('t10', { timeout: 30000 })

  expect(await exportThoughts()).toBe(`
- x
${outline(values)}
`)
})

// https://github.com/cybersemics/em/issues/6499
it('resumes the children of a thought into it when an earlier sibling has the same value', async () => {
  const children = Array.from({ length: 10 }, (_, i) => `u${i + 1}`)

  await press('Enter')
  await waitForEditable('')

  await setClipboard({ text: `- a\n- a\n${outline(children, 1)}` })
  await press('Insert', { shift: true })
  // Refresh partway through the children of the second a. They are not shown while it is collapsed, so time the refresh
  // from the progress alert instead. u3 is the 5th of 12 thoughts, so it is recorded at 41.7%.
  await page.waitForFunction(
    () => {
      const match = document.querySelector('[data-testid="alert-content"]')?.textContent?.match(/([\d.]+)%/)
      return !!match && Number(match[1]) >= 40
    },
    { timeout: 20000, polling: 'mutation' },
  )

  // The thoughtspace is not idle until the import finishes, so a refresh that waits for idle would land after it.
  await refresh({ immediate: true })
  await waitForAlert('Importing from clipboard', { timeout: 20000 })
  // The cursor is set on the first thought the resumed import creates, which shows the rest as they are imported.
  await waitForEditable('u10', { timeout: 30000 })

  expect(await exportThoughts()).toBe(`
- a
- a
${outline(children, 1)}
`)
})
