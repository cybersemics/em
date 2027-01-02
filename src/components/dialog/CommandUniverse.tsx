import { AnimatePresence, MotionValue, motion } from 'motion/react'
import {
  ComponentProps,
  ComponentRef,
  KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { css } from '../../../styled-system/css'
import { dialogRecipe } from '../../../styled-system/recipes'
import Command from '../../@types/Command'
import CommandId from '../../@types/CommandId'
import State from '../../@types/State'
import { commandUniverseBackActionCreator as commandUniverseBack } from '../../actions/commandUniverseBack'
import { commandUniverseForwardActionCreator as commandUniverseForward } from '../../actions/commandUniverseForward'
import { toggleCommandUniverseActionCreator } from '../../actions/toggleCommandUniverse'
import { hashCommand, hashKeyDown } from '../../commands'
import { commandById } from '../../commands'
import openMobileCommandUniverse from '../../commands/openMobileCommandUniverse'
import useBreakpoint from '../../hooks/useBreakpoint'
import useCommandUniverseSelection from '../../hooks/useCommandUniverseSelection'
import commandUniverseSearchSortStore from '../../stores/commandUniverseSearchSortStore'
import durations from '../../util/durations'
import CommandUniverseHeader from '../CommandUniverse/CommandUniverseHeader'
import CommandUniversePageRouter from '../CommandUniverse/CommandUniversePageRouter'
import CommandUniverseList from '../CommandUniverseList'
import CommandUniverseSearch from '../CommandUniverseSearch'
import CommandUniverseSortButton from '../CommandUniverseSortButton'
import Kbd from '../Kbd'
import RowGlow from '../RowGlow'
import ScaleFadeTransition from '../ScaleFadeTransition'
import CommandUniverseGlassBackdrop from './CommandUniverseGlassBackdrop'
import Dialog from './Dialog'
import DialogFooter from './DialogFooter'
import DialogGlass from './DialogGlass'

/** Returns true if the command can be executed in the current state. */
const isExecutable = (state: State, command: Command) =>
  (!command.canExecute || command.canExecute(state)) &&
  (command.allowExecuteFromModal || !state.showModal || !state.showCommandUniverse)

/** Displays the keyboard controls for moving through the list and between pages. Back and Details only appear when there is a page in that direction to go to. */
const CommandUniverseFooter = ({ canGoBack, canGoDeeper }: { canGoBack: boolean; canGoDeeper: boolean }) => {
  // The key caps' size in px: 21px at the default font size, growing with the user's font size like the text beside
  // them. Kbd takes a px size, so rem cannot be used directly.
  // TODO: replace with useRemAsPx(21 / 16) once the accessibility primitives in #6026 land.
  const keySize = (21 * useSelector(state => state.fontSize)) / 16
  return (
    <div
      className={css({
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        color: 'fgOverlay50',
        paddingTop: '0.75rem',
        paddingInline: '1.9rem',
        // rem, not em: the overlay renders into <body>, which stays at 16px, so em would ignore the user's font size.
        fontSize: '0.85rem',
        fontFamily: 'radioCanada',
      })}
    >
      <div className={css({ display: 'flex', alignItems: 'center', gap: '4px' })}>
        <Kbd size={keySize}>↑</Kbd>
        <Kbd size={keySize}>↓</Kbd>
        <span className={css({ marginLeft: '6px', fontSize: '0.9em' })}>Navigate</span>
      </div>
      <div className={css({ display: 'flex', alignItems: 'center', gap: '16px' })}>
        {canGoBack && (
          <div className={css({ display: 'flex', alignItems: 'center', gap: '2px' })}>
            <Kbd size={keySize}>⇧</Kbd>
            <Kbd size={keySize} isText>
              Tab
            </Kbd>
            <span className={css({ marginLeft: '6px', fontSize: '0.9em' })}>Back</span>
          </div>
        )}
        {canGoDeeper && (
          <div className={css({ display: 'flex', alignItems: 'center', gap: '2px' })}>
            <Kbd size={keySize} isText>
              Tab
            </Kbd>
            <span className={css({ marginLeft: '6px', fontSize: '0.9em' })}>Details</span>
          </div>
        )}
      </div>
    </div>
  )
}

/** The light for the focused row of a command, at half strength when the command cannot run. */
const CommandRowGlow = ({ row, isActive }: { row: HTMLLIElement; isActive: boolean }) => {
  const commandId = row.getAttribute('data-cu-command-id') as CommandId | null
  // commandById finds only registered commands, so a row for a command stubbed by testFlags.stubCommands resolves to nothing. A stub has no canExecute, so it is never disabled.
  const command = commandId ? commandById(commandId) : undefined
  const disabled = useSelector(state => (command ? !isExecutable(state, command) : false))
  return <RowGlow row={row} isActive={isActive} disabled={disabled} />
}

/** The clip box that holds the light for the focused row. It gives the light room to spill past the glass, carries the screen blend and the soft edge fades, fades with the dialog as it opens and closes, and hosts the crossfade between rows. */
const SelectionGlow = ({
  row,
  isActive,
  surfaceOpacity,
}: {
  row: HTMLLIElement | null
  isActive: boolean
  surfaceOpacity: MotionValue<number>
}) => {
  return (
    <motion.div
      aria-hidden
      className={css({
        // Laid over the glass by the positioner's grid rather than absolutely positioned, so the light's containing block is the positioner, which holds the rows the light is anchored to. The mask below clips the light to this box.
        // Room for the light to spill past the glass: far to the left, a little to the right, and over the footer.
        // In rem, like the light, so the room grows with it at larger font sizes (24px, 240px and 62px at the default).
        marginBottom: '-1.5rem',
        marginLeft: '-15rem',
        marginRight: '-3.875rem',
        pointerEvents: 'none',
        zIndex: 10,
        // The mask and the blend share this element. On different elements, the mask would isolate the blend from the glass behind it.
        mixBlendMode: 'screen',
        /* Fades the light out over the last 3.9375rem on the right and the last 4rem at the bottom, so it ends softly instead of at the clip box's edge.
          At the top, it fades in from 0.75rem above the list's scroll viewport to 0.75rem below it, so a row scrolled under the header neither lights the search field nor ends its light in a hard line. The list's top is found from the bottom: the clip box ends 1.5rem below the list, which is min(70dvh, 30rem) tall. */
        maskImage:
          'linear-gradient(to right, black calc(100% - 3.9375rem), transparent), linear-gradient(to bottom, transparent calc(100% - min(70dvh, 30rem) - 2.25rem), black calc(100% - min(70dvh, 30rem) - 0.75rem), black calc(100% - 4rem), transparent)',
        maskComposite: 'intersect',
      })}
      // Fades with the dialog as it opens and closes.
      style={{ opacity: surfaceOpacity }}
    >
      <AnimatePresence>
        {row && <CommandRowGlow key={row.getAttribute('data-cu-command-id')} row={row} isActive={isActive} />}
      </AnimatePresence>
    </motion.div>
  )
}

/** Composes the responsive dialog, with ministore-owned search and sorting and Redux-owned navigation. */
const CommandUniverseSession = ({
  isOpen,
  animation,
}: {
  isOpen: boolean
  animation: ComponentProps<typeof Dialog>['animation']
}) => {
  const dispatch = useDispatch()
  const dialog = dialogRecipe()
  const [focusedRow, setFocusedRow] = useState<HTMLLIElement | null>(null)
  const isDesktop = useBreakpoint('lg')
  const restoreSelection = useCommandUniverseSelection({ enabled: isDesktop })
  const nodeRef = useRef<HTMLDivElement>(null)
  const [positioner, setPositioner] = useState<HTMLDivElement | null>(null)
  const listRef = useRef<ComponentRef<typeof CommandUniverseList>>(null)
  const nav = useSelector(state => state.commandUniverseNavigation)
  const { search, sortOrder } = commandUniverseSearchSortStore.useState()
  const isCommandsPage = nav.entries[nav.index].page.pageId === 'commands'
  const onClose = useCallback(() => {
    dispatch(toggleCommandUniverseActionCreator({ value: false }))
  }, [dispatch])
  const onBack = useCallback(() => dispatch(commandUniverseBack()), [dispatch])
  const onForward = useCallback(() => dispatch(commandUniverseForward()), [dispatch])

  useEffect(() => {
    if (!isOpen) return
    /** Routes dialog keys without changing ordinary search text editing. */
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return
      if (event.key === 'Escape' || hashKeyDown(event) === hashCommand(openMobileCommandUniverse.keyboard)) {
        event.preventDefault()
        event.stopImmediatePropagation()
        onClose()
      } else if (isDesktop && isCommandsPage && ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown'].includes(event.key)) {
        const input = nodeRef.current?.querySelector<HTMLInputElement>('input[aria-label="Search for a command"]')
        if (!input || event.target === input) return
        input.focus({ preventScroll: true })
        listRef.current?.handleKeyDown({
          key: event.key,
          metaKey: event.metaKey,
          altKey: event.altKey,
          shiftKey: event.shiftKey,
          ctrlKey: event.ctrlKey,
          nativeEvent: event,
          preventDefault: () => event.preventDefault(),
          stopPropagation: () => event.stopImmediatePropagation(),
        } as unknown as ReactKeyboardEvent)
      } else if (isDesktop && event.key === 'Tab' && !isCommandsPage) {
        if ((event.target as HTMLElement | null)?.matches('input, textarea, [contenteditable="true"]')) return
        event.preventDefault()
        event.stopImmediatePropagation()
        if (event.shiftKey) onBack()
        else onForward()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [dispatch, isCommandsPage, isDesktop, isOpen, onBack, onClose, onForward])

  return (
    <Dialog
      animation={animation}
      onClose={onClose}
      nodeRef={nodeRef}
      backdrop={isDesktop ? <CommandUniverseGlassBackdrop positioner={positioner} animation={animation} /> : null}
    >
      <div
        ref={setPositioner}
        data-cu-glass-positioner='true'
        className={css({
          position: 'relative',
          width: '100%',
          containerType: 'inline-size',
          // Stacks the glass and the selection glow in one cell.
          display: 'grid',
          '& > *': { gridArea: '1 / 1' },
        })}
      >
        {/* will-change gives the light layers their own compositor layer, so the fade changes only how they are
            composited. Without it Chrome repainted these large gradients every frame and the open ran at 60fps. */}
        <motion.div
          className={css({ position: 'absolute', inset: 0, pointerEvents: 'none', willChange: 'opacity' })}
          style={{ opacity: animation.opacity }}
        >
          <div className={dialog.roomLight} />
          <div className={dialog.shellHalo} />
        </motion.div>
        <DialogGlass opacity={isDesktop ? animation.opacity : undefined}>
          <CommandUniverseHeader
            onClose={onClose}
            onBack={onBack}
            onForward={onForward}
            canGoBack={nav.index > 0}
            canGoForward={nav.index < nav.entries.length - 1}
            searchControls={
              isDesktop && isCommandsPage ? (
                <>
                  <CommandUniverseSearch
                    value={search}
                    onInput={value => commandUniverseSearchSortStore.update({ search: value })}
                    autoFocus={isOpen}
                    onKeyDown={event => listRef.current?.handleKeyDown(event)}
                  />
                  <CommandUniverseSortButton
                    sortOrder={sortOrder}
                    onSortChange={value => {
                      commandUniverseSearchSortStore.update({ sortOrder: value })
                      nodeRef.current
                        ?.querySelector<HTMLInputElement>('input[aria-label="Search for a command"]')
                        ?.focus({ preventScroll: true })
                    }}
                  />
                </>
              ) : undefined
            }
          >
            Commands
          </CommandUniverseHeader>
          <div className={css({ height: 'min(70vh, 70dvh)', minHeight: 0, lg: { height: 'min(70dvh, 30rem)' } })}>
            <CommandUniversePageRouter
              listRef={listRef}
              onFocusedRowChange={setFocusedRow}
              onBeforeExecute={restoreSelection}
            />
          </div>
        </DialogGlass>
        {/* Its own compositor layer, like the room light above: topLight was the largest per-frame repaint. */}
        <motion.div
          className={css({ position: 'absolute', inset: 0, pointerEvents: 'none', willChange: 'opacity' })}
          style={{ opacity: animation.opacity }}
        >
          <div className={dialog.topLight} />
          <div className={dialog.topStreak} />
        </motion.div>
        {isDesktop && (
          <SelectionGlow surfaceOpacity={animation.opacity} row={focusedRow} isActive={isOpen && isCommandsPage} />
        )}
      </div>
      {isDesktop && (
        <DialogFooter opacity={animation.opacity}>
          <CommandUniverseFooter
            canGoBack={nav.index > 0}
            // On the list, Tab opens the focused row's details. On a detail page, it replays the forward history.
            canGoDeeper={isCommandsPage ? focusedRow !== null : nav.index < nav.entries.length - 1}
          />
        </DialogFooter>
      )}
    </Dialog>
  )
}

/** Mounts one browsing session for each opening and owns its shared fade/scale lifecycle. */
const CommandUniverse = () => {
  const isOpen = useSelector(state => !!state.showCommandUniverse)
  const rootEntryId = useSelector(state => state.commandUniverseNavigation.entries[0].entryId)
  const isDesktop = useBreakpoint('lg')
  return (
    <ScaleFadeTransition in={isOpen} duration={durations.get(isDesktop ? 'fast' : 'medium') / 1000}>
      {({ isPresent, opacity, scale }) => (
        <CommandUniverseSession key={rootEntryId} isOpen={isPresent} animation={{ opacity, scale }} />
      )}
    </ScaleFadeTransition>
  )
}

export default CommandUniverse
