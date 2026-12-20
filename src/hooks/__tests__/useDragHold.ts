import { fireEvent, screen } from '@testing-library/react'
import { MotionGlobalConfig, processFrame, time } from 'motion/react'
import { act } from 'react'
import { importTextActionCreator as importText } from '../../actions/importText'
import { AlertText, TIMEOUT_LONG_PRESS_THOUGHT } from '../../constants'
import hasMulticursor from '../../selectors/hasMulticursor'
import store from '../../stores/app'
import createTestApp, { cleanupTestApp } from '../../test-helpers/createTestApp'
import dispatch from '../../test-helpers/dispatch'
import getBulletByContext from '../../test-helpers/queries/getBulletByContext'

/*
  On desktop a native context menu takes the mouseup that would end a press on a bullet, so before #6406 a press that
  opened one was never ended: the bullet stayed highlighted, and the caret was no longer placed on new thoughts. JSDOM
  runs as desktop. Ctrl+click on macOS is covered in useDragHold.mac.ts.
*/

beforeEach(async () => {
  // The alert unmounts once its fade-out has finished, and fake timers do not drive Motion's frameloop. Step its frames
  // on a timeline the test controls instead, so the fade can be run to its end.
  MotionGlobalConfig.useManualTiming = true
  await createTestApp()
})

afterEach(async () => {
  await cleanupTestApp()
  MotionGlobalConfig.useManualTiming = false
})

/** Runs the alert's fade to its end. The first frame starts the animation and the second finishes it. */
const finishFade = () =>
  act(async () => {
    processFrame(time.now() + 1000)
    processFrame(time.now() + 1000)
  })

it('a left click on a bullet that opens a context menu does not activate drag and drop', async () => {
  await dispatch(importText({ text: '- One' }))
  await act(vi.runOnlyPendingTimersAsync)
  const bullet = getBulletByContext(['One'])

  await act(async () => {
    fireEvent.mouseDown(bullet, { button: 0, ctrlKey: true })
    fireEvent.contextMenu(bullet, { button: 0, ctrlKey: true })
  })
  await act(() => vi.advanceTimersByTimeAsync(TIMEOUT_LONG_PRESS_THOUGHT + 100))

  expect(screen.queryByText(AlertText.DragAndDrop)).toBeNull()
})

it('a long press on a bullet ends without selecting the thought when a context menu opens', async () => {
  await dispatch(importText({ text: '- One' }))
  await act(vi.runOnlyPendingTimersAsync)
  const bullet = getBulletByContext(['One'])

  await act(async () => {
    fireEvent.mouseDown(bullet, { button: 0 })
  })
  await act(() => vi.advanceTimersByTimeAsync(TIMEOUT_LONG_PRESS_THOUGHT + 100))
  expect(screen.queryByText(AlertText.DragAndDrop)).not.toBeNull()

  await act(async () => {
    fireEvent.contextMenu(bullet, { button: 2 })
  })
  await act(vi.runAllTimersAsync)
  await finishFade()

  expect(screen.queryByText(AlertText.DragAndDrop)).toBeNull()
  expect(hasMulticursor(store.getState())).toBe(false)
})
