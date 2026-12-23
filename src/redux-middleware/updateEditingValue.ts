import { ThunkMiddleware } from 'redux-thunk'
import State from '../@types/State'
import getThoughtById from '../selectors/getThoughtById'
import isContextViewActive from '../selectors/isContextViewActive'
import editingValueStore from '../stores/editingValueStore'
import head from '../util/head'

/** Gets the thought that the cursor is on. */
const cursorThought = (state: State) => (state.cursor ? getThoughtById(state, head(state.cursor)) : undefined)

/** The live editing value is stored in a separate ministore to avoid Redux store churn. Update the editingValue store on every action. */
const updateEditingValue: ThunkMiddleware<State> = ({ getState }) => {
  return next => action => {
    const thoughtPrev = cursorThought(getState())
    next(action)

    const state = getState()
    const thought = cursorThought(state)

    // While the cursor's context view is open, its edits are held outside of Redux until editing ends (see Editable), so
    // an action that does not change the cursor thought must not replace the live value with the value before the edit.
    // The live value is null after a blur on touch, in which case there is nothing to preserve.
    if (
      thought &&
      thought.id === thoughtPrev?.id &&
      thought.value === thoughtPrev.value &&
      editingValueStore.getState() !== null &&
      isContextViewActive(state, state.cursor)
    )
      return

    editingValueStore.update(thought?.value ?? null)
  }
}

export default updateEditingValue
