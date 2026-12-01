import React, { FC, ReactElement, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useDispatch, useSelector, useStore } from 'react-redux'
import { TransitionGroup } from 'react-transition-group'
import { css } from '../../styled-system/css'
import { token } from '../../styled-system/tokens'
import Command from '../@types/Command'
import CommandId from '../@types/CommandId'
import Key from '../@types/Key'
import { alertCommandBlockersActionCreator as alertCommandBlockers } from '../actions/alertCommandBlockers'
import { desktopCommandUniverseActionCreator as desktopCommandUniverse } from '../actions/desktopCommandUniverse'
import { executeCommandWithMulticursor, hashCommand, hashKeyDown } from '../commands'
import openDesktopCommandUniverseCommand from '../commands/openDesktopCommandUniverse'
import * as selection from '../device/selection'
import useFilteredCommands from '../hooks/useFilteredCommands'
import storageModel from '../stores/storageModel'
import throttleByAnimationFrame from '../util/throttleByAnimationFrame'
import CommandItem from './CommandItem'
import FadeTransition from './FadeTransition'
import PopupBase from './PopupBase'

/**********************************************************************
 * Constants
 **********************************************************************/

/** The maximum number of recent commands to store for the desktop command universe. */
const MAX_RECENT_COMMANDS = 5

/**********************************************************************
 * Components
 **********************************************************************/

/** Search input for the Desktop Command Universe. */
const DesktopCommandUniverseSearch: FC<{
  /** The selection that the search input takes focus from. It is restored when the Command Universe unmounts, unless an executed command has already taken it. */
  savedSelection: React.RefObject<selection.SavedSelection | null>
  onExecute?: (e: KeyboardEvent, value: string) => void
  onInput?: (value: string) => void
  onSelectDown?: (e: KeyboardEvent) => void
  onSelectUp?: (e: KeyboardEvent) => void
  onSelectTop?: (e: KeyboardEvent) => void
  onSelectBottom?: (e: KeyboardEvent) => void
}> = ({ savedSelection, onExecute, onInput, onSelectDown, onSelectUp, onSelectTop, onSelectBottom }) => {
  const dispatch = useDispatch()
  const inputRef = useRef<HTMLInputElement | null>(null)
  /** Handle desktop command universe commands. */
  const onKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' ||
        // manually check if the desktopCommandUniverse command is entered since global commands are disabled while the desktop command universe is open
        hashCommand(openDesktopCommandUniverseCommand.keyboard as Key) === hashKeyDown(e)
      ) {
        e.preventDefault()
        e.stopPropagation()
        dispatch(desktopCommandUniverse())
      } else if (e.key === 'Enter') {
        onExecute?.(e, inputRef.current?.value || '')
      } else if (e.key === 'ArrowDown') {
        if (e.metaKey || e.altKey) {
          onSelectBottom?.(e)
        } else {
          onSelectDown?.(e)
        }
      } else if (e.key === 'ArrowUp') {
        if (e.metaKey || e.altKey) {
          onSelectTop?.(e)
        } else {
          onSelectUp?.(e)
        }
      }
    },
    [dispatch, onExecute, onSelectDown, onSelectUp, onSelectTop, onSelectBottom],
  )

  useEffect(() => {
    savedSelection.current = selection.save()
    inputRef.current?.focus()
    return () => {
      selection.restore(savedSelection.current)
    }
  }, [savedSelection])

  // save selection and add event listeners on desktop
  // cleanup when desktop command universe is hidden
  useEffect(() => {
    const throttledOnKeyDown = throttleByAnimationFrame(onKeyDown)
    window.addEventListener('keydown', throttledOnKeyDown)
    return () => {
      window.removeEventListener('keydown', throttledOnKeyDown)
    }
  }, [onKeyDown])

  return (
    <div>
      <input
        type='text'
        placeholder='Search for a command'
        ref={inputRef}
        onInput={(e: React.FormEvent<HTMLInputElement>) => {
          onInput?.(e.currentTarget.value)
        }}
        className={css({
          lineHeight: '1.5',
          border: 'none',
          background: 'transparent',
          padding: '1em',
          margin: 0,
          width: '100%',
        })}
      />
    </div>
  )
}

