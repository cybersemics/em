import React from 'react'
import { GestureResponderEvent } from 'react-native'
import CommandId from './CommandId'
import CommandType from './CommandType'
import Dispatch from './Dispatch'
import Gesture from './Gesture'
import IconType from './IconType'
import Key from './Key'
import MulticursorFilter from './MulticursorFilter'
import Path from './Path'
import State from './State'
import SystemMenu from './SystemMenu'

/** A command that the user initiates via keyboard, gesture, toolbar, or Command Universe. When creating a new command, carefully think through all the properties that are appropriate. */
interface Command {
  /**************************
   * REQUIRED
   **************************/

  /** A readable, internal unique id. */
  id: CommandId

  /** Executes the command. When activated by a keyboard shortcut and the command defines an array of keyboard shortcuts, `keyboardIndex` is the index of the shortcut that was pressed within that array. When the command is executed again by repeat, it is the index that was recorded with it. Returns false if the command alerted that it could not act on the cursor, so that the invocation does not count as a success. */
  exec: (
    dispatch: Dispatch,
    getState: () => State,
    e: Event | GestureResponderEvent | KeyboardEvent | React.MouseEvent | React.TouchEvent | React.ClipboardEvent,
    {
      type,
      keyboardIndex,
    }: {
      type: CommandType
      keyboardIndex?: number
    },
  ) => void | false | Promise<void>

  /** Short label. */
  label: string

  /**
   * Determines how the command behaves when multiple thoughts are selected. This is a required property because multicursor support is nontrivial, and it must be thought through for each new command that is added.
   * - If true, the command will be executed for each cursor. Optional object for more control.
   * - If false, the command will be executed as if there were no multicursors. The command will be executed on state.cursor as usual and any thoughts that are selected will stay selected. This is ideal for commands that do not interact with the thoughtspace, such as opening the Command Universe or navigating to a modal.
   **/
  multicursor:
    | boolean
    | {
        /** Optional override for executing the command for multiple cursors. */
        execMulticursor?: (cursors: Path[], dispatch: Dispatch, getState: () => State) => void | Promise<void>
        /** A callback that is invoked when the command finishes executing for all filtered multicursors. The state before the first execution is passed as initialState, since the thoughts may no longer exist. */
        onComplete?: (filteredCursors: Path[], dispatch: Dispatch, getState: () => State, initialState: State) => void
        /** Prevent the cursor from being set back at the end of the command execution. */
        preventSetCursor?: boolean
        /** Reorder the filtered cursors before executing the command. Defaults to document order. */
        order?: (state: State, paths: Path[]) => Path[]
        /** Reverse the order of the cursors before executing the command. */
        reverse?: boolean
        /** Clear the multicursor after the command is executed. */
        clearMulticursor?: boolean
        /** Toggle every selected thought in the same direction, based on isActive evaluated for each thought on its own: if the command is active on all of them, execute it on all of them (toggling them off); otherwise execute it only on the ones it is not active on (toggling them on). Requires isActive. */
        toggle?: boolean
        /** Replace the selection with the thoughts that the command moved the cursor to, i.e. the thoughts it created. Each execution that leaves the cursor on a different thought than the one it was given contributes one, so a selected thought that the command skipped contributes none. If fewer than two thoughts were created, the selection is cleared instead, so that the command ends the same way it does without a multiselect. */
        selectNewCursors?: boolean
        /**
         * Filter the cursors before executing the command.
         *
         * - 'all' - Execute the command for all cursors (default).
         * - 'first-sibling' - Execute the command for only the first sibling within the same parent.
         * - 'last-sibling' - Execute the command for only the last sibling within the same parent.
         * - 'prefer-ancestor' - Execute the command for the highest direct ancestors in the selection.
         */
        filter?: MulticursorFilter
      }

  /**************************
   * OPTONAL
   **************************/

  /** Allow the command to be executed when a modal is open. This is generally false for commands that navigate or modify the thoughtspace, and true for commands that navigate to different modals. */
  allowExecuteFromModal?: boolean

  /** A selector that returns true if the command can be executed with the current state. */
  canExecute?: (state: State) => boolean

