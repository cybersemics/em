import Path from '../@types/Path'
import State from '../@types/State'
import head from '../util/head'
import headValue from '../util/headValue'
import isDivider from '../util/isDivider'
import isThoughtArchived from '../util/isThoughtArchived'
import { getAllChildren } from './getChildren'

/** Whether Archive will permanently delete this thought. */
const willArchiveDelete = (state: State, path: Path, value = headValue(state, path)) =>
  value === '=archive' ||
  isThoughtArchived(state, path) ||
  isDivider(value) ||
  (value === '' && getAllChildren(state, head(path)).length === 0)

export default willArchiveDelete
