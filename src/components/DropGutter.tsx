import _ from 'lodash'
import pluralize from 'pluralize'
import { FC, useEffect } from 'react'
import { DropTargetMonitor, useDrop } from 'react-dnd'
import { NativeTypes } from 'react-dnd-html5-backend'
import { useSelector } from 'react-redux'
import { css } from '../../styled-system/css'
import DragAndDropType from '../@types/DragAndDropType'
import DragThoughtItem from '../@types/DragThoughtItem'
import DragThoughtZone from '../@types/DragThoughtZone'
import State from '../@types/State'
import { alertActionCreator as alert } from '../actions/alert'
import { archiveThoughtActionCreator as archiveThought } from '../actions/archiveThought'
import { longPressActionCreator as longPress } from '../actions/longPress'
import { setIsMulticursorExecutingActionCreator as setIsMulticursorExecuting } from '../actions/setIsMulticursorExecuting'
import { toggleAttributeActionCreator as toggleAttribute } from '../actions/toggleAttribute'
import { AlertText, AlertType, DELETE_VIBRATE_DURATION, LongPressState } from '../constants'
import deleteThoughtAlertText from '../selectors/deleteThoughtAlertText'
import findDescendant from '../selectors/findDescendant'
import getThoughtById from '../selectors/getThoughtById'
import subthoughtsAlertText from '../selectors/subthoughtsAlertText'
import store from '../stores/app'
import dndRef from '../util/dndRef'
import ellipsize from '../util/ellipsize'
import haptics from '../util/haptics'
import head from '../util/head'
import readOnlyAlertText from '../util/readOnlyAlertText'

/** Archives the thoughts on drop, except those that are read-only, or removes them from favorites if they were dragged from there. */
const drop = (state: State, draggedItems: DragThoughtItem[]) => {
  const isFavorites = draggedItems[0].zone === DragThoughtZone.Favorites
  // canDrag only checks the thought that is dragged, so the rest of a multiselect can include read-only thoughts. They cannot be archived, but they can be removed from favorites.
  const [readOnly, items] = _.partition(
    draggedItems,
    ({ simplePath }) => !isFavorites && !!findDescendant(state, head(simplePath), '=readonly'),
  )
  const thoughts = pluralize('thought', items.length, true)
  const label = isFavorites ? `Removed ${thoughts} from favorites` : `Archived ${thoughts}`

  // Set multicursor executing to true if there are multiple thoughts being dropped
  if (items.length > 1) {
    store.dispatch(setIsMulticursorExecuting({ value: true, undoLabel: label }))
  }

  items.forEach(({ simplePath, path, zone }) => {
    const value = getThoughtById(state, head(simplePath))?.value
    if (value === undefined) {
      console.warn(`Missing thought for path ${simplePath}. Aborting deleteDrop.`)
      return
    }

    if (zone === DragThoughtZone.Favorites) {
      haptics.light()
      store.dispatch([
        toggleAttribute({ path: simplePath, values: ['=favorite', 'true'] }),
        alert(`Removed ${ellipsize(value)} from favorites`),
      ])
    } else if (zone === DragThoughtZone.Thoughts) {
      haptics.vibrate(DELETE_VIBRATE_DURATION)
      store.dispatch(archiveThought({ path }))
    } else {
      console.error(`Unsupported DragThoughtZone: ${zone}`)
    }
  })

  // Clear isMulticursorExecuting after all operations are complete if it was set
  if (items.length > 1) {
    store.dispatch(setIsMulticursorExecuting({ value: false }))
  }

  // archiveThought permanently deletes a thought that is already archived, an empty thought, or a divider, so do not call the thoughts archived if none of them exist anymore.
  const stateNew = store.getState()
  const isDeleted = !isFavorites && !items.some(({ simplePath }) => getThoughtById(stateNew, head(simplePath)))

  const subthoughts = isFavorites
    ? ''
    : subthoughtsAlertText(
        state,
        items.map(({ simplePath }) => head(simplePath)),
      )
  const isEmptyThought = items.length === 1 && getThoughtById(state, head(items[0].simplePath))?.value === ''
  const affectedText =
    items.length === 0
      ? null
      : !isFavorites && items.length === 1 && (!isDeleted || isEmptyThought)
        ? deleteThoughtAlertText(state, items[0].simplePath, { archive: !isDeleted })
        : isDeleted
          ? `Deleted ${thoughts}${subthoughts}.`
          : `${label}${subthoughts}${subthoughts ? '.' : ''}`
  const readOnlyText =
    readOnly.length > 0
      ? readOnlyAlertText(
          readOnly.map(({ simplePath }) => getThoughtById(state, head(simplePath))?.value ?? ''),
          'archived',
        )
      : null

  store.dispatch([
    longPress({ value: LongPressState.Inactive }),
    // Always alert, since the hover alert does not clear on its own. This overrides the alerts of the individual thoughts.
    // The text for archived thoughts ends in a period only when it counts subthoughts.
    alert(
      affectedText && readOnlyText
        ? `${affectedText.replace(/\.$/, '')}. ${readOnlyText}`
        : affectedText || readOnlyText,
    ),
  ])
}