/** Render a desktop command universe with keyboard. */
const DesktopCommandUniverse: FC<{
  commands: Command[]
  recentCommands: CommandId[]
  setRecentCommands: (commandIds: CommandId[]) => void
  search: string
  setSearch: (search: string) => void
}> = ({ commands, recentCommands, setRecentCommands, search, setSearch }) => {
  const store = useStore()
  const dispatch = useDispatch()
  const fontSize = useSelector(state => state.fontSize)
  const unmounted = useRef(false)
  const savedSelection = useRef<selection.SavedSelection | null>(null)

  const [selectedCommand, setSelectedCommand] = useState<{
    command: Command
    source: 'mouse' | 'keyboard' | 'search'
  }>({ command: commands[0], source: 'search' })

  /** Execute a command. */
  const onExecute = useCallback(
    (e: React.MouseEvent<Element, MouseEvent> | KeyboardEvent, command: Command) => {
      e.stopPropagation()
      e.preventDefault()
      if (unmounted.current || (store.getState().showModal && !command.allowExecuteFromModal)) return
      if (command.canExecute && !command.canExecute(store.getState())) {
        // A command that the selected thoughts or the cursor thought block is refused with an alert naming them. Close the
        // Command Universe so that the alert and the thoughts it refers to can be seen.
        if (dispatch(alertCommandBlockers(command))) dispatch(desktopCommandUniverse())
        return
      }
      const commandsNew = [command.id, ...recentCommands].slice(0, MAX_RECENT_COMMANDS)
      dispatch(desktopCommandUniverse())
      // Hand the selection back before the command runs rather than when the Command Universe unmounts after its
      // fade-out. The command then sees the selection its keyboard shortcut would, and whatever it does to the selection
      // stands: Note focuses the new note, and Select All clears the caret so that the selection is not edited (#6228).
      selection.restore(savedSelection.current)
      savedSelection.current = null
      executeCommandWithMulticursor(command, { event: e, type: 'desktopCommandUniverse', store })
      storageModel.set('recentCommands', commandsNew)
      setRecentCommands(commandsNew)
    },
    [dispatch, recentCommands, setRecentCommands, store],
  )

  /** Execute the selected command. */
  const onExecuteSelected = useCallback(
    (e: KeyboardEvent) => onExecute(e, selectedCommand.command),
    [onExecute, selectedCommand.command],
  )

  /** Select commands on hover. */
  const onHover = useCallback((command: Command) => setSelectedCommand({ command, source: 'mouse' }), [])
  // Select the first command when the input changes. useLayoutEffect is used to prevent a jarring flash from the auto scroll
  useLayoutEffect(() => {
    setSelectedCommand({ command: commands[0], source: 'search' })
  }, [search, commands, setSelectedCommand])

  useEffect(() => {
    return () => {
      unmounted.current = true
    }
  }, [])

  /** Select the previous command in the list. */
  const onSelectUp = useCallback(
    (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (selectedCommand.command !== commands[0]) {
        const i = commands.indexOf(selectedCommand.command)
        setSelectedCommand({ command: commands[i - 1], source: 'keyboard' })
      }
    },
    [commands, selectedCommand.command],
  )

  /** Select the next command in the list. */
  const onSelectDown = useCallback(
    (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (selectedCommand.command !== commands[commands.length - 1]) {
        const i = commands.indexOf(selectedCommand.command)
        setSelectedCommand({ command: commands[i + 1], source: 'keyboard' })
      }
    },
    [commands, selectedCommand.command],
  )

  /** Select the first command in the list. */
  const onSelectTop = useCallback(
    (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      setSelectedCommand({ command: commands[0], source: 'keyboard' })
    },
    [commands],
  )

  /* Select the last command in the list. */
  const onSelectBottom = useCallback(
    (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      setSelectedCommand({ command: commands[commands.length - 1], source: 'keyboard' })
    },
    [commands],
  )

  return (
    <div
      data-testid='desktop-command-universe'
      className={css({
        display: 'flex',
        flexDirection: 'column',
        maxHeight: '100%',
        maxWidth: '100%',
        height: '500px',
      })}
    >
      <div
        className={css({
          textAlign: 'left',
          border: '1px solid {colors.gray15}',
          borderRadius: '12px',
          backgroundColor: 'gray09',
          maxWidth: '100%',
          maxHeight: '100%',
          width: 826,
          cursor: 'default',
          display: 'flex',
          flexDirection: 'column',
          marginBottom: '1em',
        })}
        /**
         * Clicking anywhere outside this element will close the desktop command universe.
         * `e.stopPropagation()` prevents the desktop command universe from closing when clicked.
         * See `onClick` on parent.
         * */
        onClick={e => e.stopPropagation()}
        style={{ fontSize }}
      >
        <h2
          className={css({
            margin: 0,
            borderBottom: 'solid 1px {colors.gray15}',
          })}
        >
          <DesktopCommandUniverseSearch
            savedSelection={savedSelection}
            onExecute={onExecuteSelected}
            onInput={setSearch}
            onSelectUp={onSelectUp}
            onSelectDown={onSelectDown}
            onSelectTop={onSelectTop}
            onSelectBottom={onSelectBottom}
          />
        </h2>

        <div
          className={css({
            overflow: 'auto',
            padding: '0.85em 0.66em',
          })}
        >
          {commands.length > 0 ? (
            commands.map((command, index) => (
              <CommandItem
                search={search}
                key={command.id}
                onClick={onExecute}
                onHover={onHover}
                selected={command === selectedCommand.command}
                command={command}
                shouldScrollSelectedIntoView={selectedCommand.source === 'keyboard'}
                isFirstCommand={index === 0}
                isLastCommand={index === commands.length - 1}
              />
            ))
          ) : (
            <span className={css({ marginLeft: '1em' })}>No matching commands</span>
          )}
        </div>
      </div>
    </div>
  )
}

