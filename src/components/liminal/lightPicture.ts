import type { LightLength } from './Light'
import LightSettings, { LightArea } from './LightSettings'
import areaAt from './areaAt'

/** How far past the screen to draw, as a fraction of its size. Dialogs open from 95% of their size, which brings a little more of their lights on screen. */
const OVERSCAN = 0.06

/** Where a canvas sits in its light group. In device pixels, except for the size of the group. */
export interface LightPlacement {
  left: number
  top: number
  width: number
  height: number
  /** The group's size in CSS pixels. */
  group: { width: number; height: number }
  /** The boxes of the group's LightLayers, in CSS pixels from the group's top left. Null when the group has none. */
  boxes: LightArea[] | null
}

/** Everything that decides what a finished picture of a light group looks like. In device pixels, measured from the canvas's top left, except for the settings. */
export interface LightPicture {
  width: number
  height: number
  /** The area that each layer's lights are measured from. */
  areas: LightArea[]
  /** The direction to measure the mask in, then the offset and scale that turn that distance into opacity. */
  mask: [number, number, number, number]
  pixelRatio: number
  settings: LightSettings
  /** Each variant's opacity. */
  weights: number[]
}

/** Works out the part of a group to draw along one axis, in device pixels from the start of the group. Covers whole CSS pixels: browsers blur the dithering of a canvas that ends partway through one, which brings back some of the banding. */
const visibleRange = ({
  start,
  bounds,
  areas,
  scale,
  screen,
}: {
  /** Where the group starts on the screen. */
  start: number
  /** The start and end of what can be drawn. */
  bounds: [number, number]
  /** The start and end of each area that the lights can fill. */
  areas: [number, number][]
  scale: number
  screen: number
}) => {
  // A group that fits on the screen is drawn whole, because its surface may still be about to slide into view.
  const overscan = (bounds[1] - bounds[0]) * scale <= screen ? Infinity : screen * OVERSCAN
  // The visible part in CSS pixels from the start of the group, before the group is scaled.
  const from = Math.max(bounds[0], (-overscan - start) / scale, Math.min(...areas.map(area => area[0])))
  const to = Math.min(bounds[1], (screen + overscan - start) / scale, Math.max(...areas.map(area => area[1])))
  const offset = Math.floor(from)
  const length = Math.ceil(to) - offset
  return { offset: Math.round(offset * devicePixelRatio), length: Math.round(length * devicePixelRatio) }
}

/** Measures the part of a light group that needs a canvas: the part that is on screen, and that its lights can reach. Returns null when there is none, such as while a surface is hidden. */
export const placeLights = (element: HTMLElement, { area, layers }: LightSettings): LightPlacement | null => {
  // The computed size keeps fractions of a pixel, and ignores the scale of a dialog that is opening.
  const style = getComputedStyle(element)
  const width = parseFloat(style.width)
  const height = parseFloat(style.height)
  if (!width || !height) return null

  const rect = element.getBoundingClientRect()
  // Below 1 while a dialog is opening.
  const scale = rect.width / width
  // Areas move in a straight line, so everything between the two states is inside their combined bounds.
  const areas = area ? [areaAt(area, 0), areaAt(area, 1)] : [{ x: 0, y: 0, width, height }]
  // A layer's box comes from CSS, so read where the browser put it. Its computed position ignores scale, like the size above.
  const boxes = layers.some(({ className }) => className)
    ? [...element.querySelectorAll('[data-light-layer]')].map(box => {
        const { left, top, width, height } = getComputedStyle(box)
        return { x: parseFloat(left), y: parseFloat(top), width: parseFloat(width), height: parseFloat(height) }
      })
    : null
  // Layers can reach outside the group, but lights without layers are cut off at its edge.
  const drawn = boxes ?? areas
  /** Finds the first start and last end of the given ranges. */
  const union = (ranges: [number, number][]): [number, number] => [
    Math.min(...ranges.map(range => range[0])),
    Math.max(...ranges.map(range => range[1])),
  ]
  const columns = drawn.map((box): [number, number] => [box.x, box.x + box.width])
  const rows = drawn.map((box): [number, number] => [box.y, box.y + box.height])
  const across = visibleRange({
    start: rect.left,
    bounds: boxes ? union(columns) : [0, width],
    areas: columns,
    scale,
    screen: window.innerWidth,
  })
  const down = visibleRange({
    start: rect.top,
    bounds: boxes ? union(rows) : [0, height],
    areas: rows,
    scale,
    screen: window.innerHeight,
  })
  return across.length > 0 && down.length > 0
    ? {
        left: across.offset,
        top: down.offset,
        width: across.length,
        height: down.length,
        group: { width, height },
        boxes,
      }
    : null
}

/** Places a canvas so that each of its pixels is exactly one pixel of the screen. */
export const placeCanvas = (canvas: HTMLCanvasElement, { left, top, width, height }: LightPlacement) => {
  Object.assign(canvas.style, {
    position: 'absolute',
    left: `${left / devicePixelRatio}px`,
    top: `${top / devicePixelRatio}px`,
    width: `${width / devicePixelRatio}px`,
    height: `${height / devicePixelRatio}px`,
  })
}

/** Works out the shader's mask from the distances written in JSX. */
const maskValues = ({ mask }: LightSettings, { left, top, group }: LightPlacement): LightPicture['mask'] => {
  // Fully visible everywhere.
  if (!mask) return [0, 0, 1, 1]
  const side = mask.edge === 'bottom' ? group.height : group.width
  /** Converts a distance to device pixels. */
  const toPixels = (length: LightLength) =>
    (typeof length === 'number' ? length : (parseFloat(length) / 100) * side) * devicePixelRatio
  // The masked edge, from the canvas's top left.
  const edge = side * devicePixelRatio - (mask.edge === 'bottom' ? top : left)
  const transparent = toPixels(mask.transparent)
  return [
    mask.edge === 'right' ? -1 : 0,
    mask.edge === 'bottom' ? -1 : 0,
    edge - transparent,
    1 / (toPixels(mask.opaque) - transparent),
  ]
}

/** Describes what to draw for a light group at one moment. */
const lightPicture = ({
  settings,
  placement,
  progress = 0,
  weights,
}: {
  settings: LightSettings
  placement: LightPlacement
  progress?: number
  weights: number[]
}): LightPicture => {
  const group = { x: 0, y: 0, ...placement.group }
  /** Converts a box to device pixels from the canvas's top left. */
  const toCanvas = ({ x, y, width, height }: LightArea): LightArea => ({
    x: x * devicePixelRatio - placement.left,
    y: y * devicePixelRatio - placement.top,
    width: width * devicePixelRatio,
    height: height * devicePixelRatio,
  })
  return {
    width: placement.width,
    height: placement.height,
    areas: (placement.boxes ?? [settings.area ? areaAt(settings.area, progress) : group]).map(toCanvas),
    mask: maskValues(settings, placement),
    pixelRatio: devicePixelRatio,
    settings,
    weights,
  }
}

export default lightPicture
