import { css } from '../../../styled-system/css'
import RadialLight from '../liminal/RadialLight'

/** The pale light at the top of the screen. Drawn once behind the glass, and again inside it to suggest light trapped in the glass. */
const highlight = (
  <>
    <RadialLight x='70.95%' y='49.76%' rx='29.08%' ry='43.9%' rotate={-28.1} color='rgb(192, 151, 170)' peak={0.787} />
    <RadialLight x='28.9%' y='50.62%' rx='28.39%' ry='46.61%' rotate={-24.1} color='rgb(173, 140, 190)' peak={0.857} />
    <RadialLight x='59.65%' y='53.53%' rx='39.83%' ry='48.62%' rotate={14.1} color='rgb(109, 115, 242)' peak={0.632} />
    <RadialLight x='48.85%' y='47.07%' rx='49.09%' ry='48.62%' rotate={-2} color='rgb(176, 137, 97)' peak={0.835} />
    <RadialLight x='43.9%' y='51.8%' rx='44.86%' ry='46.45%' rotate={-13.2} color='rgb(227, 165, 255)' peak={0.513} />
    <RadialLight x='62.01%' y='50.26%' rx='18.41%' ry='21.5%' rotate={-4.9} color='rgb(199, 151, 190)' peak={0.619} />
  </>
)

/** The rainbow refraction at the top of the screen. Drawn behind the glass and inside it, like the highlight. The lights only match the original design in the lower half of the box and near its center. */
const rainbow = (
  <>
    <RadialLight x='54.91%' y='52.42%' rx='200%' ry='48.47%' rotate={7.6} color='rgb(47, 76, 165)' peak={1} />
    <RadialLight x='43.45%' y='52.89%' rx='28.12%' ry='51.77%' rotate={57.8} color='rgb(255, 167, 255)' peak={1} />
    <RadialLight x='47.31%' y='79.25%' rx='200%' ry='26.9%' rotate={-0.7} color='rgb(17, 0, 36)' peak={1} />
    <RadialLight x='26.28%' y='55.49%' rx='31.75%' ry='22.05%' rotate={55.5} color='rgb(0, 243, 29)' peak={0.912} />
    <RadialLight x='51.51%' y='62.3%' rx='20.9%' ry='38.57%' rotate={31.4} color='rgb(198, 252, 0)' peak={0.576} />
    <RadialLight x='65.62%' y='53.75%' rx='12.79%' ry='46.18%' rotate={-13.3} color='rgb(0, 61, 197)' peak={0.993} />
    <RadialLight x='22.67%' y='63.75%' rx='23.96%' ry='20.72%' rotate={64} color='rgb(175, 114, 0)' peak={1} />
    <RadialLight x='60.63%' y='58.5%' rx='17.71%' ry='46.39%' rotate={-3.5} color='rgb(0, 255, 139)' peak={0.567} />
  </>
)

/** Ends 40% of the dialog's height below the top of the screen, however tall the rainbow is. The part above the screen is out of sight, and is not drawn. */
const rainbowClass = css({
  top: 'calc(90% - 50vh - 142.15vw)',
  left: 'calc(50% - 100vw)',
  width: '200vw',
  height: '142.15vw',
})

/** The lights that DialogBackLights and DialogInnerLights both draw. */
const dialogSharedLights = { highlight, rainbow, rainbowClass }

export default dialogSharedLights
