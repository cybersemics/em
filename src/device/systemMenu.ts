import { invoke } from '@tauri-apps/api/core'
import { UnlistenFn, listen } from '@tauri-apps/api/event'
import _ from 'lodash'
import Command from '../@types/Command'
import CommandId from '../@types/CommandId'
import State from '../@types/State'
import { commandById, executeCommandWithMulticursor, globalCommands } from '../commands'
import store from '../stores/app'
import editableSyncStore from '../stores/editableSyncStore'
import { registerReset } from '../stores/ministore'
import isTextField from '../util/isTextField'
import systemMenuDefinition from '../util/systemMenuDefinition'

/** How often, at most, the menu items are brought in step with the state, in ms. Every action notifies the store's subscribers, and a menu that lags by a fraction of a second is not noticeable. */
const UPDATE_THROTTLE = 100

/** The state of a command's menu item, as update_system_menu in desktop/src/menu.rs applies it. */
interface ItemState {
  id: CommandId
  enabled: boolean
  text: string
  checked: boolean
}

/** The command items of the system menu, as desktop/menu.json defines them. Built on first use rather than on import, since this module is imported by initEvents, which commands.ts may still be evaluating. */
const menuItems = _.once(() => Object.values(systemMenuDefinition(globalCommands)).flat())

/** The pending registration of the menu event listener, kept so that the listener can be removed on destroy. */
let listener: Promise<UnlistenFn> | null = null

/** Unsubscribes the store subscriptions that keep the menu items in step with the state. */
let unsubscribe: (() => void) | null = null

/** The item states last sent to the menu, by command id, so that only the items that changed are sent again. */
const reported = new Map<CommandId, ItemState>()

/**
 * Whether the command can run from the system menu. The conditions are those of its keyboard shortcut (see keyDown in
 * commands.ts). On macOS the page sees a shortcut before the menu does, so a shortcut only reaches its menu item when
 * keyDown declined it, and the menu item must not then run what the shortcut would not. On Windows and Linux a
 * shortcut does not reach the menu at all (see desktop/src/menu.rs).
 */
const canExecuteFromMenu = (state: State, command: Command): boolean =>
  !state.showCommandUniverse &&
  (!state.showModal || !!command.allowExecuteFromModal) &&
  (!command.canExecute || command.canExecute(state))

/** The text fields that have been edited, and those that have had an edit undone, by the user. */
const edited = new WeakSet<EventTarget>()
const undone = new WeakSet<EventTarget>()

/**
 * Whether the item of a command that takes the place of a native Edit item, such as Undo, performs the text field's own
 * edit instead of the command: while a text field has the focus. A text field keeps its own undo history, and em leaves
 * its shortcuts to the browser there, so the shortcut reaches the item.
 */
const isTextFieldEdit = (command: Command): command is Command & { systemMenuRole: 'undo' | 'redo' } =>
  !!command.systemMenuRole && isTextField(document.activeElement)

/**
 * Whether the text field that has the focus has an edit to undo or redo. The webview keeps one undo history for the
 * whole page, which `queryCommandEnabled` reports, so it also holds the typing of thoughts. A text field that the user
 * has not edited, or has not undone an edit in, has nothing of its own to undo or redo.
 */
const canEditTextField = (role: 'undo' | 'redo'): boolean =>
  !!document.activeElement &&
  (role === 'undo' ? edited : undone).has(document.activeElement) &&
  document.queryCommandEnabled(role)

/** Sends the states of the menu items that changed since they were last sent. Throttled, since it runs on every action, every change of focus, and every edit of a text field. */
const update = _.throttle(() => {
  const state = store.getState()
  const changed = menuItems()
    .map(({ id, checkable }): ItemState => {
      const command = commandById(id)
      const isActive = !!command.isActive?.(state)
      return {
        id,
        enabled: isTextFieldEdit(command)
          ? canEditTextField(command.systemMenuRole)
          : canExecuteFromMenu(state, command),
        text: isActive && command.labelInverse ? command.labelInverse : command.label,
        checked: checkable && isActive,
      }
    })
    .filter(item => !_.isEqual(item, reported.get(item.id)))
  if (changed.length === 0) return

  changed.forEach(item => reported.set(item.id, item))
  invoke('update_system_menu', { items: changed }).catch(error => {
    console.error('Failed to update the system menu', error)
    // Forget the states that did not reach the menu, so that the next update sends them again.
    changed.forEach(item => {
      if (reported.get(item.id) === item) reported.delete(item.id)
    })
  })
}, UPDATE_THROTTLE)

/** Records the edits of a text field, which decide whether its Undo and Redo are enabled. */
const onInput = (e: Event) => {
  if (!e.target || !isTextField(e.target)) return
  const { inputType } = e as InputEvent
  if (inputType === 'historyUndo') {
    undone.add(e.target)
  } else if (inputType !== 'historyRedo') {
    edited.add(e.target)
    // A new edit discards the edits that were undone.
    undone.delete(e.target)
  }
  update()
}

/** Executes the command of the menu item that was chosen. */
const onMenuItem = ({ payload: id }: { payload: CommandId }) => {
  // The menu is compiled from desktop/menu.json, which can name a command that a newer web build no longer has.
  const command = commandById(id) as Command | undefined
  if (!command) return

  // The menu toggles the check mark of a check item itself when it is chosen, so the state last sent for it no longer
  // describes the menu. Forget it, so that the next update sends the command's actual state.
  reported.delete(id)

  if (isTextFieldEdit(command)) {
    // nativeHistory leaves the history events of a text field to the browser, so this undoes the text field.
    document.execCommand(command.systemMenuRole)
  } else if (canExecuteFromMenu(store.getState(), command)) {
    executeCommandWithMulticursor(command, { store, type: 'systemMenu' })
  }
  update()
}

/** Connects the desktop app's system menu, which desktop/src/menu.rs builds from desktop/menu.json, to the commands. */
const systemMenu = {
  /** Executes the command of a menu item when it is chosen, and keeps each item enabled, labeled, and checked as the state of its command requires. */
  init: () => {
    if (listener) return
    listener = listen<CommandId>('system-menu', onMenuItem)
    update()
    const unsubscribeStore = store.subscribe(update)
    // Whitespace typed at either end of a thought or note is never saved, so it changes nothing in Redux, yet it can be
    // all that Undo has to do (see util/canUndo).
    const unsubscribeUnsavedInput = editableSyncStore.subscribeSelector(state => state.unsavedInput, update)
    unsubscribe = () => {
      unsubscribeStore()
      unsubscribeUnsavedInput()
    }
    // Whether a text field has the focus decides what the items that take the place of a native Edit item do, and its
    // edits whether they are enabled.
    window.addEventListener('focusin', update)
    window.addEventListener('focusout', update)
    window.addEventListener('input', onInput)
  },
  /** Removes the menu event listener and the store subscription. Removes the listener once registration resolves, so that a destroy that beats the pending registration still takes effect. */
  destroy: () => {
    listener?.then(unlisten => unlisten())
    listener = null
    unsubscribe?.()
    unsubscribe = null
    window.removeEventListener('focusin', update)
    window.removeEventListener('focusout', update)
    window.removeEventListener('input', onInput)
    update.cancel()
    reported.clear()
  },
}

// Remove the menu event listener and the store subscription at every test boundary. init is idempotent only while they
// are held, so releasing them is what lets the next test init again.
registerReset(systemMenu.destroy)

export default systemMenu
