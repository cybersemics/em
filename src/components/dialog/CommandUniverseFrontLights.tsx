import { MotionValue } from 'motion/react'
import { css } from '../../../styled-system/css'
import LightGroup from '../liminal/LightGroup'
import RadialLight from '../liminal/RadialLight'

/** The light in front of the desktop Command Universe's glass and its contents. The large lights are sized in cqw from the panel's width, so they scale with it. */
const CommandUniverseFrontLights = ({ opacity }: { opacity: MotionValue<number> }) => (
  <>
    {/* The wash of light over the panel. */}
    <LightGroup
      opacity={opacity}
      className={css({
        display: 'none',
        lg: { display: 'block' },
        left: 'calc(50% - 94.99cqw)',
        top: '-74.93cqw',
        width: '199.41cqw',
        height: '145.13cqw',
      })}
    >
      <RadialLight x='37.07%' y='40.94%' rx='47.39%' ry='55.25%' color='rgb(131, 118, 248)' peak={0.089} />
      <RadialLight x='53.61%' y='56.05%' rx='59.61%' ry='52.6%' color='rgb(122, 127, 119)' peak={0.205} />
      <RadialLight x='49.78%' y='44.73%' rx='19.82%' ry='20.37%' color='rgb(106, 112, 110)' peak={0.179} />
      <RadialLight x='53.91%' y='34.81%' rx='49.9%' ry='46.74%' color='rgb(129, 119, 234)' peak={0.206} />
    </LightGroup>
    {/* A faint white streak just inside the glass's top edge, above the contents. */}
    <LightGroup
      opacity={opacity}
      strength={0.085}
      className={css({
        display: 'none',
        lg: { display: 'block' },
        left: 'calc(50% - 24.6875rem)',
        top: '-4.125rem',
        width: '60.375rem',
        height: '11.875rem',
      })}
    >
      <RadialLight x='54.98%' y='49.99%' rx='52.61%' ry='47.35%' color='rgb(255, 255, 255)' peak={0.3123} />
      <RadialLight
        x='11.45%'
        y='50.01%'
        rx='10.52%'
        ry='44.53%'
        rotate={-0.2}
        color='rgb(255, 255, 255)'
        peak={0.5501}
      />
      <RadialLight x='18.92%' y='50.03%' rx='19.05%' ry='44.21%' color='rgb(255, 255, 255)' peak={0.5251} />
      <RadialLight x='31.88%' y='50%' rx='33.44%' ry='45.1%' color='rgb(255, 255, 255)' peak={0.4469} />
    </LightGroup>
  </>
)

export default CommandUniverseFrontLights
