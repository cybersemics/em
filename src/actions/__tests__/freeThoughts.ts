import freeThoughtsThresholdStore from '../../stores/freeThoughtsThresholdStore'
import addMulticursor from '../../test-helpers/addMulticursorAtFirstMatch'
import contextToThought from '../../test-helpers/contextToThought'
import expectPathToEqual from '../../test-helpers/expectPathToEqual'
import setCursor from '../../test-helpers/setCursorFirstMatch'
import initialState from '../../util/initialState'
import reducerFlow from '../../util/reducerFlow'
import freeThoughts from '../freeThoughts'
import importText from '../importText'
import toggleAbsoluteContext from '../toggleAbsoluteContext'

afterEach(freeThoughtsThresholdStore.reset)

// https://github.com/cybersemics/em/issues/5193
it('preserve the cursor that leaving the absolute context restores', () => {
  const text = `
    - a
      - b
    - c
      - d`

  // Lower the threshold so that freeThoughts deallocates every thought that is not preserved.
  freeThoughtsThresholdStore.update(0)

  const stateNew = reducerFlow([
    importText({ text }),
    setCursor(['a', 'b']),
    toggleAbsoluteContext,
    freeThoughts,
    toggleAbsoluteContext,
  ])(initialState())

  expectPathToEqual(stateNew, stateNew.cursor, ['a', 'b'])
})

// https://github.com/cybersemics/em/issues/6650
it('do not expand or collapse any thought', () => {
  const text = `
    - a
      - b
      - c
    - d
      - e
        - f`

  // Lower the threshold so that freeThoughts deallocates every thought that is not preserved.
  freeThoughtsThresholdStore.update(0)

  // Selecting a thought does not recalculate expansion, so a is still expanded when freeThoughts runs.
  const state = reducerFlow([importText({ text }), setCursor(['a']), addMulticursor(['a']), addMulticursor(['d'])])(
    initialState(),
  )
  const stateNew = freeThoughts(state)

  // f is neither visible nor the child of a visible thought, so it is freed
  expect(contextToThought(state, ['d', 'e', 'f'])).toBeDefined()
  expect(contextToThought(stateNew, ['d', 'e', 'f'])).toBeUndefined()

  expect(stateNew.expanded).toEqual(state.expanded)
})
