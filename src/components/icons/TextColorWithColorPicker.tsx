import { useSelector } from 'react-redux'
import { css, cx } from '../../../styled-system/css'
import { token } from '../../../styled-system/tokens'
import IconType from '../../@types/IconType'
import ColorPicker from '../ColorPicker'
import TextColorIcon from './TextColor'

/** Text Color Icon with popup Picker. */
const TextColorWithColorPicker = ({ size = 18, style, fill, className }: IconType) => {
  const showColorPicker = useSelector(
    state => state.activeDropdown?.surface === 'toolbar' && state.activeDropdown.picker === 'colorPicker',
  )

  // A flex column rather than a block, so the icon is not set on a line of text, whose room for descenders would make
  // the wrapper taller than the icon and lift the icon off centre in the Formatting Bar. The picker still opens below.
  return (
    <div className={css({ display: 'flex', flexDirection: 'column' })}>
      <TextColorIcon
        size={size}
        style={style}
        // `flex: none` cancels iconRecipe's `flex: 1`. In this flex column that would size the icon from its content,
        // which is empty for a moment when the picker opens, so the icon would collapse to 0px and the picker would be
        // measured too high.
        className={cx(className, css({ flex: 'none' }))}
        animated={showColorPicker}
        fill={style?.fill || fill || token('colors.fg')}
      />
      <ColorPicker size={size} />
    </div>
  )
}

export default TextColorWithColorPicker
