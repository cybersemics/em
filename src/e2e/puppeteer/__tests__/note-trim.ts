import clickNote from '../helpers/clickNote'
import clickThought from '../helpers/clickThought'
import exportThoughts from '../helpers/exportThoughts'
import keyboard from '../helpers/keyboard'
import paste from '../helpers/paste'
import press from '../helpers/press'
import waitUntil from '../helpers/waitUntil'
import { page } from '../session'

// https://github.com/cybersemics/em/issues/5084
// A note saves whitespace as a thought does: spaces typed at either end are never saved.
it('does not save spaces typed at either end of a note, or steal focus from the thought clicked next', async () => {
  await paste(`
    - a
      - =note
        - seed
  `)
  await clickThought('a')
  await clickNote('seed')
  await press('Home')
  await keyboard.type('  ')
  await press('End')
  await keyboard.type('  ')

  await clickThought('a')
  await waitUntil(() => window.getSelection()?.focusNode?.textContent === 'a')
  expect(await page.$eval('[aria-label="note-editable"]', element => element.innerHTML)).toBe('seed')
  expect(await exportThoughts()).toBe(`
- a
  - =note
    - seed
`)
})
