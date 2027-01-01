import pluralize from 'pluralize'
import Command from '../@types/Command'
import { alertActionCreator as alert } from '../actions/alert'
import { toggleAttributeActionCreator as toggleAttribute } from '../actions/toggleAttribute'
import FavoritesIcon from '../components/icons/FavoritesIcon'
import findDescendant from '../selectors/findDescendant'
import getThoughtById from '../selectors/getThoughtById'
import hasMulticursor from '../selectors/hasMulticursor'
import thoughtCursor from '../selectors/thoughtCursor'
import ellipsize from '../util/ellipsize'
import head from '../util/head'
import isDocumentEditable from '../util/isDocumentEditable'

const favorite = {
  id: 'favorite',
  label: 'Add to Favorites' as const,
  systemMenu: 'Edit',
  labelInverse: 'Remove from Favorites',
  description: 'Add the current thought to your Favorites list.',
  descriptionInverse: 'Remove the current thought from your Favorites list.',
  multicursor: {
    toggle: true,
    onComplete(filteredCursors, dispatch, getState) {
      const state = getState()
      // toggle guarantees that every thought was toggled in the same direction, so the first one is representative
      const added = !!findDescendant(state, head(filteredCursors[0]), '=favorite')
      const thoughts = pluralize('thought', filteredCursors.length, true)
      dispatch(alert(added ? `Added ${thoughts} to favorites.` : `Removed ${thoughts} from favorites.`))
    },
  },
  canExecute: state => {
    return isDocumentEditable() && (!!state.cursor || hasMulticursor(state))
  },
  // When multiple thoughts are selected, the command is only active if all of them are favorites, i.e. when executing it would remove them.
  isActive: state => {
    const cursor = thoughtCursor(state)
    const paths = hasMulticursor(state) ? Object.values(state.multicursors) : cursor ? [cursor] : []
    return paths.length > 0 && paths.every(path => !!findDescendant(state, head(path), '=favorite'))
  },
  svg: FavoritesIcon,
  exec: (dispatch, getState) => {
    const state = getState()
    const cursor = thoughtCursor(state)!
    const id = head(cursor)
    const thought = getThoughtById(state, id)
    if (!thought) return
    const isFavorite = findDescendant(state, id, '=favorite')
    const label = thought.value ? `"${ellipsize(thought.value)}"` : 'empty thought'
    dispatch([
      // TODO: Fix single value to not overwrite other thought
      toggleAttribute({ path: cursor, values: ['=favorite', 'true'] }),
      alert(isFavorite ? `Removed ${label} from favorites` : `Added ${label} to favorites`),
    ])
  },
} satisfies Command

export default favorite
