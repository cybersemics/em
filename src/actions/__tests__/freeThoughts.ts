import freeThoughtsThresholdStore from '../../stores/freeThoughtsThresholdStore'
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
