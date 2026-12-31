import { css } from '../../../styled-system/css'
import LightGroup from '../liminal/LightGroup'
import LightLayer from '../liminal/LightLayer'
import RadialLight from '../liminal/RadialLight'
import dialogSharedLights from './dialogSharedLights'

const { highlight, rainbow, rainbowClass } = dialogSharedLights

/** The light behind the mobile dialog's glass, which spills over the rest of the screen. The group is the size of the glass. */
const DialogBackLights = () => (
  <LightGroup className={css({ inset: 0, lg: { display: 'none' } })}>
    {/* The soft light over the whole screen. */}
    <LightLayer
      strength={0.3}
      aspectRatio={2000 / 2531}
      className={css({ left: 'calc(50% - 125vw)', bottom: 'calc(50% - 50dvh)', width: '250vw', height: '200vh' })}
    >
      <RadialLight x='33.71%' y='51.35%' rx='35.65%' ry='40.17%' rotate={1} color='rgb(240, 255, 255)' peak={0.316} />
      <RadialLight
        x='54.15%'
        y='47.58%'
        rx='62.07%'
        ry='77.99%'
        rotate={-18.8}
        color='rgb(255, 141, 190)'
        peak={0.067}
      />
      <RadialLight x='47.33%' y='51.25%' rx='32.53%' ry='30.71%' rotate={3.4} color='rgb(255, 216, 255)' peak={0.635} />
      <RadialLight x='35.93%' y='39.69%' rx='45.1%' ry='27.16%' rotate={-35.8} color='rgb(22, 0, 255)' peak={0.19} />
      <RadialLight x='57.02%' y='63.33%' rx='30.7%' ry='38.01%' rotate={40.9} color='rgb(255, 214, 87)' peak={0.13} />
      <RadialLight x='39.88%' y='49.12%' rx='16.5%' ry='17.22%' rotate={12.5} color='rgb(171, 170, 255)' peak={0.219} />
    </LightLayer>
    <LightLayer strength={0.05} aspectRatio={1950 / 1386} className={rainbowClass}>
      {rainbow}
    </LightLayer>
    <LightLayer
      strength={0.1}
      aspectRatio={1460 / 790}
      className={css({ top: '-72px', left: 0, width: '100vw', height: '40vh' })}
    >
      {highlight}
    </LightLayer>
  </LightGroup>
)

export default DialogBackLights
