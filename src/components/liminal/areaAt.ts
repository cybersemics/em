import type { LightArea } from './LightSettings'

/** Returns the area that lights are measured from when a group is partway between its two states. */
const areaAt = (area: LightArea | [LightArea, LightArea], progress: number): LightArea => {
  if (!Array.isArray(area)) return area
  const [start, end] = area
  /** Moves one measurement from its start value towards its end value. */
  const between = (key: keyof LightArea) => start[key] + (end[key] - start[key]) * progress
  return { x: between('x'), y: between('y'), width: between('width'), height: between('height') }
}

export default areaAt
