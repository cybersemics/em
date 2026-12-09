/* eslint-disable import/prefer-default-export */
import Path from '../@types/Path'
import Thunk from '../@types/Thunk'
import { deleteThoughtActionCreator as deleteThought } from '../actions/deleteThought'
import { importTextActionCreator as importText } from '../actions/importText'
import { EM_TOKEN, TOOLBAR_DEFAULT_COMMANDS } from '../constants'
import findDescendant from '../selectors/findDescendant'
import textToBlocks from '../util/textToBlocks'

/** The default toolbar, as an outline imported into the em context. */
const toolbarText = `
          - Settings
            - Toolbar
${TOOLBAR_DEFAULT_COMMANDS.map(commandId => '              - ' + commandId).join('\n')}
        `

/** Action-creator to initialize the user toolbar at /EM/Settings/Toolbar on demand. Does nothing if user toolbar has already been created. */
export const initUserToolbarActionCreator =
  ({
    force,
  }: {
    // resets the toolbar to the default commands
    force?: boolean
  } = {}): Thunk =>
  (dispatch, getState) => {
    const state = getState()
    const settingsId = findDescendant(state, EM_TOKEN, ['Settings'])
    const userToolbarThoughtId = findDescendant(state, settingsId, 'Toolbar')
    dispatch([
      force && userToolbarThoughtId
        ? deleteThought({ thoughtId: userToolbarThoughtId, pathParent: [EM_TOKEN, settingsId] as Path })
        : null,
      force || !userToolbarThoughtId
        ? importText({
            path: [EM_TOKEN],
            text: toolbarText,
            blocks: textToBlocks(toolbarText),
            preventSetCursor: true,
          })
        : null,
    ])
  }
