import type { LightColor, LightLength } from './Light'
import type LightSettings from './LightSettings'
import { LIGHT_FALLOFF, MAX_COLORS, MAX_LAYERS, MAX_LIGHTS, MAX_VARIANTS } from './constants'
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
        `\n#define MAX_LIGHTS ${MAX_LIGHTS}\n#define MAX_COLORS ${MAX_COLORS}\n#define MAX_LAYERS ${MAX_LAYERS}\n#define MAX_VARIANTS ${MAX_VARIANTS}\n#define LIGHT_FALLOFF ${LIGHT_FALLOFF.toFixed(3)}\n`,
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
    layerCount: uniform('uLayerCount'),
    area: uniform('uArea'),
    layer: uniform('uLayer'),
    layerEnd: uniform('uLayerEnd'),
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
    draw: ({ width, height, areas, mask, pixelRatio, settings, weights }: LightPicture) => {
      const { layers, variants, strength, additive } = settings
      const lights = layers.flatMap(layer => layer.lights)
      if (
        layers.length > MAX_LAYERS ||
        lights.length > MAX_LIGHTS ||
        variants.length > MAX_VARIANTS ||
        lights.length * variants.length > MAX_COLORS
      ) {
        throw new Error(
          `A LightGroup can have at most ${MAX_LAYERS} layers, ${MAX_LIGHTS} lights, ${MAX_VARIANTS} variants and ${MAX_COLORS} colors.`,
        )
      }
      // Setting a canvas's size clears it, even when the size is the same.
      if (growOnly ? canvas.width < width : canvas.width !== width) canvas.width = width
      if (growOnly ? canvas.height < height : canvas.height !== height) canvas.height = height

      // WebGL measures from the bottom left.
      gl.viewport(0, canvas.height - height, width, height)
      gl.uniform1f(uniforms.height, canvas.height)
      gl.uniform1f(uniforms.strength, strength)
      gl.uniform1i(uniforms.additive, additive ? 1 : 0)
      gl.uniform4fv(uniforms.mask, mask)
      gl.uniform1fv(
        uniforms.weight,
        Array.from({ length: MAX_VARIANTS }, (_, i) => weights[i] ?? 0),
      )
      gl.uniform1i(uniforms.layerCount, layers.length)
      // WebGL rejects empty arrays.
      if (lights.length > 0) {
        gl.uniform4fv(
          uniforms.area,
          areas.flatMap(({ x, y, width, height }) => [x, y, width, height]),
        )
        gl.uniform2fv(
          uniforms.layer,
          layers.flatMap(({ aspectRatio, strength }, i) => [aspectRatio ?? areas[i].width / areas[i].height, strength]),
        )
        gl.uniform4fv(
          uniforms.geometry,
          layers.flatMap((layer, i) => {
            // Lights with numeric lengths are measured in CSS pixels.
            const areaWidth = areas[i].width / pixelRatio
            const areaHeight = areas[i].height / pixelRatio
            return layer.lights.flatMap(({ x, y, rx, ry }) => [
              fraction(x, areaWidth),
              fraction(y, areaHeight),
              fraction(rx, areaWidth),
              fraction(ry, areaHeight),
            ])
          }),
        )
      }
      // The rest only changes with the settings, so moving lights do not send it again on every frame.
      if (lights.length > 0 && settings !== loaded) {
        loaded = settings
        gl.uniform1i(uniforms.count, lights.length)
        // Where each layer's lights end in the list of all lights.
        gl.uniform1iv(
          uniforms.layerEnd,
          layers.map((_, i) => layers.slice(0, i + 1).flatMap(layer => layer.lights).length),
        )
        gl.uniform2fv(
          uniforms.turn,
          lights.flatMap(({ rotate = 0, peak }) => [(rotate * Math.PI) / 180, peak]),
        )
        gl.uniform3fv(
          uniforms.color,
          variants.flatMap(variant => lights.flatMap(light => channels(lightColor(light, variant)))),
        )
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
  }
}

export default createLightRenderer
