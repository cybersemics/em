import { FC, useEffect, useRef } from 'react'
import { useSelector } from 'react-redux'
import { css } from '../../../styled-system/css'
import { token } from '../../../styled-system/tokens'
import Command from '../../@types/Command'
import State from '../../@types/State'
import { gestureString } from '../../commands'
import useGestureHighlight from '../../hooks/useGestureHighlight'
import {
  SELECTED_ITEM_DESCRIPTION_LINE_HEIGHT_REM,
  SELECTED_ITEM_GAP_REM,
  SELECTED_ITEM_PADDING_BOTTOM_REM,
  SELECTED_ITEM_PADDING_TOP_REM,
} from '../../hooks/useGestureMenuLayout'
import store from '../../stores/app'
import GestureDiagram from '../GestureDiagram'
import LightGroup from '../liminal/LightGroup'
import RadialLight from '../liminal/RadialLight'

/** Returns true if the command can be executed in the current state. */
const isExecutable = (state: State, command: Command) =>
  (!command.canExecute || command.canExecute(state)) &&
  (command.allowExecuteFromModal || !state.showModal || !state.showCommandUniverse)

/** The glow behind the selected command's label, which it stretches to fit. A text shadow would show overlapping rings on Android, which blurs each letter separately. */
const LabelGlow = () => (
  <LightGroup className={css({ inset: '-32px -24px', zIndex: -1 })}>
    <RadialLight x='50%' y='50%' rx='50%' ry='36.4%' color='rgb(255, 255, 255)' peak={0.304} />
    <RadialLight x='23.4%' y='50%' rx='24.1%' ry='36.3%' color='rgb(255, 255, 255)' peak={0.18} />
    <RadialLight x='76.6%' y='50%' rx='24.1%' ry='36.3%' color='rgb(255, 255, 255)' peak={0.18} />
  </LightGroup>
)

/** Renders a single command row inside the Gesture Menu. */
const GestureMenuItem: FC<{
  command: Command
  selected: boolean
  gestureInProgress: string
  isFirstCommand?: boolean
  isLastCommand?: boolean
  /** Whether to scroll the selected row into view. Disabled in the non-scrolling multi-column grid. Defaults to true. */
  autoScroll?: boolean
}> = ({ command, selected, gestureInProgress, isFirstCommand, isLastCommand, autoScroll = true }) => {
  const ref = useRef<HTMLDivElement | null>(null)
  const disabled = useSelector((state: State) => !isExecutable(state, command))
  const isActive = command.isActive?.(store.getState())
  const description = useSelector((state: State) => {
    const descFn = (isActive && command.descriptionInverse) || command.description
    return typeof descFn === 'function' ? descFn(state) : descFn
  })

  const gestureHighlight = useGestureHighlight({ command, gestureInProgress, selected, disabled })

  useEffect(() => {
    if (!autoScroll || !selected) return
    if (!isFirstCommand && !isLastCommand) {
      ref.current?.scrollIntoView({ block: 'nearest' })
      return
    }
    const scrollContainer = ref.current?.parentElement
    if (scrollContainer) {
      scrollContainer.scrollTop = isFirstCommand ? 0 : scrollContainer.scrollHeight
    }
  })

  return (
    <div
      ref={ref}
      className={css({
        display: 'flex',
        flexDirection: 'row',
        alignItems: selected ? 'stretch' : 'center',
        gap: '0.89rem',
        // Allow the row to shrink within a grid cell so the label's nowrap text does not overflow the column.
        minWidth: 0,
      })}
      // paddingTop/paddingBottom are computed from GESTURE_MENU_ITEM_SELECTED_PADDING_*_REM (shared
      // with useGestureMenuLayout's reserve calc), so they're plain inline styles — panda's css()
      // only extracts statically analyzable literals, not values from an imported constant.
      style={{
        // Always reserve the top padding on a column's first row so selecting it doesn't shift the
        // column down and misalign its top from sibling columns.
        paddingTop: selected || isFirstCommand ? `${SELECTED_ITEM_PADDING_TOP_REM}rem` : 0,
        paddingBottom: selected ? `${SELECTED_ITEM_PADDING_BOTTOM_REM}rem` : 0,
      }}
    >
      <div
        className={css({
          display: 'flex',
          justifyContent: 'flex-start',
          alignItems: selected ? 'flex-start' : 'center',
          flexShrink: 0,
          width: '1rem',
          height: '1rem',
        })}
      >
        <GestureDiagram
          path={command.id === 'cancel' ? null : gestureString(command)}
          highlight={gestureHighlight}
          arrowhead='none'
          glow={false}
          useGradient={false}
          color={token('colors.dim')}
          highlightColor={token('colors.fg')}
          strokeWidth={3}
          maxHeight={18}
          maxWidth={18}
        />
      </div>

      <div
        className={css({
          display: 'flex',
          flexDirection: 'column',
        })}
        style={{ gap: `${SELECTED_ITEM_GAP_REM}rem` }}
      >
        <div
          className={css({
            // Contains the glow, and shrinks to the label so that the glow fits it.
            position: 'relative',
            isolation: 'isolate',
            alignSelf: 'flex-start',
            lineHeight: '1em',
            fontSize: '0.95rem',
            whiteSpace: 'nowrap',
            // eslint-disable-next-line @pandacss/prefer-token -- white/60 is the white token with an opacity modifier
            color: disabled ? 'gray45' : selected ? 'white' : 'white/60',
            fontWeight: selected ? 600 : 400,
          })}
        >
          {selected && !disabled && <LabelGlow />}
          {(isActive && command.labelInverse) || command.label}
        </div>

        {selected && (
          <p
            className={css({
              fontSize: '0.78rem',
              fontWeight: 400,
              color: 'fgOverlay75',
              marginBlock: 0,
            })}
            style={{ lineHeight: `${SELECTED_ITEM_DESCRIPTION_LINE_HEIGHT_REM}rem` }}
          >
            {description}
          </p>
        )}
      </div>
    </div>
  )
}

export default GestureMenuItem
