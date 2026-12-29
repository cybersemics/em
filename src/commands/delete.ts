import _ from 'lodash'
import pluralize from 'pluralize'
import Command from '../@types/Command'
import { alertActionCreator as alert } from '../actions/alert'
import { deleteThoughtWithCursorActionCreator as deleteThoughtWithCursor } from '../actions/deleteThoughtWithCursor'
import Icon from '../components/icons/DeleteIcon'
import { DELETE_VIBRATE_DURATION, Settings } from '../constants'
import deleteThoughtAlertText from '../selectors/deleteThoughtAlertText'
import findDescendant from '../selectors/findDescendant'
import { isVisible } from '../selectors/getChildren'
import getDescendantThoughtIds from '../selectors/getDescendantThoughtIds'
import getThoughtById from '../selectors/getThoughtById'
import getUserSetting from '../selectors/getUserSetting'
import hasMulticursor from '../selectors/hasMulticursor'
import isPending from '../selectors/isPending'
import simplifyPath from '../selectors/simplifyPath'
import ellipsize from '../util/ellipsize'
import haptics from '../util/haptics'
import head from '../util/head'
import isDocumentEditable from '../util/isDocumentEditable'
import isEM from '../util/isEM'
import isRoot from '../util/isRoot'

/** Generates the alert text for read-only thoughts that cannot be deleted. Names a single thought and counts several. */
const readOnlyAlertText = (values: string[]) =>
  values.length === 1
    ? `"${ellipsize(values[0])}" is read-only and cannot be deleted.`
    : `${values.length} thoughts are read-only and cannot be deleted.`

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
    dispatch(alert(`The "${isEM(cursor) ? 'em' : 'home'} context" cannot be deleted.`))
    return false
  } else if (findDescendant(state, head(cursor), '=readonly')) {
    dispatch(alert(readOnlyAlertText([value])))
    return false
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
    onComplete(filteredCursors, dispatch, getState, initialState) {
      // Keep the alert from exec when a single thought is selected, so that it is the same as without a selection.
      if (filteredCursors.length === 1) return

      const state = getState()
      // A thought that could not be deleted still exists.
      const [remaining, deleted] = _.partition(
        filteredCursors,
        path => !!getThoughtById(state, head(simplifyPath(initialState, path))),
      )
      const readOnlyValues = remaining
        .filter(path => findDescendant(initialState, head(path), '=readonly'))
        .map(path => getThoughtById(initialState, head(simplifyPath(initialState, path)))?.value ?? '')

      const deletedIds = deleted.map(path => head(simplifyPath(initialState, path)))
      // Count only the subthoughts that the user can see, as in deleteThoughtAlertText. A selected thought may be a subthought of another selected thought, so count each one once.
      const subthoughtIds = _.difference(
        _.uniq(
          deletedIds.flatMap(id =>
            getDescendantThoughtIds(initialState, id, {
              filterFunction: child => initialState.showHiddenThoughts || isVisible(initialState, child),
            }),
          ),
        ),
        deletedIds,
      )
      const subthoughts = !subthoughtIds.length
        ? ''
        : [...deletedIds, ...subthoughtIds].some(id => isPending(initialState, getThoughtById(initialState, id)))
          ? ' and their subthoughts'
          : ` and ${pluralize('subthought', subthoughtIds.length, true)}`
      const deletedText =
        deleted.length === 1
          ? deleteThoughtAlertText(initialState, deleted[0])
          : deleted.length > 1
            ? `Deleted ${pluralize('thought', deleted.length, true)}${subthoughts}.`
            : null

      // Only one alert is shown at a time, so combine what was deleted with what could not be. Overrides the alerts from exec.
      if (readOnlyValues.length === 0) {
        if (deletedText) dispatch(alert(deletedText))
      } else {
        const readOnlyText = readOnlyAlertText(readOnlyValues)
        // deleteThoughtAlertText only ends in a period when it counts subthoughts.
        dispatch(alert(deletedText ? `${deletedText.replace(/\.$/, '')}. ${readOnlyText}` : readOnlyText))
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
