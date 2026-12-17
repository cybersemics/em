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
  SELECTED_ITEM_GAP_PX,
  SELECTED_ITEM_PADDING_BOTTOM_PX,
  SELECTED_ITEM_PADDING_TOP_PX,
} from '../../hooks/useGestureMenuLayout'
import useRemAsPx from '../../hooks/useRemAsPx'
import store from '../../stores/app'
import GestureDiagram from '../GestureDiagram'

/** Returns true if the command can be executed in the current state. */
const isExecutable = (state: State, command: Command) =>
  (!command.canExecute || command.canExecute(state)) &&
  (command.allowExecuteFromModal || !state.showModal || !state.showCommandUniverse)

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
  // The diagram is read alongside its label, so it grows with the font size as the label does.
  const diagramSize = useRemAsPx(1.125)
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
        gap: '14.24px',
        // Allow the row to shrink within a grid cell so a long label wraps instead of overflowing the column.
        minWidth: 0,
      })}
      // The layout hook reserves the same padding when it counts rows.
      style={{
        // Always reserve the top padding on a column's first row so selecting it doesn't shift the
        // column down and misalign its top from sibling columns.
        paddingTop: selected || isFirstCommand ? SELECTED_ITEM_PADDING_TOP_PX : 0,
        paddingBottom: selected ? SELECTED_ITEM_PADDING_BOTTOM_PX : 0,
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
          maxHeight={diagramSize}
          maxWidth={diagramSize}
        />
      </div>

      <div
        className={css({
          display: 'flex',
          flexDirection: 'column',
          minWidth: 0,
        })}
        style={{ gap: SELECTED_ITEM_GAP_PX }}
      >
        <div
          className={css({
            // Long labels wrap onto as many lines as they need rather than overflowing the column or being cut short.
            // The wrapped lines need more room than 1em, but the extra leading above the first line and below the
            // last is trimmed, so a single-line label stays 1em tall and the row spacing (which the layout budgets
            // in useGestureMenuLayout) is unchanged.
            lineHeight: '1.15em',
            marginBlock: '-0.075em',
            fontSize: '0.95rem',
            // eslint-disable-next-line @pandacss/prefer-token -- white/60 is the white token with an opacity modifier
            color: disabled ? 'gray45' : selected ? 'white' : 'white/60',
            fontWeight: selected ? 600 : 400,
            textShadow:
              selected && !disabled
                ? '0px 0px 24px rgba(255, 255, 255, 0.8), 0px 0px 12px rgba(255, 255, 255, 0.6)'
                : undefined,
          })}
        >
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
