import type { LightColor, LightLength } from './Light'
import type LightSettings from './LightSettings'
import { LIGHT_FALLOFF, MAX_LIGHTS, MAX_VARIANTS } from './constants'
import lightColor from './lightColor'
import { LightPicture } from './lightPicture'
import fragmentSource from './lights.frag?raw'
import vertexSource from './lights.vert?raw'

/** Converts a length to a fraction of the side of the area it is measured along. */
const fraction = (length: LightLength, side: number): number =>
  typeof length === 'number' ? length / side : parseFloat(length) / 100

/** Reads the channels of an rgb() color, from 0 to 1. */
const channels = (color: LightColor): number[] => (color.match(/[\d.]+/g) ?? []).map(channel => +channel / 255)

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
        `\n#define MAX_LIGHTS ${MAX_LIGHTS}\n#define MAX_VARIANTS ${MAX_VARIANTS}\n#define LIGHT_FALLOFF ${LIGHT_FALLOFF.toFixed(3)}\n`,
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
    area: uniform('uArea'),
    aspectRatio: uniform('uAspectRatio'),
    mask: uniform('uMask'),
    weight: uniform('uWeight'),
    strength: uniform('uStrength'),
    additive: uniform('uAdditive'),
    count: uniform('uCount'),
    geometry: uniform('uGeometry'),
    turn: uniform('uTurn'),
    color: uniform('uColor'),
  }

  /** The settings that the shader already has. */
  let loaded: LightSettings | null = null

  return {
    canvas,
    /** Draws a light group, resizing the canvas to fit unless it only grows. */
    draw: ({ width, height, area, mask, pixelRatio, settings, weights }: LightPicture) => {
      const { lights, variants, strength, additive, aspectRatio } = settings
      if (lights.length > MAX_LIGHTS || variants.length > MAX_VARIANTS) {
        throw new Error(`A LightGroup can have at most ${MAX_LIGHTS} lights and ${MAX_VARIANTS} variants.`)
      }
      // Setting a canvas's size clears it, even when the size is the same.
      if (growOnly ? canvas.width < width : canvas.width !== width) canvas.width = width
      if (growOnly ? canvas.height < height : canvas.height !== height) canvas.height = height
      // The area in CSS pixels, which lights with numeric lengths are measured in.
      const areaWidth = area.width / pixelRatio
      const areaHeight = area.height / pixelRatio

      // WebGL measures from the bottom left.
      gl.viewport(0, canvas.height - height, width, height)
      gl.uniform1f(uniforms.height, canvas.height)
      gl.uniform4f(uniforms.area, area.x, area.y, area.width, area.height)
      gl.uniform1f(uniforms.aspectRatio, aspectRatio ?? area.width / area.height)
      gl.uniform1f(uniforms.strength, strength)
      gl.uniform1i(uniforms.additive, additive ? 1 : 0)
      gl.uniform4fv(uniforms.mask, mask)
      gl.uniform1fv(
        uniforms.weight,
        Array.from({ length: MAX_VARIANTS }, (_, i) => weights[i] ?? 0),
      )
      gl.uniform1i(uniforms.count, lights.length)
      // WebGL rejects empty arrays.
      if (lights.length > 0) {
        gl.uniform4fv(
          uniforms.geometry,
          lights.flatMap(({ x, y, rx, ry }) => [
            fraction(x, areaWidth),
            fraction(y, areaHeight),
            fraction(rx, areaWidth),
            fraction(ry, areaHeight),
          ]),
        )
      }
      // The rest only changes with the settings, so moving lights do not send it again on every frame.
      if (lights.length > 0 && settings !== loaded) {
        loaded = settings
        gl.uniform2fv(
          uniforms.turn,
          lights.flatMap(({ rotate = 0, peak }) => [(rotate * Math.PI) / 180, peak]),
        )
        // Each variant's colors start at a multiple of MAX_LIGHTS, so the unused lights between them are left black.
        gl.uniform3fv(
          uniforms.color,
          variants.flatMap(variant =>
            Array.from({ length: MAX_LIGHTS }, (_, i) =>
              lights[i] ? channels(lightColor(lights[i], variant)) : [0, 0, 0],
            ).flat(),
          ),
        )
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
  }
}

export default createLightRenderer
