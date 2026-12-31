import { MotionValue } from 'motion/react'
import type LightSettings from './LightSettings'
import MovingLights from './MovingLights'
import StillLights from './StillLights'

/** Draws lights with WebGL. A group with progress can change on every frame, and any other is drawn once. */
const WebGLLiminalRenderer = ({
  settings,
  progress,
  activeIndex,
}: {
  settings: LightSettings
  progress?: MotionValue<number>
  activeIndex: number
}) =>
  progress ? (
    <MovingLights settings={settings} progress={progress} activeIndex={activeIndex} />
  ) : (
    <StillLights settings={settings} activeIndex={activeIndex} />
  )

export default WebGLLiminalRenderer
