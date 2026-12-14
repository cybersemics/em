import clickThought from '../helpers/clickThought'
import paste from '../helpers/paste'
import press from '../helpers/press'
import refresh from '../helpers/refresh'
import waitForEditable from '../helpers/waitForEditable'
import { page } from '../session'
import { usePersistentTreecrdtStorage } from '../setup'

vi.setConfig({ testTimeout: 20000 })
usePersistentTreecrdtStorage()

/** Waits until the cursor thought's superscript reads the given number or disappears for null. On timeout, throws with the superscript that was actually rendered. */
const waitForCursorSuperscript = async (n: string | null) => {
  try {
    await page.waitForFunction(
      (n: string | null) => {
        const cursor = document.querySelector('[data-editing=true]')
        return !!cursor && (cursor.querySelector('[role=superscript]')?.textContent ?? null) === n
      },
      { timeout: 6000 },
      n,
    )
  } catch {
    const superscript = await page.evaluate(
      () => document.querySelector('[data-editing=true] [role=superscript]')?.textContent ?? null,
    )
    throw new Error(`Expected the cursor thought's superscript to be ${n}, but it was ${superscript}.`)
  }
}

// https://github.com/cybersemics/em/issues/6505
it('does not count a context inside a meta attribute of an unloaded branch after refresh', async () => {
  await paste(`
    - a
    - b
      - c
        - d
          - e
            - =note
              - a
    - x
      - a
  `)

  // b and x collapse, so after the refresh neither x/a nor the =note context is loaded
  await clickThought('a')

  await refresh()
  await waitForEditable('a')

  // a and x/a are visible contexts; b/c/d/e/=note/a is hidden
  await waitForCursorSuperscript('2')
})

// https://github.com/cybersemics/em/issues/6505
it('removes the cursor superscript when hidden thoughts are turned off', async () => {
  await paste(`
    - a
    - b
      - c
        - d
          - e
            - =note
              - a
  `)
  await clickThought('a')
  await refresh()
  await waitForEditable('a')

  await press('h', { alt: true, shift: true })
  await clickThought('b')
  await clickThought('a')
  await waitForCursorSuperscript('2')

  await press('h', { alt: true, shift: true })
  await waitForCursorSuperscript(null)
})

// https://github.com/cybersemics/em/issues/6505
it('counts a deep visible match without flashing the hidden match on refresh', async () => {
  await paste(`
    - a
    - b
      - c
        - d
          - e
            - =note
              - a
            - visible
              - a
  `)
  await clickThought('a')
  await waitForCursorSuperscript('2')

  // Start sampling before the app initializes. Waiting for the final 2 alone misses an earlier painted 3.
  await page.evaluateOnNewDocument(() => {
    /** Records the first badge rendered on the selected thought after refresh. */
    const sample = () => {
      const badge = document.querySelector('[data-editing=true] [role=superscript]')?.textContent
      if (badge) sessionStorage.setItem('firstCursorSuperscript', badge)
      else requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
  })
  await refresh()

  await page.waitForFunction(() => sessionStorage.getItem('firstCursorSuperscript') !== null)
  expect(await page.evaluate(() => sessionStorage.getItem('firstCursorSuperscript'))).toBe('2')
  await waitForCursorSuperscript('2')
})
