import createLightRenderer from './createLightRenderer'
import { LightPicture } from './lightPicture'
import manageLightRenderer from './manageLightRenderer'

/** The renderer for lights that are moving. Its own canvas goes in the page, because handing over every frame from the shared renderer used about twice the power on an iPhone. */
let renderer: ReturnType<typeof createLightRenderer<HTMLCanvasElement>> = null

/** Whether a light group is using the canvas. There is only one, because browsers limit how many GPU contexts a page can have. */
let isClaimed = false

/** Sets up the renderer. Blocks the main thread while the shader compiles, so call it when em is not busy. */
const prepare = () => {
  // OffscreenCanvas is what the shared renderer needs. Without it, light groups are drawn with CSS.
  if (renderer || typeof OffscreenCanvas === 'undefined') return
  manageLightRenderer(document.createElement('canvas'), next => {
    renderer = next
  })
}

/** Reserves the canvas for a light group, which puts it in the page and passes it to release when it unmounts. Returns null if another group has it, in which case the group's movement is drawn by the shared renderer instead. */
const claim = (): HTMLCanvasElement | null => {
  if (!renderer || isClaimed) return null
  isClaimed = true
  return renderer.canvas
}

/** Draws straight to the canvas in the page. Returns false if the GPU context is lost. */
const draw = (picture: LightPicture): boolean => {
  if (!renderer) return false
  renderer.draw(picture)
  return true
}

/** Takes the canvas out of the page so that another light group can use it. */
const release = (canvas: HTMLCanvasElement) => {
  canvas.remove()
  isClaimed = false
}

const movingLightRenderer = { claim, draw, prepare, release }

export default movingLightRenderer
