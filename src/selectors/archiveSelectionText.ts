import pluralize from 'pluralize'
import SimplePath from '../@types/SimplePath'
import State from '../@types/State'
import willArchiveDelete from './willArchiveDelete'

/** Describe the selection before Archive runs. Merging into an existing archive entry can remove the source id. */
const archiveSelectionText = (state: State, paths: SimplePath[]) => {
  const deleted = paths.filter(path => willArchiveDelete(state, path)).length
  const archived = paths.length - deleted
  const archives = pluralize('thought', archived, true)
  const deletions = pluralize('thought', deleted, true)
  if (!deleted) {
    // Keep the named alert for a single archived thought.
    const label = `Archived ${archives}`
    return { label, hint: `archive ${archives}`, message: archived > 1 ? label : null }
  }

  const label = archived ? `Archived ${archives} and deleted ${deletions}` : `Deleted ${deletions}`
  const hint = archived ? `archive ${archives} and delete ${deletions}` : `delete ${deletions}`
  return { label, hint, message: `${label}.` }
}

export default archiveSelectionText
