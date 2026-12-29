import { MotionValue } from 'motion/react'
import { css } from '../../../styled-system/css'
import LightGroup from '../liminal/LightGroup'
import RadialLight from '../liminal/RadialLight'

/** The light behind the desktop Command Universe's glass. The large lights are sized in cqw from the panel's width, so they scale with it. */
const CommandUniverseBackLights = ({ opacity }: { opacity: MotionValue<number> }) => (
  <>
    {/* The room light: a soft violet-to-peach light from the top of the screen, behind the panel. */}
    <LightGroup
      opacity={opacity}
      className={css({
        display: 'none',
        lg: { display: 'block' },
        left: 'calc(50% - 107.52cqw)',
        top: '-149.71cqw',
        width: '218.58cqw',
        height: '316.22cqw',
      })}
    >
      <RadialLight x='40.5%' y='67.11%' rx='56.44%' ry='37.35%' color='rgb(255, 255, 120)' peak={0.0171} />
      <RadialLight x='46.69%' y='51.07%' rx='54.87%' ry='39.11%' color='rgb(255, 211, 255)' peak={0.1155} />
      <RadialLight x='52.5%' y='50.77%' rx='30.93%' ry='24.29%' color='rgb(186, 198, 255)' peak={0.0893} />
      <RadialLight x='53.21%' y='40.43%' rx='47.32%' ry='32.33%' color='rgb(28, 0, 255)' peak={0.0564} />
      <RadialLight x='62.27%' y='48.5%' rx='60.64%' ry='73.03%' color='rgb(222, 244, 255)' peak={0.0158} />
    </LightGroup>
    {/* A pink streak along the glass's top edge, behind the glass, which tints it. */}
    <LightGroup
      opacity={opacity}
      strength={0.177}
      className={css({
        display: 'none',
        lg: { display: 'block' },
        // In rem, so the streak keeps its place on the glass's top edge as the glass grows with the font size.
        left: 'calc(50% - 23.75rem)',
        top: '-3.1875rem',
        width: '60.375rem',
        height: '11.875rem',
      })}
    >
      <RadialLight
        x='33.69%'
        y='48.47%'
        rx='34.13%'
        ry='46.67%'
        rotate={-0.8}
        color='rgb(255, 177, 177)'
        peak={0.3421}
      />
      <RadialLight
        x='11.28%'
        y='49.91%'
        rx='10.35%'
        ry='48.65%'
        rotate={2.3}
        color='rgb(255, 185, 185)'
        peak={0.1539}
      />
      <RadialLight
        x='50.16%'
        y='50.35%'
        rx='48.09%'
        ry='49.13%'
        rotate={-0.5}
        color='rgb(255, 177, 177)'
        peak={0.1771}
      />
      <RadialLight
        x='18.88%'
        y='49.32%'
        rx='18.68%'
        ry='48.36%'
        rotate={0.9}
        color='rgb(255, 174, 174)'
        peak={0.2073}
      />
    </LightGroup>
  </>
)

export default CommandUniverseBackLights
