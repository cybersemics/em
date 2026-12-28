import _ from 'lodash'
import pluralize from 'pluralize'
import State from '../@types/State'
import ThoughtId from '../@types/ThoughtId'
import { isVisible } from './getChildren'
import getDescendantThoughtIds from './getDescendantThoughtIds'
import getThoughtById from './getThoughtById'
import isPending from './isPending'

/** Generates the part of an alert that counts the subthoughts of the deleted or archived thoughts at all levels, e.g. ` and 3 subthoughts`. Omits the count if some of them are not loaded yet, e.g. ` and its subthoughts`. Returns an empty string if there are none. Must be called with the state from before the thoughts were deleted or archived. */
const subthoughtsAlertText = (state: State, ids: ThoughtId[]): string => {
  // The child of a note is its text rather than a subthought.
  const parentIds = ids.filter(id => getThoughtById(state, id)?.value !== '=note')
  const descendantIds = parentIds.flatMap(id =>
    getDescendantThoughtIds(state, id, {
      // Count only the subthoughts that the user can see.
      filterFunction: child => state.showHiddenThoughts || isVisible(state, child),
    }),
  )
  // A given thought may be a subthought of another given thought, so count each one once.
  const subthoughtIds = _.difference(_.uniq(descendantIds), ids)
  if (!subthoughtIds.length) return ''

  // A partially loaded branch cannot provide an exact count.
  return [...parentIds, ...subthoughtIds].some(id => isPending(state, getThoughtById(state, id)))
    ? ` and ${ids.length === 1 ? 'its' : 'their'} subthoughts`
    : ` and ${pluralize('subthought', subthoughtIds.length, true)}`
}

export default subthoughtsAlertText
