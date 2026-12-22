import { importTextActionCreator as importText } from '../../actions/importText'
import { redoActionCreator as redo } from '../../actions/redo'
import { undoActionCreator as undo } from '../../actions/undo'
import { HOME_TOKEN } from '../../constants'
import exportContext from '../../selectors/exportContext'
import isRedoEnabled from '../../selectors/isRedoEnabled'
import store from '../../stores/app'
import { addMulticursorAtFirstMatchActionCreator as addMulticursor } from '../../test-helpers/addMulticursorAtFirstMatch'
import { editThoughtByContextActionCreator as editThought } from '../../test-helpers/editThoughtByContext'
import initStore from '../../test-helpers/initStore'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'

beforeEach(initStore)

it('redo is disabled after redoing an undo whose patch reverted nothing', () => {
  store.dispatch([
    importText({
      text: `
        - a
        - b`,
    }),
    setCursor(['a']),
    editThought(['a'], 'aa'),
    // Selecting a thought is not undoable, so it records no patch.
    addMulticursor(['b']),
    // Setting the cursor is undoable and clears the selection, so it records a patch, and the selection of b is the only
    // thing it restores.
    setCursor(['aa']),
    // Selecting b again sets the selection back to exactly what that patch restores, leaving it with nothing left to
    // revert.
    addMulticursor(['b']),
  ])

  // Undoing the patch that reverts nothing recomputes a patch with no operations. It reverses nothing, so it must not be
  // recorded as a redo step.
  store.dispatch(undo())
  store.dispatch(redo())

  // Everything that was undone has been redone.
  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toEqual(`- ${HOME_TOKEN}
  - aa
  - b`)

  // Redo must no longer be offered. A retained empty patch keeps Redo enabled forever, and pressing it changes nothing.
  expect(isRedoEnabled(store.getState())).toBe(false)
})
