import { useInView } from 'motion/react'
import { FC, RefObject, useEffect, useRef, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { css } from '../../styled-system/css'
import { token } from '../../styled-system/tokens'
import Command from '../@types/Command'
import State from '../@types/State'
import { commandUniverseNavigateActionCreator as commandUniverseNavigate } from '../actions/commandUniverseNavigate'
import { isTouch } from '../browser'
import { gestureString } from '../commands'
import useRemAsPx from '../hooks/useRemAsPx'
import GestureDiagram from './GestureDiagram'
import HighlightedText from './HighlightedText'
import CircleEllipsisIcon from './icons/CircleEllipsisIcon'
import SettingsIcon from './icons/SettingsIcon'

const GESTURE_GRADIENT = {
  from: token('colors.gestureDiagramGradientStart'),
  to: token('colors.gestureDiagramGradientEnd'),
}

/** Returns true if the command can be executed in the current state. */
const isExecutable = (state: State, command: Command) =>
  (!command.canExecute || command.canExecute(state)) &&
  (command.allowExecuteFromModal || !state.showModal || !state.showCommandUniverse)

interface CommandUniverseGridItemProps {
  command: Command
  /** Search text that will be highlighted within the matched command title. */
  search?: string
  /** The inner dialog scroller used to decide when this cell's gesture is near view. */
  scrollRootRef: RefObject<HTMLDivElement | null>
  /** The page root that the zoom origin is measured against. */
  pageRef: RefObject<HTMLDivElement | null>
}

/** Renders a single command as a cell in CommandUniverseGrid. */
const CommandUniverseGridItem: FC<CommandUniverseGridItemProps> = ({
  command,
  search = '',
  scrollRootRef,
  pageRef,
}) => {
  const dispatch = useDispatch()
  const gestureBoxRef = useRef<HTMLDivElement>(null)
  const [showGesture, setShowGesture] = useState(false)
  const isActive = useSelector(state => command.isActive?.(state))
  const disabled = useSelector(state => !isExecutable(state, command))
  const label = command.labelInverse && isActive ? command.labelInverse : command.label
  const description = useSelector(state => {
    const descriptionStringOrFunction = (isActive && command.descriptionInverse) || command.description
    return typeof descriptionStringOrFunction === 'function'
      ? descriptionStringOrFunction(state)
      : descriptionStringOrFunction
  })

  const Icon = command.svg ?? SettingsIcon
  const iconSize = useRemAsPx(1.25)

  const isNearViewport = useInView(gestureBoxRef, { root: scrollRootRef, margin: '180px 0px', once: false })
  useEffect(() => {
    const page = gestureBoxRef.current?.closest('[data-entry-id]')
    // Retain rendered diagrams while the grid is hidden or zooming so Back has a complete surface to animate.
    if (!isNearViewport && (page?.getAttribute('aria-hidden') === 'true' || page?.hasAttribute('inert'))) return
    setShowGesture(isNearViewport)
  }, [isNearViewport])

  return (
    <tr>
      <td className={css({ display: 'block', height: '100%' })}>
        <button
          type='button'
          aria-label={label}
          onClick={event => {
            if (!pageRef.current) throw new Error('Command Universe page root is missing.')
            const cell = event.currentTarget.getBoundingClientRect()
            const page = pageRef.current.getBoundingClientRect()
            dispatch(
              commandUniverseNavigate(
                'detail',
                { command },
                {
                  origin: {
                    x: (cell.x + cell.width / 2 - page.x) / page.width,
                    y: (cell.y + cell.height / 2 - page.y) / page.height,
                  },
                },
              ),
            )
          }}
          className={css({
            position: 'relative',
            cursor: 'pointer',
            width: '100%',
            height: '100%',
            background: 'transparent',
            border: 'none',
            padding: 0,
            color: 'inherit',
            font: 'inherit',
            _focusVisible: { outline: '2px solid {colors.fg}', outlineOffset: '2px' },
            textAlign: 'left',
            borderRadius: '8px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8.528px',
            justifyContent: 'flex-start',
            alignItems: 'flex-start',
            marginInline: '3.2px',
          })}
        >
          {/* Detail-page affordance. Command execution availability only affects the icon and text styling. */}
          <div
            aria-hidden
            className={css({
              position: 'absolute',
              top: '8px',
              right: '8px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              pointerEvents: 'none',
              zIndex: 1,
            })}
          >
            <CircleEllipsisIcon size={iconSize} fill={token(disabled ? 'colors.gray50' : 'colors.fg')} />
          </div>

          {/* Gesture diagram container. */}
          {isTouch ? (
            <div
              className={css({
                boxSizing: 'border-box',
                minWidth: 0,
                width: '100%',
                textAlign: 'center',
              })}
            >
              <div
                ref={gestureBoxRef}
                className={css({
                  width: '100%',
                  aspectRatio: '1 / 1',
                  // 130px at the default font size; grows with the text up to 180px so it stays in proportion with the title.
                  maxWidth: 'min(8.125rem, 180px)',
                  margin: '0 auto',
                })}
              >
                {showGesture && (
                  <GestureDiagram
                    path={gestureString(command)}
                    display='block'
                    size={150}
                    arrowSize={1}
                    strokeWidth={12}
                    arrowhead='outlined-wide'
                    cornerRadius={12}
                    rounded={command.rounded}
                    gradient={GESTURE_GRADIENT}
                    glow={false}
                    // Fill the box, rather than stopping at the size the diagram is drawn at.
                    style={{ width: '100%' }}
                  />
                )}
              </div>
            </div>
          ) : null}

          <div
            className={css({
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-start',
              gap: '0.25em',
              flexWrap: 'wrap',
              fontWeight: 'normal',
              width: '100%',
            })}
          >
            {/* Command icon inline with the title. */}
            <div
              className={css({
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'flex-start',
                width: '100%',
                gap: '12px',
              })}
            >
              {/* `flex: none` overrides iconRecipe's `flex: 1` default so width/height set the size. */}
              {/* The icon is read with the command's title, so it grows with the font size as the title does. */}
              <div
                className={css({ flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' })}
                style={{ width: iconSize, height: iconSize }}
              >
                <Icon
                  className={css({ flex: 'none' })}
                  size={iconSize}
                  fill={token(disabled ? 'colors.gray50' : 'colors.fg')}
                />
              </div>
              <b
                className={css({
                  minWidth: '4em',
                  whiteSpace: 'normal',
                  overflowWrap: 'break-word',
                  color: disabled ? 'gray45' : 'fg',
                  fontSize: '0.795rem',
                  fontWeight: 500,
                  lineHeight: 1.35,
                })}
              >
                <HighlightedText value={label} match={search} disabled={disabled} />
              </b>
            </div>

            <p
              className={css({
                color: 'fgOverlay75',
                marginTop: '0.267rem',
                marginBottom: '0.267rem',
                fontSize: '0.75rem',
                opacity: 0.8,
                marginLeft: '-3.2px',
                lineHeight: 1.3,
              })}
            >
              {description}
            </p>
          </div>
        </button>
      </td>
    </tr>
  )
}

export default CommandUniverseGridItem
