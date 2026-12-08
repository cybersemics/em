import { invoke } from '@tauri-apps/api/core'
import { UnlistenFn, listen } from '@tauri-apps/api/event'
import Thunk from '../@types/Thunk'
import { createThoughtActionCreator as createThought } from '../actions/createThought'
import { pullActionCreator as pull } from '../actions/pull'
import { ABSOLUTE_PATH, ABSOLUTE_TOKEN } from '../constants'
import getNextRank from '../selectors/getNextRank'
import store from '../stores/app'
import { registerReset } from '../stores/ministore'

/** The pending registration of the capture event listener, kept so that the listener can be removed on destroy. */
let listener: Promise<UnlistenFn> | null = null

/** Adds each captured text to the end of the absolute context. The cursor and the view do not change, since the user captured the thought from another app and may not be looking at em. */
const addToAbsoluteContext =
  (values: string[]): Thunk =>
  (dispatch, getState) =>
    values.forEach(value =>
      dispatch(createThought({ path: ABSOLUTE_PATH, value, rank: getNextRank(getState(), ABSOLUTE_TOKEN) })),
    )

/** Adds the captures that desktop/src/quick_add.rs has queued to the absolute context, then removes them from its queue. They are removed only once they are stored, so a capture is not lost if storing fails, and it is added on the next attempt instead. */
const addCaptures = async () => {
  try {
    const values = await invoke<string[]>('quick_add_captures')
    if (values.length === 0) return
    // The absolute context's children are not loaded unless it has been open. Load them first, so that each capture
    // is ranked and stored after them rather than before.
    await store.dispatch(pull([ABSOLUTE_TOKEN], { force: true, maxDepth: 1 }))
    store.dispatch(addToAbsoluteContext(values))
    await invoke('remove_quick_add_captures', { count: values.length })
  } catch (error) {
    console.error('Failed to add the Global Quick Add captures', error)
  }
}

/** The captures being added, which the next addition waits for. Additions run one at a time, so that captures made in quick succession are added in the order they were made, and none is added twice. */
let adding: Promise<void> = Promise.resolve()

/** Adds the queued captures once the additions already under way are done. */
const addCapturesInTurn = () => {
  adding = adding.then(addCaptures)
}

/** Connects the desktop app's Global Quick Add box, which desktop/src/quick_add.rs opens from a global shortcut, to the absolute context. */
const globalQuickAdd = {
  /** Adds the thoughts captured in the box to the absolute context whenever the box reports one, and once the listener is registered for any captured while the page was not listening. Call it once the thoughtspace is initialized, since the captures are stored as soon as they are read. */
  init: () => {
    if (listener) return
    listener = listen('global-quick-add', addCapturesInTurn)
    listener
      .catch(error => console.error('Failed to listen for Global Quick Add captures', error))
      // Add the captures made while the page was not listening, even if the listener could not be registered.
      .finally(addCapturesInTurn)
  },
  /** Removes the capture event listener. Removes it once registration resolves, so that a destroy that beats the pending registration still takes effect. */
  destroy: () => {
    listener?.then(unlisten => unlisten()).catch(() => {})
    listener = null
    adding = Promise.resolve()
  },
}

registerReset(globalQuickAdd.destroy)

export default globalQuickAdd
