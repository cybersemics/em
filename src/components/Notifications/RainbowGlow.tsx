import { css } from '../../../styled-system/css'
import viewportStore from '../../stores/viewportStore'
import LightGroup from '../liminal/LightGroup'
import RadialLight from '../liminal/RadialLight'

/** The lights of the rainbow glow, drawn in a 3034 x 1865 box. They reach neither the top nor the bottom of the box, so they are not cut off there. */
const rainbow = (
  <>
    <RadialLight x='151.76%' y='20.87%' rx='94.58%' ry='17.29%' rotate={0.3} color='rgb(13, 47, 243)' peak={0.8} />
    <RadialLight x='65.48%' y='29.41%' rx='32.05%' ry='19.53%' rotate={2.9} color='rgb(0, 158, 255)' peak={0.0883} />
    <RadialLight x='35.03%' y='51.33%' rx='36.69%' ry='42.22%' rotate={-9.2} color='rgb(255, 101, 230)' peak={0.1052} />
    <RadialLight x='88.92%' y='64.43%' rx='83.71%' ry='25.88%' rotate={6.6} color='rgb(21, 255, 255)' peak={0.0983} />
    <RadialLight x='99.77%' y='33.86%' rx='15.53%' ry='31.65%' rotate={-21.7} color='rgb(71, 211, 255)' peak={0.3152} />
    <RadialLight x='44.33%' y='74.63%' rx='30.51%' ry='22.42%' rotate={10.4} color='rgb(231, 41, 255)' peak={0.0593} />
    <RadialLight x='51.92%' y='56.96%' rx='33.97%' ry='29.8%' rotate={38} color='rgb(255, 181, 194)' peak={0.1112} />
    <RadialLight x='59.77%' y='73.88%' rx='18.33%' ry='17.44%' rotate={-38.2} color='rgb(138, 2, 0)' peak={0.0442} />
    <RadialLight x='74.96%' y='42.59%' rx='24.6%' ry='32.43%' rotate={-15.1} color='rgb(0, 255, 204)' peak={0.1708} />
    <RadialLight x='89.5%' y='31.51%' rx='19.02%' ry='25.34%' rotate={-1.5} color='rgb(255, 187, 255)' peak={0.1414} />
    <RadialLight x='100.4%' y='78.6%' rx='34.92%' ry='19.35%' rotate={-3.2} color='rgb(1, 14, 228)' peak={0.0964} />
    <RadialLight x='92.2%' y='50.11%' rx='28.49%' ry='30.83%' rotate={10.5} color='rgb(255, 254, 213)' peak={0.2236} />
    <RadialLight x='59.78%' y='44.85%' rx='26.19%' ry='25.92%' rotate={15.4} color='rgb(0, 189, 255)' peak={0.157} />
    <RadialLight x='64.96%' y='69.96%' rx='33%' ry='13.04%' rotate={-6.6} color='rgb(0, 32, 5)' peak={0.151} />
  </>
)

/** The rainbow glow in the top-left corner, over the toolbar, mirrored so that its blue end is in the corner. Its lights hang from above the screen, and it fades out downwards. */
const TopLeftGlow = ({ pulse }: { pulse?: boolean }) => {
  const width = viewportStore.useSelector(state => state.innerWidth) + 16
  const lightsWidth = width * 1.2
  const lightsHeight = (lightsWidth * 1865) / 3034
  return (
    <LightGroup
      mirrored
      strength={0.6}
      mask={{ edge: 'bottom', transparent: 0, opaque: '55%' }}
      area={{ x: 0, y: 230 - lightsHeight / 2, width: lightsWidth, height: lightsHeight }}
      className={css({
        top: '-200px',
        left: '-8px',
        width: 'calc(100vw + 16px)',
        height: '460px',
        mixBlendMode: 'screen',
        animation: pulse ? 'pulseLight 2s ease-in-out infinite alternate' : undefined,
      })}
    >
      {rainbow}
    </LightGroup>
  )
}

/** The colorful glow behind a notification, placed for where the notification is anchored. */
const RainbowGlow = ({
  anchor,
  pulse,
}: {
  anchor: 'top' | 'top-left' | 'bottom-full' | 'bottom-right'
  /** Pulses the glow gently, while something is loading. */
  pulse?: boolean
}) =>
  anchor === 'top-left' ? (
    <TopLeftGlow pulse={pulse} />
  ) : anchor === 'top' ? (
    <LightGroup
      // Twice as wide as the screen, and hung from above it, so that only the lower right of the lights shows.
      className={css({
        top: 'calc(148px + max({spacing.safeAreaTop}, 32px) - 112.7vw)',
        left: 'calc(-80vw - 20.8px)',
        width: 'calc(200vw + 32px)',
        aspectRatio: '3034 / 1865',
        mixBlendMode: 'screen',
        animation: pulse ? 'pulseLight 2s ease-in-out infinite alternate' : undefined,
      })}
    >
      {rainbow}
    </LightGroup>
  ) : anchor === 'bottom-full' ? (
    <LightGroup
      mirrored
      className={css({ top: 'calc(8px - 8.96vw)', left: '-16px', width: '175vw', aspectRatio: '3034 / 1865' })}
    >
      {rainbow}
    </LightGroup>
  ) : (
    <LightGroup
      className={css({
        top: 'clamp(-76.8px, calc(-5.12vw - 1.6px), -51.2px)',
        right: '-16px',
        width: 'clamp(1000px, calc(100vw + 32px), 1500px)',
        aspectRatio: '3034 / 1865',
      })}
    >
      {rainbow}
    </LightGroup>
  )

export default RainbowGlow
