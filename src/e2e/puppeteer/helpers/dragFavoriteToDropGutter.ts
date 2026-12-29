import { page } from '../session'
import findFavoriteItem from './findFavoriteItem'
import waitUntil from './waitUntil'

/** Drags a favorite in the sidebar to the right edge of the screen with the mouse, and drops it there to remove it from favorites. */
const dragFavoriteToDropGutter = async (value: string) => {
  const favorite = (await findFavoriteItem(value)).asElement()
  const boundingBox = await favorite?.boundingBox()
  if (!boundingBox) throw new Error(`Favorite "${value}" not found.`)
  const viewport = page.viewport()
  if (!viewport) throw new Error('Viewport not available.')

  await page.mouse.move(boundingBox.x + boundingBox.width / 2, boundingBox.y + boundingBox.height / 2)
  await page.mouse.down()

  // The gutter is mounted only while dragging, so start the drag before moving onto it.
  await page.mouse.move(viewport.width / 2, viewport.height / 2)
  await page.locator('[data-drag-in-progress="true"]').wait()

  // Center of the 2em drop zone
  await page.mouse.move(viewport.width - 16, viewport.height / 2, { steps: 2 })
  await page.mouse.up()
  await waitUntil(() => !document.querySelector('[data-drag-in-progress="true"]'))
}

export default dragFavoriteToDropGutter
