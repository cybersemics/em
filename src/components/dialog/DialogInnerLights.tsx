import { css } from '../../../styled-system/css'
import LightGroup from '../liminal/LightGroup'
import LightLayer from '../liminal/LightLayer'
import dialogSharedLights from './dialogSharedLights'

const { highlight, rainbow, rainbowClass } = dialogSharedLights

/** The light trapped inside the mobile dialog's glass, in front of the glass's fill. The glass cuts it off at its rounded edge. */
const DialogInnerLights = () => (
  <LightGroup className={css({ inset: 0, lg: { display: 'none' } })}>
    <LightLayer strength={0.08} aspectRatio={1950 / 1386} className={rainbowClass}>
      {rainbow}
    </LightLayer>
    <LightLayer
      strength={0.2}
      aspectRatio={1460 / 790}
      className={css({
        // The top of the screen, which the dialog is centered on.
        top: 'calc(50% - 50vh)',
        left: 'calc(50% - 50vw)',
        width: '100vw',
        height: '40%',
      })}
    >
      {highlight}
    </LightLayer>
  </LightGroup>
)

export default DialogInnerLights