  /** A description of what the command does that is shown in the Help modal. */
  description?: string | ((state: State) => string)

  /** A description of what the command does whnn it is in an inverse state. */
  descriptionInverse?: string | ((state: State) => string)

  /** A richer description shown on the command detail page in Command Universe. Supports JSX for links, formatting and embedded components. */
  longDescription?: React.ReactNode

  /** A function that returns an error message if the command should indicate an error. */
  error?: (state: State) => string | null

  /** A MultiGesture sequence to activate the command on touch screens. If an array of Gestures are provided, the first gesture in the array will be shown in the UI but the command can be activated by any of them. */
  gesture?: Gesture | Gesture[]

  /** Do not show the alert after the command is executed in training mode. */
  hideAlert?: boolean

  /** Hide the command from the Command Universe's search and Recently used results on desktop. */
  hideFromDesktopCommandUniverse?: boolean

  /** Hide the command in the mobile GestureMenu. */
  hideFromGestureMenu?: boolean

  /** Hide the command in the Help modal and the Command Universe on desktop. */
  hideFromHelp?: boolean

  /** A function that returns true if the command should be highlighted in the Toolbar. */
  isActive?: (state: State) => boolean

  /** When true, a small open dropdown indicator will be rendered beneath the icon for this command in the Toolbar. */
  isDropdownOpen?: (state: State) => boolean

  /** A keyboard sequence or array of sequences to activate the command. The first keyboard shortcut in the array will be shown in the UI. */
  keyboard?: Key | Key[] | string

  /** Overrides the keyboard shortcut that is shown in the UI. Use for a command that is bound to a range of shortcuts that cannot be represented by a single Key, e.g. `{ key: '0-8', meta: true, alt: true }`. */
  keyboardDisplay?: Key

  /** For toggling commands, a short label that indicates the inverse action from the current state (e.g. "Add to Favorites" and "Remove from Favorites"). */
  labelInverse?: string

  /** A callback that is invoked when the command's toolbar button is long pressed. */
  longPress?: (dispatch: Dispatch) => void

  /** Specify backup gesture or keyboard that is shown in the Toolbar overlay. */
  overlay?: {
    gesture?: Gesture
    keyboard?: Key | Key[] | string
  }

  /** When true, do not prevent the default browser behavior even when canExecute returns true. */
  permitDefault?: boolean

  /** When true, prevent the default browser behavior even when canExecute returns false. */
  preventDefault?: boolean

  /** When false, the command is never recorded as the last command and thus is never executed again by the repeat command. Set on commands that move through the undo history rather than making a new undoable change (undo and redo), and on repeat itself, which would otherwise recurse. Defaults to true. */
  repeatable?: boolean

  /** An icon that represents the command in the Toolbar. */
  svg?: (icon: IconType) => React.ReactNode

  /** When true, renders the gesture with rounded corners in the GestureDiagram. */
  rounded?: boolean

  /** The top level menu of the desktop app's system menu bar that lists the command, with its keyboard shortcut as the accelerator. A command without one is not in the system menu. See desktop/menu.json, which is generated from it with `yarn tauri:menu`. */
  systemMenu?: SystemMenu

  /** The native Edit item that the command's item takes the place of, at the top of the Edit menu. While a text field has the focus, choosing the item performs the text field's own undo or redo, as the native item would, since a text field keeps its own undo history. */
  systemMenuRole?: 'undo' | 'redo'

  /** When true, hides the title for this command when shown in panels. */
  hideTitleInPanels?: boolean

  /** Return true if the given command's gesture can be chained after the current command's gesture without lifting the finger to execute one after another. For example, after entering the gesture for Select All, all of the multicursor commands can be executed by continuing with their gesture. */
  isChainable?: (command: Command) => boolean

  /** For a chainable command, the state that the command leaves behind, as a pure function of the state before it runs. The gesture menu previews a chain before the first command has run, so the chain checks the second command's canExecute against this state. Omit when the command does not change whether the second command can run. A chain does not run a command that isActive, so neither is this applied then. */
  chainedState?: (state: State) => State

  /** For a chainable command, runs after the second command of the chain, inside the chain's command transaction. */
  afterChain?: (dispatch: Dispatch) => void
}

export default Command