/** A DesktopCommandUniverse component that fades in and out based on state.showDesktopCommandUniverse. */
const DesktopCommandUniverseWithTransition: FC = () => {
  const [isDismissed, setDismiss] = useState(false)
  const dispatch = useDispatch()
  const popupRef = useRef<HTMLDivElement>(null)

  /** Dismiss the alert on close. */
  const onClose = useCallback(() => {
    setDismiss(true)
    dispatch(desktopCommandUniverse())
  }, [dispatch])

  const showDesktopCommandUniverse = useSelector(state => state.showDesktopCommandUniverse)

  // Commands need to be calculated even if the desktop command universe is not shown because useFilteredCommands is responsible for updating gestureStore's possibleCommands which is needed to prevent haptics when there are no more possible commands. Otherwise, either haptics would continue to fire when there are no more possible commands, or would falsely fire when the current sequence is not a valid gesture but there are possible commands with additional swipes.
  const [recentCommands, setRecentCommands] = useState(storageModel.get('recentCommands'))
  const [search, setSearch] = useState('')
  const commands = useFilteredCommands(search, {
    recentCommands,
    sortActiveCommandsFirst: true,
  })

  // clear search when desktop command universe is closed
  useEffect(() => {
    if (!showDesktopCommandUniverse) {
      setSearch('')
    }
  }, [showDesktopCommandUniverse])

  // if dismissed, set timeout to 0 to remove alert component immediately. Otherwise it will block toolbar interactions until the timeout completes.
  return (
    <TransitionGroup
      childFactory={(child: ReactElement<{ timeout: number }>) =>
        !isDismissed ? child : React.cloneElement(child, { timeout: 0 })
      }
    >
      {showDesktopCommandUniverse ? (
        <FadeTransition
          type='fast'
          // for some reason doesn't fade in correctly when default nodeRef is used
          nodeRef={popupRef}
          onEntering={() => setDismiss(false)}
        >
          <PopupBase background={token('colors.bgOverlay50')} ref={popupRef} fullScreen>
            <div
              data-testid='popup-value'
              className={css({
                height: '100%',
                boxSizing: 'border-box',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                alignItems: 'center',
                padding: '2em',
              })}
              onClick={onClose}
            >
              <DesktopCommandUniverse
                search={search}
                setSearch={setSearch}
                commands={commands}
                recentCommands={recentCommands}
                setRecentCommands={setRecentCommands}
              />
            </div>
          </PopupBase>
        </FadeTransition>
      ) : null}
    </TransitionGroup>
  )
}

export default DesktopCommandUniverseWithTransition
