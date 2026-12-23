import _ from 'lodash'
import pluralize from 'pluralize'
import Command from '../@types/Command'
import { alertActionCreator as alert } from '../actions/alert'
import { archiveThoughtActionCreator as archiveThought } from '../actions/archiveThought'
import ArchiveIcon from '../components/icons/ArchiveIcon'
import { DELETE_VIBRATE_DURATION, HOME_PATH, Settings } from '../constants'
import deleteThoughtAlertText from '../selectors/deleteThoughtAlertText'
import findDescendant from '../selectors/findDescendant'
import getThoughtById from '../selectors/getThoughtById'
import getUserSetting from '../selectors/getUserSetting'
import hasMulticursor from '../selectors/hasMulticursor'
import resolveNotePath from '../selectors/resolveNotePath'
import simplifyPath from '../selectors/simplifyPath'
import subthoughtsAlertText from '../selectors/subthoughtsAlertText'
import haptics from '../util/haptics'
import head from '../util/head'
import isDocumentEditable from '../util/isDocumentEditable'
import isEM from '../util/isEM'
import isRoot from '../util/isRoot'
import readOnlyAlertText from '../util/readOnlyAlertText'

// eslint-disable-next-line jsdoc/require-jsdoc
const exec: Command['exec'] = (dispatch, getState) => {
  const state = getState()
  const { cursor, noteFocus } = state

  if (cursor) {
    if (isEM(cursor) || isRoot(cursor)) {
      dispatch(alert(`The "${isEM(cursor) ? 'em' : 'home'} context" cannot be archived.`))
      return false
    } else if (findDescendant(state, head(cursor), '=readonly')) {
      const cursorThought = getThoughtById(state, head(cursor))
      if (!cursorThought) return
      dispatch(alert(readOnlyAlertText([cursorThought.value], 'archived')))
      return false
    } else if (noteFocus) {
      const path = state.cursor || HOME_PATH
      // At a minimum, this resolves to a path when =note is present.
      // If =path is present, this resolves to a path with =note/=path structure.
      const targetPath = resolveNotePath(state, path)
      if (!targetPath) return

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
    onComplete(filteredCursors, dispatch, getState, statePrev) {
      const state = getState()
      const [readOnly, affected] = _.partition(
        filteredCursors,
        path => !!findDescendant(statePrev, head(path), '=readonly'),
      )
      // Archive permanently deletes a thought that is already archived, an empty thought, or a divider, so do not call the thoughts archived if none of them exist anymore.
      const isArchived = affected.some(path => getThoughtById(state, head(path)))

      const isEmptyThoughtDeleted =
        !isArchived &&
        affected.length === 1 &&
        getThoughtById(statePrev, head(simplifyPath(statePrev, affected[0])))?.value === ''

      // Keep the alert from exec when a single thought is selected, so that it is the same as without a selection. exec does not alert when it permanently deletes a thought that is not empty.
      if (filteredCursors.length === 1 && (readOnly.length === 1 || isArchived || isEmptyThoughtDeleted)) return

      const thoughts = pluralize('thought', affected.length, true)
      const subthoughts = subthoughtsAlertText(
        statePrev,
        affected.map(path => head(simplifyPath(statePrev, path))),
      )
      const affectedText =
        affected.length === 0
          ? null
          : affected.length === 1 && (isArchived || isEmptyThoughtDeleted)
            ? deleteThoughtAlertText(statePrev, affected[0], { archive: isArchived })
            : !isArchived
              ? `Deleted ${thoughts}${subthoughts}.`
              : `Archived ${thoughts}${subthoughts}${subthoughts ? '.' : ''}`

      // Only one alert is shown at a time, so combine what was archived with what could not be. Overrides the alerts from exec.
      if (readOnly.length === 0) {
        if (affectedText) dispatch(alert(affectedText))
      } else {
        const readOnlyText = readOnlyAlertText(
          readOnly.map(path => getThoughtById(statePrev, head(path))?.value ?? ''),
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
