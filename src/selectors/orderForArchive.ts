import _ from 'lodash'
import Path from '../@types/Path'
import State from '../@types/State'
import headValue from '../util/headValue'

/** Delete selected archives before moving their siblings into them. Preserve the order within each group. */
const orderForArchive = <T>(state: State, items: T[], getPath: (item: T) => Path): T[] => {
  const [archives, others] = _.partition(items, item => headValue(state, getPath(item)) === '=archive')
  return [...archives, ...others]
}

export default orderForArchive
