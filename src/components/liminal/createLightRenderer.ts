import type Light from './Light'
import type { LightLength } from './Light'
import { LIGHT_FALLOFF, MAX_LIGHTS } from './constants'
import fragmentSource from './lights.frag?raw'
import vertexSource from './lights.vert?raw'

/** Everything that decides what a finished picture of a light group looks like. All measurements are in device pixels. */
export interface LightPicture {
  /** Width of the canvas. */
  width: number
  /** Height of the canvas. */
  height: number
  /** The group's box, measured from the canvas's top left. The canvas can be smaller, covering only what is on screen. */
  box: { left: number; top: number; width: number; height: number }
  /** Device pixels per CSS pixel. */
  pixelRatio: number
  lights: Light[]
  strength: number
}

/** Converts a length to a fraction of the side it is measured along. */
const fraction = (length: LightLength, side: number): number =>
  typeof length === 'number' ? length / side : parseFloat(length) / 100

/** Reads the channels of an rgb() color, from 0 to 1. */
const channels = (color: Light['color']): number[] => (color.match(/[\d.]+/g) ?? []).map(channel => +channel / 255)

/** Sets up a WebGL 2 renderer for light groups on the given canvas. Returns null when WebGL 2 is not available. */
const createLightRenderer = <T extends HTMLCanvasElement | OffscreenCanvas>(
  canvas: T,
  {
    growOnly,
  }: {
    /** Leaves the canvas larger than the picture instead of shrinking it to fit. The picture is drawn in its top left corner. */
    growOnly?: boolean
  } = {},
) => {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: false,
    depth: false,
    premultipliedAlpha: true,
  }) as WebGL2RenderingContext | null
  if (!gl) return null

  const program = gl.createProgram()
  const sources: [number, string][] = [
    [gl.VERTEX_SHADER, vertexSource],
    // The version must stay on the first line, so the definitions go after it.
    [
      gl.FRAGMENT_SHADER,
      fragmentSource.replace(
        '\n',
        `\n#define MAX_LIGHTS ${MAX_LIGHTS}\n#define LIGHT_FALLOFF ${LIGHT_FALLOFF.toFixed(3)}\n`,
      ),
    ],
  ]
  sources.forEach(([type, source]) => {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  })
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    // A lost context also fails to link, and is not worth reporting.
    if (!gl.isContextLost()) {
      console.error('Could not set up the light renderer.', gl.getProgramInfoLog(program))
    }
    return null
  }
  gl.useProgram(program)

  /** Finds one of the shader's inputs. */
  const uniform = (name: string) => gl.getUniformLocation(program, name)
  const uniforms = {
    height: uniform('uHeight'),
    box: uniform('uBox'),
    strength: uniform('uStrength'),
    count: uniform('uCount'),
    geometry: uniform('uGeometry'),
    turn: uniform('uTurn'),
    color: uniform('uColor'),
  }

  return {
    canvas,
    /** Draws a light group, resizing the canvas to fit unless it only grows. */
    draw: ({ width, height, box, pixelRatio, lights, strength }: LightPicture) => {
      if (lights.length > MAX_LIGHTS) throw new Error(`A LightGroup can have at most ${MAX_LIGHTS} lights.`)
      // Setting a canvas's size clears it, even when the size is the same.
      if (growOnly ? canvas.width < width : canvas.width !== width) canvas.width = width
      if (growOnly ? canvas.height < height : canvas.height !== height) canvas.height = height
      // The box in CSS pixels, which lights with numeric lengths are measured in.
      const boxWidth = box.width / pixelRatio
      const boxHeight = box.height / pixelRatio

      // WebGL measures from the bottom left.
      gl.viewport(0, canvas.height - height, width, height)
      gl.uniform1f(uniforms.height, canvas.height)
      gl.uniform4f(uniforms.box, box.left, box.top, box.width, box.height)
      gl.uniform1f(uniforms.strength, strength)
      gl.uniform1i(uniforms.count, lights.length)
      gl.uniform4fv(
        uniforms.geometry,
        lights.flatMap(({ x, y, rx, ry }) => [
          fraction(x, boxWidth),
          fraction(y, boxHeight),
          fraction(rx, boxWidth),
          fraction(ry, boxHeight),
        ]),
      )
      gl.uniform2fv(
        uniforms.turn,
        lights.flatMap(({ rotate = 0, peak }) => [(rotate * Math.PI) / 180, peak]),
      )
      gl.uniform3fv(
        uniforms.color,
        lights.flatMap(({ color }) => channels(color)),
      )
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
  }
}

export default createLightRenderer
