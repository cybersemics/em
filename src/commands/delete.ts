import _ from 'lodash'
import pluralize from 'pluralize'
import Command from '../@types/Command'
import { alertActionCreator as alert } from '../actions/alert'
import { deleteThoughtWithCursorActionCreator as deleteThoughtWithCursor } from '../actions/deleteThoughtWithCursor'
import { errorActionCreator as error } from '../actions/error'
import Icon from '../components/icons/DeleteIcon'
import { DELETE_VIBRATE_DURATION, Settings } from '../constants'
import deleteThoughtAlertText from '../selectors/deleteThoughtAlertText'
import findDescendant from '../selectors/findDescendant'
import { isVisible } from '../selectors/getChildren'
import getDescendantThoughtIds from '../selectors/getDescendantThoughtIds'
import getThoughtById from '../selectors/getThoughtById'
import getUserSetting from '../selectors/getUserSetting'
import hasMulticursor from '../selectors/hasMulticursor'
import simplifyPath from '../selectors/simplifyPath'
import ellipsize from '../util/ellipsize'
import haptics from '../util/haptics'
import head from '../util/head'
import isDocumentEditable from '../util/isDocumentEditable'
import isEM from '../util/isEM'
import isRoot from '../util/isRoot'

// eslint-disable-next-line jsdoc/require-jsdoc
const exec: Command['exec'] = (dispatch, getState, e, { type }) => {
  const state = getState()
  const { cursor } = state

  // NOOP but default browser behavior is still prevented
  // otherwise Chrome/Brave will open "Clear browsing data"
  if (!cursor) return

  const value = getThoughtById(state, head(simplifyPath(state, cursor)))?.value
  if (value === undefined) return

  if (isEM(cursor) || isRoot(cursor)) {
    dispatch(error({ value: `The "${isEM(cursor) ? 'em' : 'home'} context" cannot be deleted.` }))
  } else if (findDescendant(state, head(cursor), '=readonly')) {
    dispatch(error({ value: `"${ellipsize(value)}" is read-only and cannot be deleted.` }))
  } else {
    // only activate haptics on gesture, since mobile also executes the delete command when hitting backspace on the keyboard
    if (type === 'gesture' && value !== '') {
      haptics.vibrate(DELETE_VIBRATE_DURATION)
    }

    dispatch(deleteThoughtWithCursor())

    // Alert which thought was deleted.
    // Only show alert for empty thought in training mode.
    const experienceMode = getUserSetting(state, Settings.experienceMode)
    if (value || !experienceMode) {
      dispatch(alert(deleteThoughtAlertText(state, cursor)))
    }
  }
}

const deleteCommand = {
  id: 'delete',
  label: 'Delete' as const,
  systemMenu: 'Edit',
  description: 'Say goodbye to the current thought. Hit undo if you are not ready to part ways.',
  gesture: 'ldldl',
  multicursor: {
    preventSetCursor: true,
    reverse: true,
    clearMulticursor: true,
    onComplete(filteredCursors, dispatch, getState, statePrev) {
      const state = getState()
      // A thought that could not be deleted, such as a read-only thought, still exists.
      const deletedIds = filteredCursors
        .map(path => head(simplifyPath(statePrev, path)))
        .filter(id => !getThoughtById(state, id))

      // Keep the alert from exec when a single thought is deleted, so that it is the same as without a selection.
      if (deletedIds.length > 1) {
        // Count only the subthoughts that the user can see, as in deleteThoughtAlertText. A selected thought may be a subthought of another selected thought, so count each one once.
        const subthoughtIds = _.difference(
          _.uniq(
            deletedIds.flatMap(id =>
              getDescendantThoughtIds(statePrev, id, {
                filterFunction: child => statePrev.showHiddenThoughts || isVisible(statePrev, child),
              }),
            ),
          ),
          deletedIds,
        )
        const subthoughts = subthoughtIds.length ? ` and ${pluralize('subthought', subthoughtIds.length, true)}` : ''
        dispatch(alert(`Deleted ${pluralize('thought', deletedIds.length, true)}${subthoughts}.`))
      }
    },
  },
  keyboard: { key: 'Backspace', alt: true, shift: true, meta: true },
  canExecute: state => {
    return isDocumentEditable() && (!!state.cursor || hasMulticursor(state))
  },
  exec,
  svg: Icon,
} satisfies Command

export default deleteCommand
