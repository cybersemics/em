import { page } from '../session'

/** Waits for the exact set of rendered context counts, including late arrivals after reload. */
const waitForSuperscripts = async (expected: string[]) => {
  try {
    await page.waitForFunction(
      counts => {
        const badges = document.querySelectorAll('[role=superscript]')
        return badges.length === counts.length && counts.every((count, i) => badges[i].textContent === count)
      },
      { timeout: 4000 },
      expected,
    )
  } catch {
    const actual = await page.$$eval('[role=superscript]', badges => badges.map(badge => badge.textContent))
    throw new Error(`Expected superscripts ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}.`)
  }
}

export default waitForSuperscripts
