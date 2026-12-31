import _ from 'lodash'
import Command from '../@types/Command'
import { alertActionCreator as alert } from '../actions/alert'
import { archiveThoughtActionCreator as archiveThought } from '../actions/archiveThought'
import { setCursorActionCreator as setCursor } from '../actions/setCursor'
import ArchiveIcon from '../components/icons/ArchiveIcon'
import { DELETE_VIBRATE_DURATION, Settings } from '../constants'
import archiveSelectionText from '../selectors/archiveSelectionText'
import deleteThoughtAlertText from '../selectors/deleteThoughtAlertText'
import findDescendant from '../selectors/findDescendant'
import getThoughtById from '../selectors/getThoughtById'
import getUserSetting from '../selectors/getUserSetting'
import hasMulticursor from '../selectors/hasMulticursor'
import noteOwner from '../selectors/noteOwner'
import orderForArchive from '../selectors/orderForArchive'
import resolveNoteKey from '../selectors/resolveNoteKey'
import resolveNotePath from '../selectors/resolveNotePath'
import simplifyPath from '../selectors/simplifyPath'
import thoughtToPath from '../selectors/thoughtToPath'
import willArchiveDelete from '../selectors/willArchiveDelete'
import haptics from '../util/haptics'
import head from '../util/head'
import headValue from '../util/headValue'
import isDocumentEditable from '../util/isDocumentEditable'
import isEM from '../util/isEM'
import isRoot from '../util/isRoot'
import readOnlyAlertText from '../util/readOnlyAlertText'

// eslint-disable-next-line jsdoc/require-jsdoc
const exec: Command['exec'] = (dispatch, getState) => {
  const state = getState()
  const { cursor } = state
  // With the caret in a note, the note is archived rather than the thought it belongs to.
  const owner = noteOwner(state, cursor)

  if (cursor) {
    if (isEM(cursor) || isRoot(cursor)) {
      dispatch(alert(`The "${isEM(cursor) ? 'em' : 'home'} context" cannot be archived.`))
      return false
    } else if (findDescendant(state, head(owner ?? cursor), '=readonly')) {
      const cursorThought = getThoughtById(state, head(owner ?? cursor))
      if (!cursorThought) return
      dispatch(alert(readOnlyAlertText([cursorThought.value], 'archived')))
      return false
    } else if (owner) {
      // At a minimum, this resolves to a path when =note is present.
      // If =path is present, this resolves to a path with =note/=path structure.
      const targetPath = resolveNotePath(state, owner)
      if (!targetPath) return

      // A note inherited from =children/=note is one =note shared by every child, which resolveNotePath gives under the
      // thought the caret is in. It is archived from where it is defined, in the =children's own archive, so that it
      // leaves every child that shows it, and the cursor returns to the thought, as it does when a literal note is
      // archived.
      const { noteId } = resolveNoteKey(state, head(owner))
      if (noteId && getThoughtById(state, noteId)?.parentId !== head(owner)) {
        dispatch([
          archiveThought({ path: thoughtToPath(state, noteId) }),
          setCursor({ path: owner, offset: headValue(state, owner)?.length ?? 0 }),
        ])
        return
      }

      dispatch(archiveThought({ path: targetPath }))
    } else {
      const value = getThoughtById(state, head(cursor))?.value
      if (value !== '') {
        haptics.vibrate(DELETE_VIBRATE_DURATION)
      }

      // archive the thought
      dispatch(archiveThought({ path: state.cursor ?? undefined }))

      // archiveThought permanently deletes an empty thought without alerting.
      // As in the delete command, only show the alert for an empty thought in training mode.
      const thought = getThoughtById(state, head(simplifyPath(state, cursor)))
      if (
        thought?.value === '' &&
        !getThoughtById(getState(), thought.id) &&
        !getUserSetting(state, Settings.experienceMode)
      ) {
        dispatch(alert(deleteThoughtAlertText(state, cursor)))
      }
    }
  }
}

const archiveCommand = {
  id: 'archive',
  label: 'Archive' as const,
  systemMenu: 'Edit',
  description: 'Move the thought to a hidden archive. It can be recovered or viewed by toggling hidden thoughts.',
  // Main gesture and alternate patterns to help with mis-swipes
  gesture: [
    'ldl',
    'ldlr',
    'lrdl',
    'lrdrl',
    'lrdldr',
    'lrdldlr',
    'ldrlru',
    'ldllru',
    'ldlru',
    'lrdru',
    'lrdlru',
    'lrdldru',
    'lrdldlru',
  ],
  multicursor: {
    preventSetCursor: true,
    clearMulticursor: true,
    order: (state, paths) => orderForArchive(state, paths, path => simplifyPath(state, path)),
    onComplete(filteredCursors, dispatch, _getState, initialState) {
      const [readOnly, affected] = _.partition(
        filteredCursors,
        path => !!findDescendant(initialState, head(path), '=readonly'),
      )
      const paths = affected.map(path => simplifyPath(initialState, path))
      // Keep the alert from exec unless it permanently deleted a non-empty thought without alerting.
      if (
        filteredCursors.length === 1 &&
        (readOnly.length ||
          !willArchiveDelete(initialState, paths[0]) ||
          getThoughtById(initialState, head(paths[0]))?.value === '')
      )
        return

      const { message: affectedText } = archiveSelectionText(initialState, paths)

      // Only one alert is shown at a time, so combine what was archived with what could not be. Overrides the alerts from exec.
      if (readOnly.length === 0) {
        if (affectedText) dispatch(alert(affectedText))
      } else {
        const readOnlyText = readOnlyAlertText(
          readOnly.map(path => getThoughtById(initialState, head(path))?.value ?? ''),
          'archived',
        )
        // The text ends in a period only when it counts deleted thoughts or subthoughts.
        dispatch(alert(affectedText ? `${affectedText.replace(/\.$/, '')}. ${readOnlyText}` : readOnlyText))
      }
    },
  },
  svg: ArchiveIcon,
  keyboard: { key: 'Backspace', shift: true, meta: true },
  canExecute: state => {
    return isDocumentEditable() && (!!state.cursor || hasMulticursor(state))
  },
  exec,
} satisfies Command

export default archiveCommand
