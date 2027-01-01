import State from '../@types/State'
import { MAX_DISTANCE_FROM_CURSOR } from '../constants'
import { hasChildren } from '../selectors/getChildren'
import getRootPath from '../selectors/getRootPath'
import head from '../util/head'
import thoughtCursor from './thoughtCursor'

/**
 * Distance between the first visible thought nearest to the root and the cursor.
 */
const visibleDistanceAboveCursor = (state: State) => {
  const cursor = thoughtCursor(state)
  return MAX_DISTANCE_FROM_CURSOR - (hasChildren(state, cursor ? head(cursor) : head(getRootPath(state))) ? 2 : 1)
}

export default visibleDistanceAboveCursor
