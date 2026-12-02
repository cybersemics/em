import { cleanup, render, screen } from '@testing-library/react'
import { MotionGlobalConfig, processFrame, time } from 'motion/react'
import { act, createElement } from 'react'
import { Provider } from 'react-redux'
import TipId from '../../@types/TipId'
import { dismissTipActionCreator as dismissTip } from '../../actions/dismissTip'
import { showTipActionCreator as showTip } from '../../actions/showTip'
import store from '../../stores/app'
import dispatch from '../../test-helpers/dispatch'
import initStore from '../../test-helpers/initStore'
import Tip from '../Notifications/Tip'

beforeEach(initStore)
beforeEach(() => {
  // Motion's frameloop runs on the requestAnimationFrame it captured at import, which fake timers do not drive. Step
  // its frames on a timeline the test controls instead, so the tip's fade can be run to its end.
  MotionGlobalConfig.useManualTiming = true
})
afterEach(() => {
  cleanup()
  MotionGlobalConfig.useManualTiming = false
})

/** Runs the tip's fade to its end. The first frame starts the animation and the second finishes it. */
const finishFade = () =>
  act(async () => {
    processFrame(time.now() + 1000)
    processFrame(time.now() + 1000)
  })

it('fades out rather than vanishing when it is dismissed from elsewhere', async () => {
  render(createElement(Provider, { store, children: createElement(Tip, { tipId: TipId.NewThought }, 'Tip text') }))
  await dispatch(showTip({ tip: TipId.NewThought }))
  await finishFade()
  expect(screen.queryByText('Tip text')).not.toBeNull()

  // A popup dismisses the tip as it opens, without going through the tip's own Clear or swipe.
  await dispatch(dismissTip())
  expect(screen.queryByText('Tip text')).not.toBeNull()

  await finishFade()
  expect(screen.queryByText('Tip text')).toBeNull()
})
