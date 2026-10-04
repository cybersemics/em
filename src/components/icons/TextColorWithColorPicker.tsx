import { useSelector } from 'react-redux'
import { token } from '../../../styled-system/tokens'
import IconType from '../../@types/IconType'
import ColorPicker from '../ColorPicker'
import TextColorIcon from './TextColor'

/** Text Color Icon with popup Picker. */
const TextColorWithColorPicker = ({ size = 18, style, fill, className }: IconType) => {
  const showColorPicker = useSelector(
    state => state.activeDropdown?.surface === 'toolbar' && state.activeDropdown.picker === 'colorPicker',
  )

  return (
    <div>
      <TextColorIcon
        size={size}
        style={style}
        className={className}
        animated={showColorPicker}
        fill={style?.fill || fill || token('colors.fg')}
      />
      <ColorPicker size={size} />
    </div>
  )
}

export default TextColorWithColorPicker
