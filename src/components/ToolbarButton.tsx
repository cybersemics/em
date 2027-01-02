import React, { FC, MutableRefObject, useCallback, useMemo, useRef, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { css } from '../../styled-system/css'
import { token } from '../../styled-system/tokens'
import CommandId from '../@types/CommandId'
import DragCommandZone from '../@types/DragCommandZone'
import State from '../@types/State'
import { closeDropdownsActionCreator as closeDropdowns } from '../actions/closeDropdowns'
import { isTouch } from '../browser'
import { commandById, formatKeyboardShortcut } from '../commands'
import { executeCommandWithMulticursor } from '../commands'
import { TOOLBAR_BUTTON_PADDING, TOOLBAR_BUTTON_PADDING_TOP, TOOLBAR_SWIPE_THRESHOLD } from '../constants'
import useDragAndDropToolbarButton from '../hooks/useDragAndDropToolbarButton'
import useLongPress from '../hooks/useLongPress'
import store from '../stores/app'
import commandStateStore from '../stores/commandStateStore'
import dndRef from '../util/dndRef'
import getCursorSortDirection from '../util/getCursorSortDirection'
import haptics from '../util/haptics'
import BulletPicker from './BulletPicker'
import ColorPicker from './ColorPicker'
import LetterCasePicker from './LetterCasePicker'
import SortPicker from './SortPicker'

/** Pickers rendered beside their command's button in the toolbar instead of inside command.svg, so other surfaces that render command icons do not mount duplicate pickers. */
const TOOLBAR_PICKERS: Partial<Record<CommandId, FC<{ size?: number }>>> = {
  letterCase: LetterCasePicker,
  textColor: ColorPicker,
  toggleBulletPicker: BulletPicker,
  toggleSortPicker: SortPicker,
}

export interface ToolbarButtonProps {
  // see ToolbarProps.customize
  customize?: boolean
  disabled?: boolean
  fontSize: number
  isPressing: boolean
  lastScrollLeft: MutableRefObject<number>
  onTapDown?: (id: CommandId, e: React.MouseEvent | React.TouchEvent) => void
  onTapUp?: (id: CommandId, e: React.MouseEvent | React.TouchEvent) => void
  onMouseLeave?: () => void
  selected?: boolean
  commandId: CommandId
  animated?: boolean
}

/** A single button in the Toolbar. */
const ToolbarButton: FC<ToolbarButtonProps> = ({
  customize,
  disabled,
  fontSize,
  isPressing,
  lastScrollLeft,
  onTapDown,
  onTapUp,
  onMouseLeave,
  selected,
  commandId,
}) => {
  const dispatch = useDispatch()
  const [isAnimated, setIsAnimated] = useState(false)

  /** Tracks if long press was activated and the command has a longPress handler. Used to show the UndoSlider when the Undo or Redo toolbar buttons are long pressed. */
  const isPressedRef = useRef(false)

  /** Tracks if mousedown occurred on this button, independent of React's render cycle. This prevents a race condition where the React-prop isPressing (derived from the parent Toolbar's pressingToolbarId state) hasn't updated between mousedown and click events dispatched in rapid succession (e.g. by Puppeteer under CI load). */
  const isMouseDownRef = useRef(false)

  /** The clientX of the touch when it started, used to detect a swipe by horizontal finger travel. Null when no touch is in progress. */
  const touchStartXRef = useRef<number | null>(null)

  /** Tracks whether the finger has moved horizontally past the swipe threshold during the current touch. Set during touchmove so that a swipe is detected directly from finger travel, independent of whether the toolbar was actually able to scroll. This catches a swipe at a scroll boundary (e.g. scrollLeft === 0 on swipe right), where scrollLeft cannot change. */
  const touchMovedRef = useRef(false)

  const command = commandById(commandId)
  if (!command) {
    console.error('Missing command: ' + commandId)
  }
  const { svg: SVG, isActive, canExecute } = command

  // Determine if the button should be shown in an active state. Precedence is as follows:
  // 1. If customize toolbar, use selected state.
  // 2. If a formatting command, use the command state (i.e. bold, italic, underline, strikethrough).
  // 3. Otherwise, use the command's isActive method.
  const commandState = commandStateStore.useSelector(
    state => state[commandId as keyof typeof state] as boolean | undefined,
  )
  const Picker = TOOLBAR_PICKERS[commandId]
  const isDropdownOpen = useSelector(state => !!Picker && !!command.isDropdownOpen?.(state))
  const isCommandActive = useSelector(state => !isActive || isActive(state))
  const isButtonActive = customize ? selected : commandState !== undefined ? commandState : isCommandActive

  const dragCommandZone = useSelector(state => state.dragCommandZone)
  const isDraggingAny = useSelector(state => !!state.dragCommand)
  const buttonError = useSelector(state => (!customize && command.error ? command.error(state) : null))
  const isButtonExecutable = useSelector(state => customize || !canExecute || canExecute(state))

  const { isDragging, dragSource, isHovering, dropTarget } = useDragAndDropToolbarButton({
    commandId,
    customize,
  })
  const dropToRemove = isDragging && dragCommandZone === DragCommandZone.Remove
  const longPress = {
    props: useLongPress(
      () => {
        if (command.longPress) {
          isPressedRef.current = true
          command.longPress?.(store.dispatch)
        }
      },
      () => {
        isPressedRef.current = false
      },
      // A toolbar button can only be dragged in customize mode, so elsewhere the toolbar must stay scrollable after a long press (#3461).
      { delay: 800, lockScroll: !!customize },
    ),
  }
  const longPressTapUp = longPress.props[isTouch ? 'onTouchEnd' : 'onMouseUp']
  const longPressTapDown = longPress.props[isTouch ? 'onTouchStart' : 'onMouseDown']

  if (!SVG) {
    console.error('Cannot render toolbar button without an SVG icon:', commandId)
    return null
  }

  // Get the direction if the command is 'toggleSort'
  const direction = useSelector((state: State) => {
    if (commandId !== 'toggleSort') return null
    return getCursorSortDirection(state)
  })

  /** Handles the onMouseUp/onTouchEnd event. Makes sure that we are actually clicking and not scrolling the toolbar. */
  const tapUp = useCallback(
    (e: React.MouseEvent | React.TouchEvent) => {
      longPress.props[isTouch ? 'onTouchEnd' : 'onMouseUp']?.()
      const wasMouseDown = isMouseDownRef.current
      isMouseDownRef.current = false
      const iconEl = e.target as HTMLElement
      const toolbarEl = iconEl.closest('#toolbar')!
      // A swipe is detected either by the toolbar's scrollLeft changing, or by the finger moving
      // horizontally past the threshold (tracked in tapMove). The finger-travel check is necessary
      // at a scroll boundary (e.g. scrollLeft === 0 on swipe right, or scrollLeft === max on swipe
      // left), where the toolbar cannot scroll, so the scroll-delta check alone would treat the
      // swipe as a tap and fire the button under the finger.
      const fingerMoved = isTouch && touchMovedRef.current
      const scrolled = isTouch && (Math.abs(lastScrollLeft.current - toolbarEl.scrollLeft) >= 5 || fingerMoved)

      touchStartXRef.current = null
      touchMovedRef.current = false

      const isTap = !customize && !scrolled && (isPressing || wasMouseDown)

      if (isTap && isButtonExecutable && !disabled) {
        haptics.light()

        if (!isPressedRef.current) {
          // Tapping any other toolbar button closes an open toolbar dropdown (#3625). A dropdown command toggles its own dropdown and closes the others itself (see toggleDropdown). The Command Center and the multiselect are kept, since the command may act on the selected thoughts. Undo and Redo keep the Undo Slider open, since they move through the history it shows (#6155).
          if (!command.isDropdownOpen) {
            dispatch(
              closeDropdowns({ keepCommandCenter: true, keepUndoSlider: commandId === 'undo' || commandId === 'redo' }),
            )
          }

          executeCommandWithMulticursor(command, { store, type: 'toolbar', event: e })

          // only animate from inactive -> active
          // only animate toggleSort from Manual -> Asc or Asc to Desc
          setIsAnimated(
            commandId === 'toggleSort'
              ? direction === null || direction === 'Asc'
              : isActive
                ? !isButtonActive
                : !commandState,
          )
        }
      }

      // Prevent Editable blur. Not gated on the command being executable, since tapping a disabled button should do
      // nothing at all, including closing the keyboard.
      if (isTap && isTouch) {
        e.preventDefault()
      }

      lastScrollLeft.current = toolbarEl.scrollLeft

      if (!disabled) {
        onTapUp?.(commandId, e)
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      dispatch,
      longPressTapUp,
      customize,
      isButtonExecutable,
      disabled,
      isPressing,
      onTapUp,
      lastScrollLeft,
      isActive,
      commandState,
      isButtonActive,
      setIsAnimated,
      isAnimated,
    ],
  )

  /** Handles the onMouseDown/onTouchEnd event. Updates lastScrollPosition for tapUp. */
  const tapDown = useCallback(
    (e: React.MouseEvent | React.TouchEvent) => {
      isMouseDownRef.current = true
      const iconEl = e.target as HTMLElement
      const toolbarEl = iconEl.closest('#toolbar')!
      longPressTapDown?.(e)

      // Record the touch's starting clientX so tapMove can detect a swipe by finger travel, independent
      // of scroll position. Only set for touch events (the finger-travel path is inherently touch-only).
      touchStartXRef.current = 'touches' in e && e.touches.length > 0 ? e.touches[0].clientX : null
      touchMovedRef.current = false

      lastScrollLeft.current = toolbarEl.scrollLeft

      if (!disabled) {
        haptics.medium()
        onTapDown?.(commandId, e)
      }

      if (!customize && !isTouch) {
        e.preventDefault()
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [longPressTapDown, customize, disabled, isButtonActive, setIsAnimated, isActive],
  )

  /** Handles the onTouchMove event. Flags the interaction as a swipe once the finger has traveled past the threshold, so tapUp can suppress the button command even when the toolbar is at a scroll boundary and cannot scroll. */
  const tapMove = useCallback((e: React.TouchEvent) => {
    if (touchMovedRef.current || touchStartXRef.current === null || e.touches.length === 0) return
    if (Math.abs(e.touches[0].clientX - touchStartXRef.current) >= TOOLBAR_SWIPE_THRESHOLD) {
      touchMovedRef.current = true
    }
  }, [])

  const style = useMemo(
    () => ({
      fill: buttonError
        ? token('colors.red')
        : isDragging
          ? undefined
          : isButtonExecutable && isButtonActive
            ? token('colors.fg')
            : token('colors.gray50'), // keep fill in style because some icons need the exact color
      width: fontSize + 4,
      height: fontSize + 4,
    }),
    [buttonError, fontSize, isButtonActive, isButtonExecutable, isDragging],
  )
  // Like the other surfaces that show a command's label, the button reads its labelInverse while the command is active,
  // e.g. Close Portal. It follows the command's own state rather than the button's, which is its selection while the
  // toolbar is customized.
  const label = command.labelInverse && isCommandActive ? command.labelInverse : command.label

  return (
    <div
      {...longPress.props}
      aria-label={label}
      data-testid='toolbar-icon'
      data-active={isButtonActive}
      ref={dndRef(node => dragSource(dropTarget(node)))}
      key={commandId}
      title={`${label}${(command.overlay?.keyboard ?? command.keyboard) ? ` (${formatKeyboardShortcut((command.overlay?.keyboard ?? command.keyboard)!)})` : ''}${buttonError ? '\nError: ' + buttonError : ''}`}
      className={css({
        display: 'inline-block',
        borderRadius: '3px',
        zIndex: 'stack',
        // animate maxWidth to avoid having to know the exact width of the toolbar icon
        // maxWidth just needs to exceed the width
        maxWidth: fontSize * 2,
        ...(dropToRemove
          ? {
              // offset toolbar-icon padding
              marginLeft: -10,
              maxWidth: 10,
            }
          : null),
        // offset top to avoid changing container height
        // marginBottom: isPressing ? -10 : 0,
        // top: isButtonExecutable && isPressing ? 10 : 0,
        transform: isButtonExecutable && isPressing && !isDragging ? `translateY(0.25em)` : `translateY(0em)`,
        position: 'relative',
        cursor: isButtonExecutable ? 'pointer' : 'default',
        transition:
          'transform {durations.veryFast} ease-out, max-width {durations.veryFast} ease-out, margin-left {durations.veryFast} ease-out',
      })}
      style={{
        // extend drop area down, otherwise the drop hover is blocked by the user's finger
        // must match toolbar marginBottom
        padding: `${TOOLBAR_BUTTON_PADDING_TOP}px ${TOOLBAR_BUTTON_PADDING}px ${isDraggingAny ? '7em' : 0}px ${TOOLBAR_BUTTON_PADDING}px`,
      }}
      onMouseLeave={() => {
        isMouseDownRef.current = false
        onMouseLeave?.()
      }}
      onMouseDown={isTouch ? undefined : tapDown}
      onClick={isTouch ? undefined : tapUp}
      onTouchStart={isTouch ? tapDown : undefined}
      onTouchMove={isTouch ? tapMove : undefined}
      onTouchEnd={isTouch ? tapUp : undefined}
    >
      {
        // selected top dash
        selected && !dropToRemove ? (
          <div className={css({ height: 2, backgroundColor: 'highlight' })} style={{ width: fontSize }}></div>
        ) : null
      }

      {
        // drag-and-drop circle overlay
        isDragging && !dropToRemove && (
          <div
            className={css({
              borderRadius: 999,
              backgroundColor: 'gray33',
              position: 'absolute',
              top: 9,
              left: 2,
            })}
            style={{ width: fontSize * 1.75, height: fontSize * 1.75 }}
          />
        )
      }

      {
        // drop hover
        (isHovering || dropToRemove) && (
          <div
            className={css({
              borderRight: dropToRemove ? `dashed 1px {colors.gray66}` : undefined,
              position: 'absolute',
              left: dropToRemove ? 15 : -2,
              // match the height of the inverted button
              width: dropToRemove ? 2 : 3,
              // dropToRemove uses dashed border instead of background color
              backgroundColor: dropToRemove ? undefined : 'highlight',
            })}
            style={{ top: fontSize / 2 + 3, height: fontSize * 1.5 }}
          />
        )
      }
      <SVG
        size={fontSize}
        className={css({
          position: 'relative' as const,
          cursor: isButtonExecutable ? 'pointer' : 'default',
          opacity: dropToRemove ? 0 : 1,
          transition: 'opacity {durations.fast} ease-out',
        })}
        style={style}
        animated={Picker ? isDropdownOpen : isAnimated}
        animationComplete={() => setIsAnimated(false)}
      />
      {Picker && <Picker size={fontSize} />}
    </div>
  )
}

export default ToolbarButton
