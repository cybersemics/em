import clickThought from '../helpers/clickThought'
import paste from '../helpers/paste'
import refresh from '../helpers/refresh'
import waitForEditable from '../helpers/waitForEditable'
import { page } from '../session'
import { usePersistentTreecrdtStorage } from '../setup'

vi.setConfig({ testTimeout: 20000 })
usePersistentTreecrdtStorage()

/** Waits until the cursor thought's superscript reads the given number. On timeout, throws with the superscript that was actually rendered. */
const waitForCursorSuperscript = async (n: string) => {
  try {
    await page.waitForFunction(
      (n: string) => document.querySelector('[data-editing=true] [role=superscript]')?.textContent === n,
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
it.skip('does not count a context inside a meta attribute of an unloaded branch after refresh', async () => {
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
