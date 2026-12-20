import { useSelector } from 'react-redux'
import IconType from '../../@types/IconType'
import SortPicker from '../SortPicker'
import SortIcon from './Sort'

/** Sort Icon Component with popup Picker. */
const SortWithPicker = ({ size = 18, style, className }: IconType) => {
  const showSortPicker = useSelector(
    state => state.activeDropdown?.surface === 'toolbar' && state.activeDropdown.picker === 'sortPicker',
  )

  return (
    <div>
      <SortIcon size={size} style={style} className={className} animated={showSortPicker} />
      <SortPicker size={size} />
    </div>
  )
}

export default SortWithPicker
