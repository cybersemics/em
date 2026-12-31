import { KnownDevices } from 'puppeteer'
import { ElementHandle } from 'puppeteer'
import { JSHandle } from 'puppeteer'
import { AlertText } from '../../../constants'
import click from '../helpers/click'
import clickThought from '../helpers/clickThought'
import command from '../helpers/command'
import deviceEmulation from '../helpers/deviceEmulation'
import dismissAlert from '../helpers/dismissAlert'
import findFavoriteItem from '../helpers/findFavoriteItem'
import getEditable from '../helpers/getEditable'
import longPressThought from '../helpers/longPressThought'
import openSidebar from '../helpers/openSidebar'
import paste from '../helpers/paste'
import waitForAlert from '../helpers/waitForAlert'
import waitForEditable from '../helpers/waitForEditable'
import waitForSelector from '../helpers/waitForSelector'
import { page } from '../session'

vi.setConfig({ testTimeout: 20000, hookTimeout: 20000 })

deviceEmulation.useForSuite(KnownDevices['iPhone 15 Pro'])

/** Check if a thought is in the DOM. */
const isThoughtInDOM = async (value: string) => {
  const thoughtElement = await getEditable(value)
  const thoughtElementExists = await thoughtElement.evaluate(element => element !== null)
  return thoughtElementExists
}

/**
 * Drag a thought to the gutter and hold it there until the caller releases it.
 */
const holdOverDropGutter = async (nodeHandle: ElementHandle<Element> | JSHandle<undefined>) => {
  const boundingBox = await nodeHandle.asElement()?.boundingBox()

  if (!boundingBox) throw new Error('Bounding box of element not found.')

  const coordinate = {
    x: boundingBox.x + 1,
    y: boundingBox.y + boundingBox.height / 2,
  }

  await page.touchscreen.touchStart(coordinate.x, coordinate.y)

  // Selected bullets are already highlighted before the long press starts.
  await waitForSelector('body[data-drag-hold="true"]')

  // Drag to DropGutter
  const viewport = await page.viewport()
  if (!viewport) throw new Error('Viewport not available')

  const dropGutterPosition = {
    x: viewport.width - 16, // Center of the 2em (32px) drop zone
    y: viewport.height / 2, // Middle of the screen vertically
  }

  // Number of intermediate steps
  const steps = 10

  const deltaX = (dropGutterPosition.x - coordinate.x) / steps
  const deltaY = (dropGutterPosition.y - coordinate.y) / steps

  for (let i = 1; i <= steps; i++) {
    await page.touchscreen.touchMove(coordinate.x + deltaX * i, coordinate.y + deltaY * i)
  }

  // Wait for the "Drop to archive" alert
  await waitForAlert('Drop to archive')
}

describe('DropGutter: mobile only', () => {
  it('crosses out only the editable thought while holding a mixed selection over the gutter', async () => {
    await paste(`
      - Alpha
      - Bravo
        - =readonly
      - Keep
    `)
    const alpha = await waitForEditable('Alpha')
    const bravo = await waitForEditable('Bravo')
    await longPressThought(alpha, { edge: 'right' })
    await clickThought('Bravo')

    await holdOverDropGutter(alpha)

    const decorations = await page.evaluate(
      (a, b) => {
        if (!a || !b) throw new Error('Missing thought')
        return [getComputedStyle(a).textDecorationLine, getComputedStyle(b).textDecorationLine]
      },
      alpha,
      bravo,
    )
    expect(decorations).toEqual(['line-through', 'none'])
    await page.touchscreen.touchEnd()
    await waitForAlert('"Bravo" is read-only and cannot be archived.')
  })

  it('should remove favorite thought when dropped on DropGutter', async () => {
    await paste(`
        - a
        - b
        - c
        `)

    await clickThought('a')
    await click('[aria-label="Add to Favorites"]')

    // wait until the favorite alert appears
    await waitForAlert('Added "a" to favorites')

    await holdOverDropGutter(await waitForEditable('a'))
    await page.touchscreen.touchEnd()

    await waitForAlert('Archived "a"')

    // Assert that the thought element no longer exists
    expect(await isThoughtInDOM('a')).toBe(false)

    // Assert that other thoughts still exist
    expect(await isThoughtInDOM('b')).toBe(true)
    expect(await isThoughtInDOM('c')).toBe(true)
  })

  it('should remove normal thought when dropped on DropGutter', async () => {
    await paste(`
        - a
        - b
        - c
        `)

    await clickThought('a')

    await holdOverDropGutter(await waitForEditable('a'))
    await page.touchscreen.touchEnd()

    await waitForAlert('Archived "a"')

    // Assert that the thought element no longer exists
    expect(await isThoughtInDOM('a')).toBe(false)

    // Assert that other thoughts still exist
    expect(await isThoughtInDOM('b')).toBe(true)
    expect(await isThoughtInDOM('c')).toBe(true)
  })

  // https://github.com/cybersemics/em/issues/6624
  it('should name removing a favorite in the undo and redo alerts', async () => {
    await paste('- a')

    await clickThought('a')
    await click('[aria-label="Add to Favorites"]')
    await waitForAlert('Added "a" to favorites')
    await dismissAlert()

    await openSidebar()
    const boundingBox = await (await findFavoriteItem('a')).asElement()?.boundingBox()
    const viewport = page.viewport()
    if (!boundingBox || !viewport) throw new Error('Favorite "a" not found.')

    // long press the favorite and drag it to the DropGutter
    const x = boundingBox.x + boundingBox.width / 2
    const y = boundingBox.y + boundingBox.height / 2
    await page.touchscreen.touchStart(x, y)
    await waitForAlert(AlertText.ReorderFavorites)
    await page.touchscreen.touchMove((x + viewport.width) / 2, y)
    await page.touchscreen.touchMove(viewport.width - 16, y)
    await waitForAlert('Drop to remove')
    await page.touchscreen.touchEnd()
    await waitForAlert('Removed 1 thought from favorites')

    await command('undo')
    await waitForAlert('Undo: Remove from Favorites')

    await command('redo')
    await waitForAlert('Redo: Remove from Favorites')
  })
})
