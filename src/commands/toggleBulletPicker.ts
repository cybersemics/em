import Command from '../@types/Command'
import { toggleDropdownActionCreator as toggleDropdown } from '../actions/toggleDropdown'
import BulletStyleWithPicker from '../components/icons/BulletStyleWithPicker'
import getBulletStyle from '../selectors/getBulletStyle'
import rootedParentOf from '../selectors/rootedParentOf'
import simplifyPath from '../selectors/simplifyPath'
import head from '../util/head'
import isRoot from '../util/isRoot'
import thoughtCursor from '../selectors/thoughtCursor'

const toggleBulletPickerCommand = {
  id: 'toggleBulletPicker',
  label: 'Bullet Style' as const,
  description: 'Open a picker to set the bullet style of the current list: bullets, numbers, letters, or none.',
  multicursor: false,
  hideFromHelp: true,
  hideFromDesktopCommandUniverse: true,
  svg: BulletStyleWithPicker,
  exec: (dispatch, getState) => {
    const state = getState()
    const cursor = thoughtCursor(state)
    if (!cursor || isRoot(cursor)) return

    // Toggle the bullet picker dropdown
    dispatch(toggleDropdown({ dropDownType: 'bulletPicker' }))
  },
  isActive: state => {
    const cursor = thoughtCursor(state)
    if (!cursor || isRoot(cursor)) return false
    const simplePath = simplifyPath(state, rootedParentOf(state, cursor))
    return getBulletStyle(state, head(simplePath)) !== null
  },
  isDropdownOpen: state => !!state.showBulletPicker,
} satisfies Command

export default toggleBulletPickerCommand
