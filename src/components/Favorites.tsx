import _ from 'lodash'
import { useEffect, useRef, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { css, cx } from '../../styled-system/css'
import { dropHoverRecipe } from '../../styled-system/recipes'
import { token } from '../../styled-system/tokens'
import DragThoughtZone from '../@types/DragThoughtZone'
import SimplePath from '../@types/SimplePath'
import { toggleUserSettingActionCreator as toggleUserSetting } from '../actions/toggleUserSetting'
import { isTouch } from '../browser'
import { Settings } from '../constants'
import useDragAndDropFavorites from '../hooks/useDragDropFavorites'
import useDragHold from '../hooks/useDragHold'
import useRemAsPx from '../hooks/useRemAsPx'
import { getLexeme } from '../selectors/getLexeme'
import getThoughtById from '../selectors/getThoughtById'
import getUserSetting from '../selectors/getUserSetting'
import thoughtToPath from '../selectors/thoughtToPath'
import dndRef from '../util/dndRef'
import fastClick from '../util/fastClick'
import head from '../util/head'
import isRoot from '../util/isRoot'
import nonNull from '../util/nonNull'
import Checkbox from './Checkbox'
import SlideTransition from './SlideTransition'
import ThoughtLink from './ThoughtLink'
import FavoritesIcon from './icons/FavoritesIcon'

/**
 * Drag and Drop Favorites component.
 */
const DragAndDropFavorite = ({
  disableDragAndDrop,
  hideContext,
  simplePath,
}: {
  hideContext?: boolean
  disableDragAndDrop?: boolean
  simplePath: SimplePath
}) => {
  const { dragSource, dropTarget, isDragging, isHovering } = useDragAndDropFavorites({
    disableDragAndDrop,
    simplePath,
    path: simplePath,
  })
  const [longPressed, setLongPressed] = useState(false)
  const dragHoldResult = useDragHold({ simplePath, sourceZone: DragThoughtZone.Favorites })

  // Mark the row once the press becomes a hold, so the drawer can consume the release click after the hold state has cleared.
  useEffect(() => {
    if (dragHoldResult.isPressed) setLongPressed(true)
  }, [dragHoldResult.isPressed])
  // Link stops mousedown from propagating, so the row starts a desktop hold in capture.
  const { onMouseDown: startLongPress, ...dragHoldProps } = dragHoldResult.props

  /** Clears the mark on the next press. On touch, the release's compatibility mousedown still belongs to the hold. */
  const resetLongPressed = () => setLongPressed(false)

  return (
    // Set display:flow-root to create a new block formatting context so the drop target fully wraps its contents.
    // Otherwise the context-breadcrumbs margin-top will leak out and create a dead zone where the favorite cannot be dropped.
    // Note: overflow:auto also creates a BFC but causes a scrollbar on empty thoughts (#3817). overflow:hidden clips content.
    <div
      {...dragHoldProps}
      onTouchStartCapture={isTouch ? resetLongPressed : undefined}
      onMouseDownCapture={
        isTouch
          ? undefined
          : e => {
              resetLongPressed()
              startLongPress?.(e)
            }
      }
      data-favorite-long-pressed={longPressed ? '' : undefined}
      className={css({ display: 'flow-root' })}
      data-testid='drag-and-drop-favorite'
      ref={dndRef(node => dragSource(dropTarget(node)))}
    >
      {!disableDragAndDrop && isHovering && (
        <span
          className={cx(
            dropHoverRecipe(),
            css({
              backgroundColor: 'highlight',
              marginLeft: 0,
              marginTop: '-0.4em',
            }),
          )}
        />
      )}
      <ThoughtLink
        hideContext={hideContext}
        path={simplePath}
        styleLink={{
          ...(!disableDragAndDrop &&
            (isDragging || dragHoldResult.isPressed
              ? {
                  color: token('colors.highlight'),
                  fontWeight: 'bold',
                }
              : undefined)),
        }}
      />
    </div>
  )
}

/** Drop target for end of the favorites list. */
const DropEnd = ({ disableDragAndDrop }: { disableDragAndDrop?: boolean }) => {
  const { dropTarget, isHovering } = useDragAndDropFavorites({
    disableDragAndDrop,
  })

  return (
    <div className={css({ height: '4em' })} ref={dndRef(dropTarget)}>
      <span
        className={cx(
          dropHoverRecipe(),
          css({
            marginLeft: 0,
            marginTop: 0,
            background: isHovering ? 'highlight2' : undefined,
          }),
        )}
      />
    </div>
  )
}

/** Favorites Options toggle link and list of options. */
const FavoritesOptions = ({
  setShowOptions,
  showOptions,
}: {
  setShowOptions: (value: boolean) => void
  showOptions?: boolean
}) => {
  const dispatch = useDispatch()
  const hideContexts = useSelector(getUserSetting(Settings.favoritesHideContexts))
  const formRef = useRef<HTMLFormElement>(null)

  return (
    <div className={css({ marginBottom: '0.5em', marginLeft: 2 })}>
      {/* Show Options toggle */}
      {/* Horizontal spacing is fixed, so that a larger font size leaves the width of the sidebar to the text. */}
      <div className={css({ marginLeft: '16px' })}>
        <span
          {...fastClick(() => setShowOptions(!showOptions))}
          className={css({
            color: 'fgOverlay30',
            cursor: 'pointer',
            fontSize: '0.7em',
            fontWeight: 'bold',
            position: 'relative',
          })}
        >
          <span
            className={css({
              display: 'inline-block',
              transform: showOptions ? `rotate(90deg)` : `rotate(0deg)`,
              transition: `transform {durations.veryFast} ease-out`,
              // avoid position:absolute to trivially achieve correct vertical alignment with text
              marginLeft: '-1em',
            })}
          >
            ▸
          </span>{' '}
          <span>OPTIONS</span>
        </span>
      </div>

      <div className={css({ overflow: 'hidden' })}>
        <SlideTransition duration='veryFast' in={showOptions} nodeRef={formRef} from='down' unmountOnExit>
          <form
            ref={formRef}
            className={css({
              fontSize: 'sm',
              backgroundColor: 'fgOverlay30',
              mixBlendMode: 'overlay',
              borderRadius: '0.5em',
              // 12.8px is 1em at the form's 80% font size, at the default font size.
              padding: '1em 12.8px',
            })}
          >
            <Checkbox
              checked={!hideContexts}
              title='Show full contexts'
              onChange={() => {
                dispatch(toggleUserSetting({ key: Settings.favoritesHideContexts }))
              }}
            />
          </form>
        </SlideTransition>
      </div>
    </div>
  )
}

/** Favorites list. */
const Favorites = ({ disableDragAndDrop }: { disableDragAndDrop?: boolean }) => {
  const [showOptions, setShowOptions] = useState(false)

  const simplePaths = useSelector(state => {
    return (getLexeme(state, '=favorite')?.contexts || [])
      .map(id => {
        const thought = getThoughtById(state, id)
        // The Lexeme is keyed by the normalized value, so it also lists formatted values such as <b>=favorite</b>, which
        // are normal thoughts rather than attributes.
        if (thought?.value !== '=favorite') return null
        const path = thoughtToPath(state, thought.parentId)
        // A =favorite moved directly under the root, e.g. by outdent, would otherwise list the root by its id.
        return isRoot(path) ? null : path
      })
      .filter(nonNull)
  }, _.isEqual)

  const hideContexts = useSelector(getUserSetting(Settings.favoritesHideContexts))
  // Sized with the sentence it sits in.
  const iconSize = useRemAsPx(1.125)

  return (
    <div className='favorites' data-testid='favorites'>
      <div>
        <FavoritesOptions setShowOptions={setShowOptions} showOptions={showOptions} />
        {simplePaths.length > 0 ? (
          <div className={css({ marginTop: '1em' })}>
            {simplePaths.map(simplePath => (
              <DragAndDropFavorite
                key={head(simplePath)}
                simplePath={simplePath}
                disableDragAndDrop={disableDragAndDrop}
                hideContext={hideContexts}
              />
            ))}
          </div>
        ) : (
          <div className={css({ marginTop: '1em', maxWidth: 450 })}>
            To add a thought to your favorites list, set the cursor on a thought and tap{' '}
            <FavoritesIcon size={iconSize} className={css({ verticalAlign: 'text-bottom' })} /> in the toolbar.
          </div>
        )}
        <DropEnd disableDragAndDrop={disableDragAndDrop} />
      </div>
    </div>
  )
}

export default Favorites
