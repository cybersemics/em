import { HOME_DISPLAY_VALUE } from '../constants'
import isHome from './isHome'
import isRoot from './isRoot'

/** Remove the root wrapper from exports, whether Home or the absolute context of Quick Add. For a bare Home export, keep a readable placeholder instead of HOME_TOKEN, and for a bare absolute context, nothing. */
const removeHome = (exported: string) => {
  const firstLineBreakIndex = exported.indexOf('\n')
  const hasChildren = firstLineBreakIndex !== -1
  const firstLine = hasChildren ? exported.slice(0, firstLineBreakIndex) : exported
  const hasBullet = firstLine.startsWith('- ')
  const firstThought = (hasBullet ? firstLine.slice(2) : firstLine).trim()

  return isRoot([firstThought])
    ? hasChildren
      ? exported
          .slice(firstLineBreakIndex)
          .split('\n')
          .map(line => line.slice(2))
          .join('\n') + '\n'
      : !isHome([firstThought])
        ? ''
        : hasBullet
          ? `- ${HOME_DISPLAY_VALUE}`
          : HOME_DISPLAY_VALUE
    : exported
}

export default removeHome
