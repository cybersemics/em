import pluralize from 'pluralize'
import Command from '../@types/Command'
import { alertActionCreator as alert } from '../actions/alert'
import { toggleAttributeActionCreator as toggleAttribute } from '../actions/toggleAttribute'
import FavoritesIcon from '../components/icons/FavoritesIcon'
import findDescendant from '../selectors/findDescendant'
import getThoughtById from '../selectors/getThoughtById'
import hasMulticursor from '../selectors/hasMulticursor'
import ellipsize from '../util/ellipsize'
import head from '../util/head'
import isDocumentEditable from '../util/isDocumentEditable'
import thoughtCursor from '../selectors/thoughtCursor'

const favorite = {
  id: 'favorite',
  label: 'Add to Favorites' as const,
  systemMenu: 'Edit',
  labelInverse: 'Remove from Favorites',
  description: 'Add the current thought to your Favorites list.',
  descriptionInverse: 'Remove the current thought from your Favorites list.',
  multicursor: {
    onComplete(filteredCursors, dispatch, getState) {
      const state = getState()
      const cursorFavorites = filteredCursors.filter(cursor => findDescendant(state, head(cursor), '=favorite')).length

      dispatch(
        alert(
          cursorFavorites === filteredCursors.length
            ? `Added ${pluralize('thought', filteredCursors.length, true)} to favorites.`
            : cursorFavorites === 0
              ? `Removed ${pluralize('thought', filteredCursors.length, true)} from favorites.`
              : `Added ${pluralize('thought', filteredCursors.length - cursorFavorites, true)} and removed ${pluralize('thought', cursorFavorites, true)} from favorites.`,
        ),
      )
    },
  },
  canExecute: state => {
    return isDocumentEditable() && (!!state.cursor || hasMulticursor(state))
  },
  isActive: state => {
    const cursor = thoughtCursor(state)
    if (!cursor) return false
    const id = head(cursor)
    const isFavorite = findDescendant(state, id, '=favorite')
    return !!isFavorite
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
