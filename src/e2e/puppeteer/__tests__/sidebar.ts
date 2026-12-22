import path from 'path'
import configureSnapshots from '../configureSnapshots'
import click from '../helpers/click'
import clickThought from '../helpers/clickThought'
import clickToolbar from '../helpers/clickToolbar'
import dismissAlert from '../helpers/dismissAlert'
import hideVisibility from '../helpers/hideVisibility'
import keyboard from '../helpers/keyboard'
import newThought from '../helpers/newThought'
import openSidebar from '../helpers/openSidebar'
import paste from '../helpers/paste'
import press from '../helpers/press'
import screenshot from '../helpers/screenshot'
import setFontSize from '../helpers/setFontSize'
import setTheme from '../helpers/setTheme'
import waitForEditable from '../helpers/waitForEditable'
import waitForSelector from '../helpers/waitForSelector'
import waitUntil from '../helpers/waitUntil'
import { page } from '../session'

expect.extend({
  toMatchImageSnapshot: configureSnapshots({ fileName: path.basename(__filename).replace('.ts', '') }),
})

vi.setConfig({ testTimeout: 60000, hookTimeout: 20000 })

/** Screenshot without the toolbar. */
const screenshotWithoutToolbarIcons = async () => {
  await hideVisibility('[data-testid="toolbar-icon"]')
  // New-thought command alerts are transient and unrelated to the sidebar snapshot.
  await hideVisibility('[data-testid="alert"]')
  return screenshot()
}

describe('sidebar', () => {
  it('empty sidebar', async () => {
    await openSidebar()

    expect(await screenshotWithoutToolbarIcons()).toMatchImageSnapshot({ customSnapshotIdentifier: 'sidebar-empty' })

    await setTheme('Light')

    expect(await screenshotWithoutToolbarIcons()).toMatchImageSnapshot({
      customSnapshotIdentifier: 'sidebar-empty-light',
    })
  })

  // The sidebar follows the user's font size. See docs/liminal-ui/a11y.md.
  it.each([13, 30])('empty sidebar at font size %i', async fontSize => {
    await setFontSize(fontSize)
    await openSidebar()

    // The footer shows the commit and a random session id, which would change the snapshot on every run.
    await hideVisibility('[aria-label="footer"]')

    expect(await screenshotWithoutToolbarIcons()).toMatchImageSnapshot({
      customSnapshotIdentifier: `sidebar-empty-font-size-${fontSize}`,
    })
  })

  it('recently edited thoughts', async () => {
    await press('Enter')
    await keyboard.type('a')
    await waitForSelector('[aria-label=menu]', { hidden: true })

    await openSidebar()
    await click('[data-testid=sidebar-section-picker]')
    await click('[data-testid=sidebar-recentlyEdited]')

    expect(await screenshotWithoutToolbarIcons()).toMatchImageSnapshot({
      customSnapshotIdentifier: 'sidebar-recently-edited',
    })

    await setTheme('Light')

    expect(await screenshotWithoutToolbarIcons()).toMatchImageSnapshot({
      customSnapshotIdentifier: 'sidebar-recently-edited-light',
    })
  })

  // https://github.com/cybersemics/em/issues/5848
  it('empty favorite shows the empty-thought placeholder', async () => {
    await newThought()
    await clickToolbar('Add to Favorites')
    await dismissAlert()
    await openSidebar()

    const favoriteText = await page.$eval('[data-testid="favorites"] [data-thought-link]', el => el.textContent)
    expect(favoriteText).toBe('This is an empty thought')

    const placeholderStyle = await page.$eval('[data-testid="favorites"] ::-p-text(This is an empty thought)', el => {
      const { color, fontStyle } = getComputedStyle(el)
      return { color, fontStyle }
    })
    const outlinePlaceholderColor = await page.$eval('[data-editable]', el => getComputedStyle(el, '::before').color)
    expect(placeholderStyle).toEqual({ color: outlinePlaceholderColor, fontStyle: 'italic' })
  })

  // https://github.com/cybersemics/em/issues/5848
  it('empty ancestor in a favorite breadcrumb shows the empty-thought placeholder', async () => {
    await newThought()
    await clickToolbar('Add to Favorites')
    await dismissAlert()
    await press('Enter', { meta: true })
    await waitForEditable('')
    await clickToolbar('Add to Favorites')
    await dismissAlert()
    await openSidebar()

    const breadcrumbs = await page.$$eval(
      '[data-testid="favorites"] [aria-label="context-breadcrumbs"] [data-thought-link]',
      links => links.map(link => link.textContent),
    )
    expect(breadcrumbs).toEqual(['This is an empty thought'])
  })

  // https://github.com/cybersemics/em/issues/6232
  it('shows no scrollbar when the favorites fit', async () => {
    // Arrange without typing. Typing triggers distraction-free typing, which unmounts the toolbar out from under the click.
    await paste('classroom')
    await clickThought('classroom')
    await clickToolbar('Add to Favorites')
    await dismissAlert()
    await openSidebar()

    // Headless Chrome hides native scrollbars, so the native one is checked by whether it is turned off. WebKit draws it
    // whenever it is on, even with nothing to scroll.
    const scrollbar = await page.$eval('[data-scroll-at-edge]', el => {
      const thumb = document.querySelector('[data-testid="scrollbar-thumb"]')
      return { native: getComputedStyle(el).scrollbarWidth, thumbOpacity: thumb && getComputedStyle(thumb).opacity }
    })
    expect(scrollbar).toEqual({ native: 'none', thumbOpacity: '0' })
  })

  // https://github.com/cybersemics/em/issues/6232
  it('shows a thumb shorter than the list while scrolling favorites that overflow', async () => {
    await paste(Array.from({ length: 30 }, (_, i) => `- favorite ${i + 1}\n  - =favorite`).join('\n'))
    await openSidebar()

    await page.$eval('[data-scroll-at-edge]', el => el.scrollBy(0, 100))
    // the thumb updates on the scroll event
    await waitUntil(() => document.querySelector('[data-scroll-at-edge]')!.scrollTop > 0)
    await page.evaluate(() => new Promise(requestAnimationFrame))

    const scrollbar = await page.$eval('[data-scroll-at-edge]', el => {
      const thumb = document.querySelector<HTMLElement>('[data-testid="scrollbar-thumb"]')
      return {
        thumbOpacity: thumb?.style.opacity ?? null,
        shorterThanList: !!thumb && thumb.getBoundingClientRect().height < el.clientHeight,
      }
    })
    expect(scrollbar).toEqual({ thumbOpacity: '1', shorterThanList: true })
  })
})
