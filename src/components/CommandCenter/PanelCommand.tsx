import React, { FC, useCallback, useRef, useState } from 'react'
import { useSelector } from 'react-redux'
import { css, cx } from '../../../styled-system/css'
import { panelCommandRecipe } from '../../../styled-system/recipes'
import Command from '../../@types/Command'
import Icon from '../../@types/IconType'
import { isTouch } from '../../browser'
import { executeCommandWithMulticursor } from '../../commands'
import store from '../../stores/app'
import fastClick from '../../util/fastClick'
import FadeTransition from '../FadeTransition'
import LightGroup from '../liminal/LightGroup'
import RadialLight from '../liminal/RadialLight'

interface PanelCommandProps {
  /** The command to execute when the button is tapped. */
  command: Command
  /** The size of the button. */
  size?: 'small' | 'medium'
}

/** The light behind the button of a command that is active. It adds to the glow of the Command Center. */
const ActiveButtonGlow: FC<{ isActive: boolean | undefined }> = ({ isActive }) => {
  const nodeRef = useRef<HTMLDivElement>(null)
  return (
    <FadeTransition
      type='activeButtonGlow'
      in={isActive}
      unmountOnExit
      nodeRef={nodeRef}
      /**
       * When `in={true}` on mount, we need appear={true} to trigger the enter transition.
       * We need the enter transition, because the opacity is set inside the transition styles.
       **/
      appear
    >
      <div
        ref={nodeRef}
        className={css({
          position: 'relative',
          gridArea: 'command',
          margin: -40,
          pointerEvents: 'none',
        })}
      >
        {/* Large enough for every light to fade out completely before the edge. */}
        <LightGroup additive strength={0.33} className={css({ inset: '-20%' })}>
          <RadialLight x='50%' y='31.76%' rx='47.73%' ry='23.55%' color='rgb(136, 174, 246)' peak={0.342} />
          <RadialLight x='50%' y='41.17%' rx='38.85%' ry='20.92%' color='rgb(129, 136, 252)' peak={0.881} />
          <RadialLight x='50%' y='43.68%' rx='42.53%' ry='36.39%' color='rgb(38, 75, 59)' peak={0.564} />
          <RadialLight x='50%' y='57.05%' rx='41.55%' ry='28.41%' color='rgb(95, 86, 205)' peak={0.782} />
          <RadialLight x='50%' y='52.11%' rx='38.26%' ry='28.89%' color='rgb(82, 96, 160)' peak={0.917} />
          <RadialLight x='50%' y='65.06%' rx='49.11%' ry='30.58%' color='rgb(39, 11, 108)' peak={0.47} />
        </LightGroup>
      </div>
    </FadeTransition>
  )
}

/** A single button in the Panel Command Grid. */
const PanelCommand: FC<PanelCommandProps> = ({ command, size }) => {
  const [isAnimated, setIsAnimated] = useState(false)

  const { svg, isActive, canExecute } = command
  const isButtonExecutable = useSelector(state => !canExecute || canExecute(state))
  const isButtonActive = useSelector(state => isActive?.(state))

  /** Handles the onClick event. Executes the command when tapped. */
  const handleTap = useCallback(
    (e: React.MouseEvent | React.TouchEvent) => {
      if (isButtonExecutable) {
        executeCommandWithMulticursor(command, { store, type: 'commandCenter', event: e })
        setIsAnimated(true)
        // prevent Editable blur
        if (isTouch) {
          e.preventDefault()
        }
      }
    },
    [command, isButtonExecutable],
  )

  let SVG: React.FC<Icon> | null = null
  if (svg) {
    SVG = svg as React.FC<Icon>
  }

  return (
    <div
      className={css({
        display: 'grid',
        ...(size === 'medium'
          ? { gridColumn: 'span 2', gridTemplateColumns: '1fr 2fr', gridTemplateAreas: `"command command"` }
          : { gridColumn: 'span 1', gridTemplateColumns: 'auto', gridTemplateAreas: `"command"` }),
      })}
    >
      <ActiveButtonGlow isActive={isButtonActive} />
      <div
        aria-label={command.label}
        className={cx(
          panelCommandRecipe({
            isButtonExecutable,
          }),
          css({ gridArea: 'command' }),
        )}
        {...fastClick(handleTap)}
      >
        {SVG && (
          <SVG
            style={{ justifySelf: 'center' }}
            size={size === 'small' ? 24 : size === 'medium' ? 22 : 24}
            animated={isAnimated}
            animationComplete={() => setIsAnimated(false)}
          />
        )}
        {!command.hideTitleInPanels && size === 'medium' && (
          <div
            className={css({
              fontSize: '14px',
              color: 'fg',
              textAlign: 'left',
              letterSpacing: '-2%',
            })}
          >
            {command.label}
          </div>
        )}
      </div>
    </div>
  )
}

export default PanelCommand
