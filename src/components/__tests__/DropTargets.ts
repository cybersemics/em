import { act } from 'react'
import DragThoughtZone from '../../@types/DragThoughtZone'
import SimplePath from '../../@types/SimplePath'
import { importTextActionCreator as importText } from '../../actions/importText'
import { longPressActionCreator as longPress } from '../../actions/longPress'
import { LongPressState } from '../../constants'
import testFlags from '../../e2e/testFlags'
import contextToPath from '../../selectors/contextToPath'
import store from '../../stores/app'
import createTestApp, { cleanupTestApp } from '../../test-helpers/createTestApp'
import dispatch from '../../test-helpers/dispatch'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'

beforeEach(createTestApp)
afterEach(() => {
  testFlags.simulateDrop = false
  return cleanupTestApp()
})

/** Returns the labels of the drop targets for dropping into a thought or at the end of a list, which simulateDrop shows as the value of the context the drop goes into. Drop targets on the thoughts themselves are left out. */
const childAndEndDropTargets = () =>
  [...document.querySelectorAll('[data-drop-over]:not([aria-label="child"])')].map(el => el.textContent).sort()

// Parity with main for the first #5491 PR. Remove when notes become draggable, droppable and selectable (#5491).
it('offers no drop into a note, or at the end of its =note, as on main where a note is not a thought', async () => {
  testFlags.simulateDrop = true
  await dispatch([
    importText({
      text: `
        - aaa
          - bbb
            - ccc
              - =note
                - ddd
        - xxx
      `,
    }),
    setCursor(['aaa', 'bbb']),
  ])
  const pathX = contextToPath(store.getState(), ['xxx']) as SimplePath
  await dispatch([
    longPress({
      value: LongPressState.DragInProgress,
      draggingThoughts: [pathX],
      sourceZone: DragThoughtZone.Thoughts,
    }),
  ])
  await act(vi.runOnlyPendingTimersAsync)

  // Into ccc, at the end of bbb and of aaa after the cliff below ccc and its note, and into xxx.
  expect(childAndEndDropTargets()).toEqual(['aaa', 'bbb', 'ccc', 'xxx'])
})
