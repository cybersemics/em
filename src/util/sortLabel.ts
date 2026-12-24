import SortPreference from '../@types/SortPreference'
import { SORT_DIRECTION_ARROWS } from '../constants'

/** Returns the label of an undo step that sorts a context, e.g. "Sort by Alphabetical ↓". */
const sortLabel = ({ type, direction }: SortPreference): string =>
  direction ? `Sort by ${type} ${SORT_DIRECTION_ARROWS[direction]}` : 'Sort Manually'

export default sortLabel
