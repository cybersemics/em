import React, { FC, useCallback, useRef, useState } from 'react'
import { useSelector } from 'react-redux'
import { css, cx } from '../../../styled-system/css'
import { panelCommandRecipe } from '../../../styled-system/recipes'
import Command from '../../@types/Command'
import Icon from '../../@types/IconType'
import { isTouch } from '../../browser'
import { executeCommandWithMulticursor } from '../../commands'
import { ICON_SCALING_FACTOR } from '../../constants'
import useFitText from '../../hooks/useFitText'
import useRemAsPx from '../../hooks/useRemAsPx'
import store from '../../stores/app'
import fastClick from '../../util/fastClick'
import FadeTransition from '../FadeTransition'

// At the default font size, icon-only buttons use 24px icons and labelled buttons use 22px icons.
// Leave room for the name beside an icon in a labelled button.
const MAX_SMALL_ICON_SIZE = 44
const MAX_LABEL_ICON_SIZE = 32

interface PanelCommandProps {
  /** The command to execute when the button is tapped. */
  command: Command
  /** The size of the button. */
  size?: 'small' | 'medium'
}

interface ActiveButtonGlowImageProps {
  isActive: boolean | undefined
}

/** Pre-blurred additive glow that avoids Android corruption from filtered HSL blend layers. */
const ActiveButtonGlowImage: FC<ActiveButtonGlowImageProps> = ({ isActive }) => {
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
          gridArea: 'command',
          margin: -40,
          pointerEvents: 'none',
          backgroundImage: 'url(/img/command-center/active-glow.png)',
          backgroundSize: '100% 100%',
          backgroundRepeat: 'no-repeat',
          mixBlendMode: 'plus-lighter',
        })}
      />
    </FadeTransition>
  )
}

// The original 22px icon sits beside a 14px label. AnimatedIcon multiplies its size by
// ICON_SCALING_FACTOR. At 32px the resulting artwork still fits between the button's vertical padding.
const labelIcon = {
  widthEm: (22 / 14) * ICON_SCALING_FACTOR,
  maxWidthPx: MAX_LABEL_ICON_SIZE * ICON_SCALING_FACTOR,
}

/** Fit the label and its icon together so a larger icon never forces the label to get smaller. */
const PanelCommandLabel: FC<React.PropsWithChildren<{ label: string }>> = ({ label, children }) => {
  const ref = useRef<HTMLDivElement>(null)
  useFitText(ref, {
    text: label,
    maxFontSize: useRemAsPx(0.875, { shrink: false }),
    inlineIcon: children ? labelIcon : undefined,
  })
  return (
    <div
      ref={ref}
      className={css({
        display: 'flex',
        flex: 1,
        alignItems: 'center',
        gap: 'inherit',
        minWidth: 0,
        color: 'fg',
        textAlign: 'left',
        letterSpacing: '-2%',
      })}
    >
      {children}
      <span className={css({ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' })}>{label}</span>
    </div>
  )
}

/** A single button in the Panel Command Grid. */
const PanelCommand: FC<PanelCommandProps> = ({ command, size }) => {
  const [isAnimated, setIsAnimated] = useState(false)

  const { svg, isActive, canExecute } = command
  const isButtonExecutable = useSelector(state => !canExecute || canExecute(state))
  const isButtonActive = useSelector(state => isActive?.(state))
  const iconSize = Math.min(
    useRemAsPx(size === 'medium' ? 1.375 : 1.5, { shrink: false }),
    size === 'medium' ? MAX_LABEL_ICON_SIZE : MAX_SMALL_ICON_SIZE,
  )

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

  const hasLabel = !command.hideTitleInPanels && size === 'medium'
  // AnimatedIcon sets a pixel height. The em limit follows the fitted label, including after a resize.
  const icon = SVG && (
    <SVG
      style={{ justifySelf: 'center', maxHeight: hasLabel ? `${labelIcon.widthEm}em` : undefined }}
      size={iconSize}
      animated={isAnimated}
      animationComplete={() => setIsAnimated(false)}
    />
  )

  return (
    <div
      className={css({
        display: 'grid',
        ...(size === 'medium'
          ? { gridColumn: 'span 2', gridTemplateColumns: '1fr 2fr', gridTemplateAreas: `"command command"` }
          : { gridColumn: 'span 1', gridTemplateColumns: 'auto', gridTemplateAreas: `"command"` }),
      })}
    >
      <ActiveButtonGlowImage isActive={isButtonActive} />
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
        {hasLabel ? <PanelCommandLabel label={command.label}>{icon}</PanelCommandLabel> : icon}
      </div>
    </div>
  )
}

export default PanelCommand
