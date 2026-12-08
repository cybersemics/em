import Command from '../@types/Command'
import { toggleAttributeActionCreator as toggleAttribute } from '../actions/toggleAttribute'
import ProseViewIcon from '../components/icons/ProseViewIcon'
import attributeEquals from '../selectors/attributeEquals'
import getRootPath from '../selectors/getRootPath'
import hasMulticursor from '../selectors/hasMulticursor'
import simplifyPath from '../selectors/simplifyPath'
import thoughtCursor from '../selectors/thoughtCursor'
import head from '../util/head'
import isDocumentEditable from '../util/isDocumentEditable'

const proseViewCommand = {
  id: 'proseView',
  label: 'Prose View' as const,
  systemMenu: 'View',
  description: 'Display subthoughts of the current thought as indented paragraphs.',
  gesture: 'rudr',
  keyboard: { key: 'p', shift: true, alt: true },
  multicursor: true,
  svg: ProseViewIcon,
  canExecute: state => {
    return isDocumentEditable() && (!!state.cursor || hasMulticursor(state))
  },
  exec: (dispatch, getState) => {
    const state = getState()
    const cursor = thoughtCursor(state)
    if (!cursor) return

    const simplePath = simplifyPath(state, cursor)

    dispatch(
      toggleAttribute({
        path: simplePath,
        values: ['=view', 'Prose'],
      }),
    )
  },
  isActive: state => {
    const cursor = thoughtCursor(state)
    const path = cursor ? simplifyPath(state, cursor) : getRootPath(state)
    return attributeEquals(state, head(path), '=view', 'Prose')
  },
} satisfies Command

export default proseViewCommand