/** Generates the alert shown on hover, which tells the user what will happen if the thoughts are dropped on the gutter. */
const hoverMessage = (state: State, zone: DragThoughtZone | null) => {
  if (state.draggingThoughts.length === 0) return ''

  const isArchive = zone === DragThoughtZone.Thoughts
  // Leave out the read-only thoughts, which will not be archived on drop.
  const thoughts = isArchive
    ? state.draggingThoughts.filter(simplePath => !findDescendant(state, head(simplePath), '=readonly'))
    : state.draggingThoughts
  const length = thoughts.length
  if (length === 0) {
    return readOnlyAlertText(
      state.draggingThoughts.map(simplePath => getThoughtById(state, head(simplePath))?.value ?? ''),
      'archived',
    )
  }

  const action = isArchive ? 'archive' : 'remove'
  const suffix = zone === DragThoughtZone.Favorites ? ' from favorites' : ''

  if (length === 1) {
    const value = getThoughtById(state, head(thoughts[0]))?.value
    if (value === undefined) return ''
    const label = isArchive ? `"${ellipsize(value) || 'Empty thought'}"` : value ? ellipsize(value) : 'empty thought'
    return `Drop to ${action} ${label}${suffix}`
  }

  return `Drop to ${action} ${length} thoughts${suffix}`
}

/** Creates the props for drop. */
const dropCollect = (monitor: DropTargetMonitor) => {
  const items = monitor.getItem() as DragThoughtItem[] | null

  return {
    isDragInProgress: !!items,
    zone: items?.[0]?.zone || null,
    isHovering: monitor.isOver({ shallow: true }),
  }
}

/** An invisible panel at the right edge of the screen during drag-and-drop that allows for quick archive. */
const DropGutter: FC = () => {
  const [{ isHovering, zone }, dropTarget] = useDrop({
    accept: [DragAndDropType.Thought, NativeTypes.FILE],
    // item is undefined for some reason, so we need to get it from thn monitor
    drop: (_, monitor) => {
      const items = monitor.getItem() as DragThoughtItem[]
      drop(store.getState(), items)
    },
    collect: dropCollect,
  })

  /** Show an alert on hover that notifies the user what will happen if the thought is dropped on the icon. */
  const hover = (isHovering: boolean, zone: DragThoughtZone | null) => {
    const state = store.getState()

    if (isHovering || state.alert?.alertType === AlertType.DeleteDropHint) {
      const message = isHovering
        ? hoverMessage(state, zone)
        : zone === DragThoughtZone.Thoughts
          ? AlertText.DragAndDrop
          : AlertText.ReorderFavorites

      store.dispatch(
        alert(message, {
          alertType: isHovering ? AlertType.DeleteDropHint : AlertType.DragAndDropHint,
          clearDelay: null,
          userCanDismiss: false,
        }),
      )
    }
  }

  useEffect(
    () => {
      if (isHovering) {
        haptics.medium()
      }
      hover(isHovering, zone)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isHovering],
  )

  return (
    <div className={css({ position: 'fixed', right: 0, top: 0, bottom: 0, zIndex: 'popup' })}>
      <div
        ref={dndRef(dropTarget)}
        data-testid='drop-gutter'
        className={css({
          zIndex: 'stack',
          height: '100%',
          width: '2em',
        })}
      ></div>
    </div>
  )
}

/** Shows the DropGutter when dragging. */
const QuickDropController: FC = () => {
  const dragInProgress = useSelector(state => state.longPress === LongPressState.DragInProgress)

  return dragInProgress ? <DropGutter /> : null
}

export default QuickDropController
