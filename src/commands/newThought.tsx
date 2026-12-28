import { head } from 'lodash'
import Command from '../@types/Command'
import SplitResult from '../@types/SplitResult'
import State from '../@types/State'
import { alertActionCreator as alert } from '../actions/alert'
import { newThoughtActionCreator as newThought } from '../actions/newThought'
import { splitThoughtActionCreator as splitThought } from '../actions/splitThought'
import { isTouch } from '../browser'
import Icon from '../components/icons/NewThoughtIcon'
import * as selection from '../device/selection'
import findDescendant from '../selectors/findDescendant'
import isContextViewActive from '../selectors/isContextViewActive'
import pathToThought from '../selectors/pathToThought'
import rootedParentOf from '../selectors/rootedParentOf'
import editingValueStore from '../stores/editingValueStore'
import ellipsize from '../util/ellipsize'
import isDocumentEditable from '../util/isDocumentEditable'

/** A selector that splits the cursor and returns a SplitResult. This function first checks that a split is allowed (i.e. cursor is non-empty, context view is not activated, etc), and returns null if not allowed. */
const split = (state: State, el: HTMLElement): SplitResult | null => {
  const { cursor } = state

  // Enter in a note creates a new thought instead of splitting, since the selection is in the note rather than the cursor thought.
  // Check the event target rather than state.noteFocus, which executeCommandWithMulticursor clears when it sets the cursor on each selected thought.
  if (
    !cursor ||
    selection.isNote(el) ||
    isContextViewActive(state, rootedParentOf(state, cursor)) ||
    !editingValueStore.getState()
  )
    return null

  const splitResult = cursor ? selection.split(el) : null

  // split the thought at the selection
  // do not split at the beginning of a line as the common case is to want to create a new thought after, and shift + Enter is so near
  const canSplit =
    splitResult &&
    splitResult.left.length > 0 &&
    splitResult.right.length > 0 &&
    splitResult.left.length < (editingValueStore.getState() ?? '').length

  return canSplit ? splitResult : null
}

// eslint-disable-next-line jsdoc/require-jsdoc
const exec: Command['exec'] = (dispatch, getState, e, { type }: { type: string }) => {
  const state = getState()
  const { cursor } = state

  const splitResult = type === 'keyboard' ? split(state, e.target as HTMLElement) : null

  // prevent split on gesture
  if (splitResult) {
    const thought = cursor && pathToThought(state, cursor)

    // Splitting changes the value of the thought, so it is not allowed if the thought cannot be edited
    const readonly = cursor && findDescendant(state, head(cursor) ?? null, '=readonly')
    const uneditable = cursor && findDescendant(state, head(cursor) ?? null, '=uneditable')

    if (thought && (readonly || uneditable)) {
      dispatch(alert(`"${ellipsize(thought.value)}" is ${readonly ? 'read-only' : 'uneditable'} and cannot be split.`))
      return false
    }

    dispatch(splitThought({ splitResult }))
  } else {
    dispatch(newThought({ value: '' }))
  }
}

// Create a new empty thought after each selected thought. Each newThought in the multicursor loop sets the cursor to the thought it creates, so preventSetCursor keeps the cursor on the last created thought instead of restoring the pre-command cursor, and selectNewCursors moves the selection from the original thoughts onto the new ones — leaving the user ready to type into the last of them or to run the next command on all of them.
const multicursor: Command['multicursor'] = {
  preventSetCursor: true,
  selectNewCursors: true,
}

const newThoughtCommand = {
  id: 'newThought',
  label: 'New Thought' as const,
  systemMenu: 'Edit',
  description: 'Create a shiny new thought.',
  longDescription: (
    <>
      <p>Thoughts are the fractal starting point for everything you do in em.</p>
      <p>
        A thought can be an individual item in a list — like a film you want to watch — or a point that stands alone,
        waiting to be explored.
      </p>
      <p>Whether a thought has one subthought or one thousand, it behaves identically.</p>
    </>
  ),
  // Support multiple keyboard shortcuts
  // on mobile, the shift key should cause a normal newThought, not newThoughtAbove
  keyboard: [{ key: 'Enter' }, ...(isTouch ? [{ key: 'Enter', shift: true }] : [])],
  gesture: 'rd',
  multicursor,
  // Preventing default on keydown is undesirable because it disables auto-capitalization on iOS Safari. (#3707)
  permitDefault: true,
  svg: Icon,
  // Just chain the immediateyl useful outdent command for now. More can be added in the future.
  isChainable: command => command.id === 'outdent',
  canExecute: () => isDocumentEditable(),
  exec,
} satisfies Command

export default newThoughtCommand
