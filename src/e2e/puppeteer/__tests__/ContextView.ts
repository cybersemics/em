import clickThought from '../helpers/clickThought'
import clickToolbar from '../helpers/clickToolbar'
import command from '../helpers/command'
import paste from '../helpers/paste'
import refresh from '../helpers/refresh'
import waitForBrowserSettled from '../helpers/waitForBrowserSettled'
import waitForCursor from '../helpers/waitForCursor'
import waitForEditable from '../helpers/waitForEditable'
import { page } from '../session'
import { usePersistentTreecrdtStorage } from '../setup'

vi.setConfig({ testTimeout: 20000 })
usePersistentTreecrdtStorage()

// using a puppeteer test since I can't get refresh to work in RTL tests
it('load buffered ancestors of contexts when context view is activated', async () => {
  const importText = `
    - m
    - a
      - b
        - c
          - m
    `
  await paste(importText)
  await waitForEditable('m')
  await clickThought('m')

  await refresh()

  await waitForEditable('m')

  await clickThought('m')
  await clickToolbar('Open Portal')

  // assert that c is loaded
  await waitForEditable('c')
})

it('home breadcrumb is not covered by the background of =archive', async () => {
  await paste(`
    - a
      - x
    - =archive
      - a
        - b
  `)
  await clickThought('a')
  await command('toggleContextView')
  await waitForEditable('=archive')

  // move the cursor to =archive so that the cursor overlay is rendered beside it
  await clickThought('=archive')
  await waitForCursor('=archive')
  await waitForBrowserSettled()

  const { homeIconBottom, thoughtTop, bulletCenter, highlightCenter } = await page.evaluate(() => {
    const context = document.querySelector('[aria-label="child"][data-editing=true]')
    const homeIcon = context?.querySelector('[aria-label="context-breadcrumbs"] [aria-label="logo"] path')
    // the thought has the same bounds as the annotation that paints the background
    const thought = context?.querySelector('[data-editable]')
    const glyph = context?.querySelector('[data-bullet="parent"]')
    const highlight = document.querySelector('[data-testid="bullet-cursor-overlay"]')
    if (!homeIcon || !thought || !glyph || !highlight) {
      throw new Error('Home breadcrumb, thought, bullet glyph, or cursor highlight not found.')
    }

    const glyphRect = glyph.getBoundingClientRect()
    const highlightRect = highlight.getBoundingClientRect()

    return {
      homeIconBottom: homeIcon.getBoundingClientRect().bottom,
      thoughtTop: thought.getBoundingClientRect().top,
      bulletCenter: glyphRect.top + glyphRect.height / 2,
      highlightCenter: highlightRect.top + highlightRect.height / 2,
    }
  })

  expect(homeIconBottom).toBeLessThanOrEqual(thoughtTop)

  // the cursor highlight reserves the same space for the breadcrumbs, so it stays centered on the bullet
  expect(Math.abs(bulletCenter - highlightCenter)).toBeLessThan(2)
})

it('cursor highlight below =archive is not covered by the background of =archive', async () => {
  await paste(`
    - a
      - x
    - =archive
      - a
        - b
  `)
  await clickThought('a')
  await command('toggleContextView')
  await clickThought('=archive')
  await clickThought('b')
  await waitForCursor('b')
  await waitForBrowserSettled()

  const { archiveBottom, highlightTop } = await page.evaluate(() => {
    // the thought has the same bounds as the annotation that paints the background
    const archive = [...document.querySelectorAll('[data-editable]')].find(el => el.innerHTML === '=archive')
    const highlight = document.querySelector('[data-testid="bullet-cursor-overlay"]')
    if (!archive || !highlight) throw new Error('=archive or cursor highlight not found.')

    return {
      archiveBottom: archive.getBoundingClientRect().bottom,
      highlightTop: highlight.getBoundingClientRect().top,
    }
  })

  expect(highlightTop).toBeGreaterThanOrEqual(archiveBottom)
})
