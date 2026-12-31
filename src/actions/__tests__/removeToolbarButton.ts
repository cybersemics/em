import Path from '../../@types/Path'
import { EM_TOKEN } from '../../constants'
import findDescendant from '../../selectors/findDescendant'
import { getChildrenRanked } from '../../selectors/getChildren'
import store from '../../stores/app'
import initStore from '../../test-helpers/initStore'
import { importTextActionCreator as importText } from '../importText'
import { initUserToolbarActionCreator as initUserToolbar } from '../initUserToolbar'
import { newThoughtActionCreator as newThought } from '../newThought'
import { redoActionCreator as redo } from '../redo'
import { removeToolbarButtonActionCreator as removeToolbarButton } from '../removeToolbarButton'
import { setCursorActionCreator as setCursor } from '../setCursor'
import { undoActionCreator as undo } from '../undo'

beforeEach(initStore)

/** Returns the command ids on the user toolbar, in rank order. */
const toolbarCommandIds = () => {
  const state = store.getState()
  return getChildrenRanked(state, findDescendant(state, EM_TOKEN, ['Settings', 'Toolbar'])).map(child => child.value)
}

it('remove a command from the middle of the user toolbar', () => {
  const settingsId = findDescendant(store.getState(), EM_TOKEN, ['Settings'])!
  store.dispatch(
    importText({
      path: [EM_TOKEN, settingsId] as Path,
      text: `
        - Toolbar
          - undo
          - redo
          - indent
      `,
      preventSetCursor: true,
    }),
  )
  expect(toolbarCommandIds()).toEqual(['undo', 'redo', 'indent'])

  store.dispatch(removeToolbarButton('redo'))

  expect(toolbarCommandIds()).toEqual(['undo', 'indent'])
})

it('remove the first command on the user toolbar', () => {
  const settingsId = findDescendant(store.getState(), EM_TOKEN, ['Settings'])!
  store.dispatch(
    importText({
      path: [EM_TOKEN, settingsId] as Path,
      text: `
        - Toolbar
          - undo
          - redo
          - indent
      `,
      preventSetCursor: true,
    }),
  )
  expect(toolbarCommandIds()).toEqual(['undo', 'redo', 'indent'])

  store.dispatch(removeToolbarButton('undo'))

  expect(toolbarCommandIds()).toEqual(['redo', 'indent'])
})

it('leave the user toolbar unchanged when the command is not on it', () => {
  const settingsId = findDescendant(store.getState(), EM_TOKEN, ['Settings'])!
  store.dispatch(
    importText({
      path: [EM_TOKEN, settingsId] as Path,
      text: `
        - Toolbar
          - undo
          - redo
          - indent
      `,
      preventSetCursor: true,
    }),
  )
  expect(toolbarCommandIds()).toEqual(['undo', 'redo', 'indent'])

  store.dispatch(removeToolbarButton('bold'))

  expect(toolbarCommandIds()).toEqual(['undo', 'redo', 'indent'])
})

// https://github.com/cybersemics/em/issues/4609
it('names removing a button in the undo and redo alerts', () => {
  store.dispatch(
    importText({
      path: [EM_TOKEN, findDescendant(store.getState(), EM_TOKEN, ['Settings'])!] as Path,
      text: `
        - Toolbar
          - undo
          - redo
          - indent
      `,
      preventSetCursor: true,
    }),
  )
  store.dispatch(removeToolbarButton('redo'))

  store.dispatch(undo())
  expect(store.getState().alert?.value).toBe('Undo: Customize Toolbar')

  store.dispatch(redo())
  expect(store.getState().alert?.value).toBe('Redo: Customize Toolbar')
})

// https://github.com/cybersemics/em/issues/4609
it('names creating and resetting the user toolbar in the undo alerts', () => {
  store.dispatch([
    newThought({ value: 'a' }),
    // Move the cursor, since a change that directly follows a new thought is undone together with it (#6648).
    setCursor({ path: null }),
    initUserToolbar(),
    initUserToolbar({ force: true }),
  ])

  store.dispatch(undo())
  expect(store.getState().alert?.value).toBe('Undo: Customize Toolbar')

  store.dispatch(undo())
  expect(store.getState().alert?.value).toBe('Undo: Customize Toolbar')
})
