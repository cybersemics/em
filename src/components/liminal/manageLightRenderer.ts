import createLightRenderer from './createLightRenderer'

/** Sets up a renderer on a canvas, and sets it up again whenever the browser takes its GPU context away and gives it back. Calls onChange with the renderer when it is ready, and with null while it cannot be used. */
const manageLightRenderer = <T extends HTMLCanvasElement | OffscreenCanvas>(
  canvas: T,
  onChange: (renderer: ReturnType<typeof createLightRenderer<T>>) => void,
  options?: Parameters<typeof createLightRenderer<T>>[1],
) => {
  /** Compiles the shader. Drawing once makes the browser finish compiling now rather than when a surface opens. */
  const setUp = () => {
    const renderer = createLightRenderer(canvas, options)
    renderer?.draw({
      width: 1,
      height: 1,
      area: { x: 0, y: 0, width: 1, height: 1 },
      mask: [0, 0, 1, 1],
      pixelRatio: 1,
      settings: { lights: [], variants: [''], strength: 1 },
      weights: [1],
    })
    onChange(renderer)
  }

  canvas.addEventListener('webglcontextlost', (event: Event) => {
    // Without this, the browser never restores the context.
    event.preventDefault()
    onChange(null)
  })
  canvas.addEventListener('webglcontextrestored', setUp)
  setUp()
}

export default manageLightRenderer
