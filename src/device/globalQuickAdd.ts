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

/** Takes the captures that desktop/src/quick_add.rs has queued and adds them to the absolute context. */
const takeCaptures = async () => {
  try {
    const values = await invoke<string[]>('take_quick_add_captures')
    if (values.length === 0) return
    // The absolute context's children are not loaded unless it has been open. Load them first, so that each capture
    // is ranked and stored after them rather than before.
    await store.dispatch(pull([ABSOLUTE_TOKEN], { force: true, maxDepth: 1 }))
    store.dispatch(addToAbsoluteContext(values))
  } catch (error) {
    console.error('Failed to take the Global Quick Add captures', error)
  }
}

/** Connects the desktop app's Global Quick Add box, which desktop/src/quick_add.rs opens from a global shortcut, to the absolute context. */
const globalQuickAdd = {
  /** Adds the thoughts captured in the box to the absolute context whenever the box reports one, and once the listener is registered for any captured while the page was not listening. Call it once the thoughtspace is initialized, since the captures are stored as soon as they are taken. */
  init: () => {
    if (listener) return
    listener = listen('global-quick-add', takeCaptures)
    listener.then(takeCaptures)
  },
  /** Removes the capture event listener. Removes it once registration resolves, so that a destroy that beats the pending registration still takes effect. */
  destroy: () => {
    listener?.then(unlisten => unlisten())
    listener = null
  },
}

registerReset(globalQuickAdd.destroy)

export default globalQuickAdd
