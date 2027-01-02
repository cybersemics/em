import _ from 'lodash'
import pluralize from 'pluralize'
import SimplePath from '../@types/SimplePath'
import State from '../@types/State'
import head from '../util/head'
import headValue from '../util/headValue'
import deleteThoughtAlertText from './deleteThoughtAlertText'
import subthoughtsAlertText from './subthoughtsAlertText'
import willArchiveDelete from './willArchiveDelete'

/** Describe the selection before Archive runs. Merging into an existing archive entry can remove the source id. */
const archiveSelectionText = (state: State, paths: SimplePath[]) => {
  const [deleted, archived] = _.partition(paths, path => willArchiveDelete(state, path))
  const archives = pluralize('thought', archived.length, true)
  const deletions = pluralize('thought', deleted.length, true)
  const label = !deleted.length
    ? `Archived ${archives}`
    : archived.length
      ? `Archived ${archives} and deleted ${deletions}`
      : `Deleted ${deletions}`
  const hint = !deleted.length
    ? `archive ${archives}`
    : archived.length
      ? `archive ${archives} and delete ${deletions}`
      : `delete ${deletions}`
  return {
    label,
    hint,
    /** Count subthoughts only for the confirmation, not the hover hint or undo label. */
    get message() {
      if (!paths.length) return null
      if (paths.length === 1 && (archived.length || headValue(state, paths[0]) === '')) {
        return deleteThoughtAlertText(state, paths[0], { archive: !!archived.length })
      }

      const archivedSubthoughts = subthoughtsAlertText(
        state,
        archived.map(path => head(path)),
      )
      const deletedSubthoughts = subthoughtsAlertText(
        state,
        deleted.map(path => head(path)),
      )
      if (!deleted.length) return archivedSubthoughts ? `${label}${archivedSubthoughts}.` : label
      if (!archived.length) return `${label}${deletedSubthoughts}.`
      return `Archived ${archives}${archivedSubthoughts} and deleted ${deletions}${deletedSubthoughts}.`
    },
  }
}

export default archiveSelectionText
