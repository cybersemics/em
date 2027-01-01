import Command from '../@types/Command'
import { toggleThoughtActionCreator as toggleThought } from '../actions/toggleThought'
import Icon from '../components/icons/Check'
import findDescendant from '../selectors/findDescendant'
import getThoughtById from '../selectors/getThoughtById'
import hasMulticursor from '../selectors/hasMulticursor'
import thoughtCursor from '../selectors/thoughtCursor'
import head from '../util/head'
import isDocumentEditable from '../util/isDocumentEditable'

/** Toggle the built-in =done style to cross out an item. */
const toggleDone = {
  id: 'toggleDone',
  label: 'Mark as done' as const,
  systemMenu: 'Edit',
  labelInverse: 'Unmark as done',
  description: 'Crosses out a thought to mark it as completed.',
  descriptionInverse: 'Unmarks a thought as done.',
  keyboard: { alt: true, shift: true, key: 'Enter' },
  multicursor: true,
  canExecute: state => {
    if (!isDocumentEditable()) return false
    const cursor = thoughtCursor(state)
    if (!cursor && !hasMulticursor(state)) return false
    // do not allow marking empty thoughts as done
    if (cursor && getThoughtById(state, head(cursor))?.value === '') return false
    return true
  },
  isActive: state => {
    const cursor = thoughtCursor(state)
    return !!cursor && !!findDescendant(state, head(cursor), ['=done'])
  },
  exec: (dispatch, getState) => {
    const state = getState()
    const cursor = thoughtCursor(state)!
    dispatch(
      toggleThought({
        path: cursor,
        values: ['=done'],
      }),
    )
  },
  svg: Icon,
} satisfies Command

export default toggleDone
