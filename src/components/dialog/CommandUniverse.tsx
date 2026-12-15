import { AnimatePresence, MotionValue, motion, usePresence } from 'motion/react'
import {
  ComponentProps,
  ComponentRef,
  KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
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
import commandUniverseMotion from '../CommandUniverse/commandUniverseMotion'
import CommandUniverseList from '../CommandUniverseList'
import CommandUniverseSearch from '../CommandUniverseSearch'
import CommandUniverseSortButton from '../CommandUniverseSortButton'
import Kbd from '../Kbd'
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

/** The light for one focused row. Each focused row gets its own, so two exist while the light crossfades from one row to the next. */
const RowGlow = ({ row, isActive }: { row: HTMLLIElement; isActive: boolean }) => {
  const commandId = row.getAttribute('data-cu-command-id') as CommandId | null
  // commandById finds only registered commands, so a row for a command stubbed by testFlags.stubCommands resolves to nothing. A stub has no canExecute, so it is never disabled.
  const command = commandId ? commandById(commandId) : undefined
  const disabled = useSelector(state => (command ? !isExecutable(state, command) : false))
  const [isPresent, safeToRemove] = usePresence()
  const glowRef = useRef<HTMLDivElement>(null)

  // Places the light on the row's left edge, at its middle, and keeps it there as the list scrolls or resizes. Placed from script rather than with CSS anchor positioning: Safari did not move an anchored light when the list scrolled, so it stayed where the row had been instead of scrolling away with it.
  useLayoutEffect(() => {
    const glow = glowRef.current
    if (!glow) return
    const scroller = row.closest('[data-dialog-scroll="true"]')
    const list = row.closest('[role="listbox"]')
    /**
     * Moves the light to the row, measured against the light's containing block from layout offsets. Offsets ignore
     * transforms, so the light keeps to the row's resting place while the page holding the row zooms in or out, and is
     * not scaled along by the glass's open animation either.
     */
    const place = () => {
      const box = glow.offsetParent
      let x = 0
      let y = 0
      let el: Element | null = row
      while (el instanceof HTMLElement && el !== box) {
        x += el.offsetLeft
        y += el.offsetTop
        el = el.offsetParent
        // Offsets are measured from inside the next offset parent's border.
        if (el instanceof HTMLElement && el !== box) {
          x += el.clientLeft
          y += el.clientTop
        }
      }
      if (!row.isConnected || !(box instanceof HTMLElement) || el !== box) {
        // The search filtered the row away while its light was still fading out: hide the light above the clip box rather than leave it where the row was.
        glow.style.transform = 'translateY(-100vh)'
        return
      }
      // Offsets do not include scrolling, so take off the list's scroll.
      for (let node = row.parentElement; node && node !== box; node = node.parentElement) {
        x -= node.scrollLeft
        y -= node.scrollTop
      }
      glow.style.transform = `translate(${x}px, ${y + row.offsetHeight / 2}px)`
    }
    place()
    scroller?.addEventListener('scroll', place, { passive: true })
    window.addEventListener('resize', place)
    // Rows above this one change height or are filtered away as the search changes.
    const observer = new ResizeObserver(place)
    observer.observe(row)
    if (list) observer.observe(list)
    return () => {
      scroller?.removeEventListener('scroll', place)
      window.removeEventListener('resize', place)
      observer.disconnect()
    }
  }, [row])

  // Removes the light once it has faded out of a row the focus has left. The timer covers a fade that never ends, such as when the light is not displayed. It allows twice the fade, since the fade's clock starts only when the browser renders the next frame.
  useEffect(() => {
    if (isPresent) return
    const timer = setTimeout(safeToRemove, durations.get('fast') * 2)
    return () => clearTimeout(timer)
  }, [isPresent, safeToRemove])

  return (
    <div
      ref={glowRef}
      // Crossfade: fades in when the row gains the focus and out in place once it has moved on. The two fades overlap, so the light crossfades between rows instead of sliding.
      // A CSS transition rather than a Motion animation, so the light runs on the same clock as the row's own focus transitions: the Activate pill, the shortcut chip and the title. Motion dates an animation from when JavaScript asked for it, while a CSS transition starts when the browser renders the change. After a slow frame, the light would be well into its fade before the Activate pill had started its own.
      onTransitionEnd={e => {
        if (!isPresent && e.target === e.currentTarget) safeToRemove()
      }}
      className={css({
        transition: 'opacity {durations.fast} ease-out',
        opacity: isPresent ? 1 : 0,
        _starting: { opacity: 0 },
        position: 'absolute',
        // Moved onto the row by the transform set above.
        top: 0,
        left: 0,
      })}
    >
      <motion.img
        src='/img/dialog/dialog-selection.avif'
        alt=''
        draggable={false}
        // Active and disabled state, and the zoom away: half strength for a command that cannot run, and fading out while growing when a detail page opens.
        initial={false}
        animate={{ opacity: isActive ? (disabled ? 0.5 : 1) : 0, scale: isActive ? 1 : 1.2 }}
        transition={{
          opacity: { duration: isActive ? commandUniverseMotion.duration : 0.22 },
          scale: { ...commandUniverseMotion, duration: isActive ? 0 : commandUniverseMotion.duration },
        }}
        className={css({
          position: 'absolute',
          // Tuned by eye: with the -50% translate below, the image's center sits 0.2rem above the row's middle, and its left edge 3.3rem left of the row's, which lines its brightest part up with the row.
          top: '-0.2rem',
          left: '-3.3rem',
          width: 'auto',
          height: '13.8rem', // the glow's size, tuned by eye; its width follows the image's aspect ratio
          maxWidth: 'none',
          pointerEvents: 'none',
          userSelect: 'none',
          filter: disabled ? 'grayscale(0.5)' : 'none',
          transformOrigin: '10% 50%', // grows out from the light source when the glow zooms away
          willChange: 'transform',
          // Fades the image's own left edge, which falls inside the clip box, so it does not end in a hard line.
          maskImage: 'linear-gradient(to right, transparent 0%, black 8%)',
        })}
        style={{ translateY: '-50%' }}
      />
    </div>
  )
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
        {row && <RowGlow key={row.getAttribute('data-cu-command-id')} row={row} isActive={isActive} />}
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
  animation: NonNullable<ComponentProps<typeof Dialog>['animation']>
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
