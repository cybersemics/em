import clickThought from '../helpers/clickThought'
import keyboard from '../helpers/keyboard'
import paste from '../helpers/paste'
import press from '../helpers/press'
import refresh from '../helpers/refresh'
import trackCursorSuperscript from '../helpers/trackCursorSuperscript'
import waitForBrowserSettled from '../helpers/waitForBrowserSettled'
import waitForCursor from '../helpers/waitForCursor'
import waitForEditable from '../helpers/waitForEditable'
import waitForSelector from '../helpers/waitForSelector'
import waitForSuperscripts from '../helpers/waitForSuperscripts'
import waitForUrlCursor from '../helpers/waitForUrlCursor'
import waitUntil from '../helpers/waitUntil'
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
  await waitForSuperscripts(['a', 3], ['a', 3])
  await press('h', { alt: true, shift: true })
  await waitForSuperscripts(['a', 2])
})

// https://github.com/cybersemics/em/issues/6505
it('counts a buffered match but excludes a nested meta match in another collapsed branch', async () => {
  await paste(`
    - a
    - b
      - c
        - d
          - e
            - f
              - g
                - h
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
  // Start before initialization so a brief overcount cannot disappear inside refresh().
  await page.evaluateOnNewDocument(() => {
    /** Record the first count on a render frame, then stop sampling. */
    const sample = () => {
      const count = document.querySelector('[role=superscript]')?.textContent
      if (count) performance.mark('first-superscript', { detail: count })
      else requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
  })
  await refresh()
  const first = await page.waitForFunction(
    () => (performance.getEntriesByName('first-superscript')[0] as PerformanceMark)?.detail,
  )
  expect(await first.jsonValue()).toBe('2')
  await waitForSuperscripts(['a', 2])

  const frames = await trackCursorSuperscript()
  await press('h', { alt: true, shift: true })
  await waitForSuperscripts(['a', 3])
  expect(await frames.evaluate(stop => stop())).toEqual(['2', '3'])

  await clickThought('b')
  await waitForCursor('b')
  await clickThought('a')
  await waitForCursor('a')
  await press('h', { alt: true, shift: true })
  await waitForSuperscripts(['a', 2])
})

// https://github.com/cybersemics/em/issues/6505
it('counts buffered matches under each expanded occurrence in Context View', async () => {
  // Both topics and topic render as y. Each has its own children.
  await paste(`
    - x
      - topic
    - container
      - y
        - topics
          - pear
        - topic
          - apple
    - z
      - c
        - d
          - e
            - f
              - apple
              - pear
              - =note
                - apple
  `)
  // Navigate by cursor while the expanding rows are still moving under the pointer.
  await clickThought('x')
  await waitForCursor('x')
  await press('ArrowDown')
  await waitForUrlCursor('topic')
  await refresh()
  await press('s', { alt: true, shift: true })
  await waitForEditable('y')
  await press('ArrowDown')
  await waitForCursor('x')
  // Cursor navigation is throttled to one move per animation frame.
  await waitForBrowserSettled()
  await press('ArrowDown')
  await waitForCursor('y')
  await waitForEditable('pear')
  await waitForEditable('apple')
  await waitForSuperscripts(['topic', 3], ['pear', 2], ['apple', 2])

  await press('h', { alt: true, shift: true })
  await waitForSuperscripts(['topic', 3], ['pear', 2], ['apple', 3])
  await press('h', { alt: true, shift: true })
  await waitForSuperscripts(['topic', 3], ['pear', 2], ['apple', 2])
})

// https://github.com/cybersemics/em/issues/6505
it('keeps both ordinary matches when deleting a branch with a buffered third match', async () => {
  await paste(`
    - a
    - b
      - one
      - two
        - c
          - d
            - e
              - f
                - g
                  - a
    - x
      - =flag
      - a
  `)
  await clickThought('a')
  await waitForUrlCursor('a')
  await refresh()
  await waitForSuperscripts(['a', 3])

  await clickThought('b')
  await waitForEditable('two')
  await press('Backspace', { meta: true, alt: true, shift: true })
  await waitForUrlCursor('x')
  await waitForSuperscripts(['a', 2], ['a', 2])
  await refresh()
  await waitForSuperscripts(['a', 2], ['a', 2])
  await press('h', { alt: true, shift: true })
  await waitForEditable('=flag')
  await waitForSuperscripts(['a', 2], ['a', 2])

  // Context View pulls full thoughts, including the path up to the deleted ancestor.
  await press('ArrowUp')
  await waitForCursor('a')
  await press('s', { alt: true, shift: true })
  await waitForSelector('[aria-label=child] [aria-label=context-breadcrumbs]', { visible: true, timeout: 4000 })
  await waitForSuperscripts(['a', 2])
})

// https://github.com/cybersemics/em/issues/6505
it('keeps an ordinary buffered count visible throughout a hidden thoughts toggle', async () => {
  await paste(`
    - a
      - =flag
    - b
      - c
        - d
          - e
            - visible
              - a
  `)
  await clickThought('a')
  await waitForUrlCursor('a')
  await refresh()
  await waitForSuperscripts(['a', 2])
  await press('h', { alt: true, shift: true })
  await waitForEditable('=flag')
  await waitForBrowserSettled()

  const frames = await trackCursorSuperscript()
  await press('h', { alt: true, shift: true })
  await waitUntil(
    () => !Array.from(document.querySelectorAll('[data-editable]')).some(el => el.textContent === '=flag'),
  )
  await waitForSuperscripts(['a', 2])
  expect(await frames.evaluate(stop => stop())).toEqual(['2'])
})

it('rechecks a buffered occurrence when its ancestor becomes a meta attribute', async () => {
  await paste(`
    - a
    - folder
      - one
      - two
        - c
          - d
            - e
              - f
                - a
    - x
      - a
  `)
  await clickThought('a')
  await waitForUrlCursor('a')
  await refresh()
  await waitForSuperscripts(['a', 3])
  await clickThought('folder')
  await press('Home')
  await keyboard.type('=')
  await clickThought('a')
  await waitForSuperscripts(['a', 2])
})

// https://github.com/cybersemics/em/issues/6505
it('keeps the selected archive count when hiding other attributes', async () => {
  await paste(`
    - a
      - =archive
        - first
      - =flag
    - b
      - c
        - d
          - e
            - f
              - =archive
                - second
  `)
  await clickThought('a')
  await waitForUrlCursor('a')
  await refresh()
  await press('h', { alt: true, shift: true })
  await waitForEditable('=flag')
  await waitForSuperscripts(['=archive', 2])
  await clickThought('=archive')
  await waitForCursor('=archive')

  const frames = await trackCursorSuperscript()
  await press('h', { alt: true, shift: true })
  await waitUntil(
    () => !Array.from(document.querySelectorAll('[data-editable]')).some(el => el.textContent === '=flag'),
  )
  await waitForBrowserSettled()
  expect(await frames.evaluate(stop => stop())).toEqual(['2'])
})
