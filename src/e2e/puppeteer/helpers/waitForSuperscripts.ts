import { page } from '../session'

/** Match each badge to its thought, including duplicate rows in any render order. */
const waitForSuperscripts = async (...expected: [value: string, count: number][]) => {
  try {
    await page.waitForFunction(
      pairs => {
        const remaining = pairs.slice()
        const badges = Array.from(document.querySelectorAll('[role=superscript]'))
        return (
          badges.length === remaining.length &&
          badges.every(badge => {
            const value = badge.closest('[aria-label=child]')?.querySelector('[data-editable]')?.textContent
            const index = remaining.findIndex(
              ([thought, count]) => thought === value && String(count) === badge.textContent,
            )
            if (index < 0) return false
            remaining.splice(index, 1)
            return true
          })
        )
      },
      { timeout: 4000 },
      expected,
    )
  } catch {
    const actual = await page.$$eval('[role=superscript]', badges =>
      badges.map(badge => [
        badge.closest('[aria-label=child]')?.querySelector('[data-editable]')?.textContent,
        badge.textContent,
      ]),
    )
    throw new Error(`Expected superscripts ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}.`)
  }
}

export default waitForSuperscripts
