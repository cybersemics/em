import _ from 'lodash'
import pluralize from 'pluralize'
import State from '../@types/State'
import ThoughtId from '../@types/ThoughtId'
import { isVisible } from './getChildren'
import getDescendantThoughtIds from './getDescendantThoughtIds'
import getThoughtById from './getThoughtById'

/** Generates the part of an alert that counts the subthoughts of the deleted or archived thoughts at all levels, e.g. ` and 3 subthoughts`. Returns an empty string if there are none. Must be called with the state from before the thoughts were deleted or archived. */
const subthoughtsAlertText = (state: State, ids: ThoughtId[]): string => {
  const subthoughtIds = ids
    // The child of a note is its text rather than a subthought.
    .filter(id => getThoughtById(state, id)?.value !== '=note')
    .flatMap(id =>
      getDescendantThoughtIds(state, id, {
        // Count only the subthoughts that the user can see.
        filterFunction: child => state.showHiddenThoughts || isVisible(state, child),
      }),
    )
  // A given thought may be a subthought of another given thought, so count each one once.
  const count = _.difference(_.uniq(subthoughtIds), ids).length
  return count > 0 ? ` and ${pluralize('subthought', count, true)}` : ''
}

export default subthoughtsAlertText
