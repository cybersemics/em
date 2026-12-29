import { isAndroid } from '../../browser'
import liminalStore from '../../stores/liminalStore'
import createLightRenderer, { LightPicture } from './createLightRenderer'

/** The most pictures to keep after their light groups unmount, so reopening a surface does not draw its lights again. */
const MAX_IDLE = 4

/** The longest side of a picture, as a multiple of the screen's. Larger pictures still work, but make the shared canvas grow. */
const MAX_PICTURE = 1.2

/** A finished picture of a light group, on a canvas that can be put in the page. */
export interface FinishedPicture {
  canvas: HTMLCanvasElement
  /** Identifies what is drawn on the canvas. */
  key: string
}

/** The one renderer that draws every light group, on a hidden canvas. */
let renderer: ReturnType<typeof createLightRenderer<OffscreenCanvas>> = null

/** Whether setting up the renderer has been tried. After that, it only changes when the GPU context is lost or restored. */
let isPrepared = false

/** Pictures that are not in the page, most recently used last. */
let idle: FinishedPicture[] = []

/** Sets up the shared renderer, or switches light groups to CSS if it cannot be used. Does nothing after the first time. Blocks the main thread while the shader compiles, so call it when em is not busy. A light group that opens before then calls it itself. */
const prepare = () => {
  if (isPrepared) return
  isPrepared = true
  // OffscreenCanvas is missing in jsdom and in Safari before 16.4.
  if (typeof OffscreenCanvas === 'undefined') {
    liminalStore.update({ renderer: 'css' })
    return
  }
  // Android copies pictures out of a canvas that is big enough for any of them. See showPicture.
  const isCopied = isAndroid
  /** Converts a side of the screen to the longest picture it needs, in device pixels. */
  const longest = (side: number) => (isCopied ? Math.ceil(side * MAX_PICTURE * devicePixelRatio) : 1)
  const canvas = new OffscreenCanvas(longest(window.innerWidth), longest(window.innerHeight))

  /** Compiles the shader. Drawing once makes the browser finish compiling now rather than when a surface opens. */
  const setUp = () => {
    renderer = createLightRenderer(canvas, { growOnly: isCopied })
    renderer?.draw({
      width: 1,
      height: 1,
      box: { left: 0, top: 0, width: 1, height: 1 },
      pixelRatio: 1,
      lights: [],
      strength: 1,
    })
    liminalStore.update({ renderer: renderer ? 'webgl' : 'css' })
  }

  canvas.addEventListener('webglcontextlost', event => {
    // Without this, the browser never restores the context.
    event.preventDefault()
    renderer = null
    // The pictures may have been lost along with the context.
    idle = []
    liminalStore.update({ renderer: 'css' })
  })
  canvas.addEventListener('webglcontextrestored', setUp)
  setUp()
}

/** Moves the picture that was just drawn to a canvas that can be put in the page. */
const showPicture = (canvas: HTMLCanvasElement, source: OffscreenCanvas, { width, height }: LightPicture) => {
  canvas.width = width
  canvas.height = height
  const bitmap = source.transferToImageBitmap()
  if (isAndroid) {
    // Resizing the shared canvas to fit each picture blocked the main thread for up to 20 ms per picture on a Pixel 8, so there it keeps its size and each picture is copied out of its corner.
    const context = canvas.getContext('2d')
    if (context) context.globalCompositeOperation = 'copy'
    context?.drawImage(bitmap, 0, 0)
    bitmap.close()
    return
  }
  // Elsewhere the canvas already fits the picture. Hand the frame over rather than copying it with drawImage, which blocks the main thread on iOS.
  canvas.getContext('bitmaprenderer')?.transferFromImageBitmap(bitmap)
}

/** Returns a finished picture, drawing it only if it is not already in memory. The light group's current picture, if it has one, is returned unchanged when it still matches, and is otherwise drawn over. Pass the picture to release when it is no longer in the page. Returns null if WebGL cannot be used. */
const take = (picture: LightPicture, current: FinishedPicture | null): FinishedPicture | null => {
  const key = JSON.stringify(picture)
  if (current?.key === key) return current
  const finished = !current && idle.find(candidate => candidate.key === key)
  if (finished) {
    idle = idle.filter(candidate => candidate !== finished)
    return finished
  }
  prepare()
  if (!renderer) return null

  // Otherwise reuse the canvas that has been idle for longest. Making a new canvas each time let graphics memory climb on Android.
  const reused = current ?? (idle.length >= MAX_IDLE ? idle[0] : null)
  idle = idle.filter(candidate => candidate !== reused)
  const canvas = reused?.canvas ?? document.createElement('canvas')

  renderer.draw(picture)
  showPicture(canvas, renderer.canvas, picture)
  return { canvas, key }
}

/** Keeps a picture for the next time it is needed. */
const release = (finished: FinishedPicture) => {
  idle = [...idle, finished].slice(-MAX_IDLE)
}

const sharedLightRenderer = { prepare, release, take }

export default sharedLightRenderer
