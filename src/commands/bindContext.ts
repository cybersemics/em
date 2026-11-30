import Command from '../@types/Command'
import { toggleAttributeActionCreator as toggleAttribute } from '../actions/toggleAttribute'
import BindContextIcon from '../components/icons/BindContextIcon'
import isContextViewActive from '../selectors/isContextViewActive'
import lastThoughtsFromContextChain from '../selectors/lastThoughtsFromContextChain'
import rootedParentOf from '../selectors/rootedParentOf'
import splitChain from '../selectors/splitChain'
import isDocumentEditable from '../util/isDocumentEditable'
import pathToContext from '../util/pathToContext'
import thoughtCursor from '../selectors/thoughtCursor'

const bindContextCommand = {
  id: 'bindContext',
  label: 'Bind Context' as const,
  svg: BindContextIcon,
  description: 'Bind two different contexts of a thought so that they always have the same children.',
  // Bind each selected context in turn. Selected contexts of different context views each get their own binding.
  // Selected contexts of the same context view overwrite each other, since =bindContextCommand holds a single
  // context, so the last one in document order wins — exactly as if the command were invoked on each in turn.
  multicursor: true,
  // Disabled because it does not work: no gesture or keyboard shortcut, and hidden everywhere a command can be invoked by name.
  hideFromHelp: true,
  hideFromGestureMenu: true,
  canExecute: state => isDocumentEditable() && !!state.cursor,
  exec: (dispatch, getState) => {
    const state = getState()
    const cursor = thoughtCursor(state)
    if (!cursor) return

    const path = rootedParentOf(state, cursor)

    if (!cursor || !isContextViewActive(state, path)) return

    const contextChain = splitChain(state, cursor)
    const contextBound = pathToContext(state, lastThoughtsFromContextChain(state, contextChain))

    dispatch(
      toggleAttribute({
        path: path,
        values: ['=bindContextCommand', JSON.stringify(contextBound)],
      }),
    )
  },
} satisfies Command

export default bindContextCommand
