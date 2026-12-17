import _ from 'lodash'
import pluralize from 'pluralize'
import { FC, useCallback, useEffect, useRef } from 'react'
import { Sheet, SheetRef } from 'react-modal-sheet'
import { useDispatch, useSelector } from 'react-redux'
import { css } from '../../../styled-system/css'
import { token } from '../../../styled-system/tokens'
import { clearMulticursorsActionCreator as clearMulticursors } from '../../actions/clearMulticursors'
import { toggleDropdownActionCreator as toggleDropdown } from '../../actions/toggleDropdown'
import { isTouch } from '../../browser'
import categorize from '../../commands/categorize'
import copyCursorCommand from '../../commands/copyCursor'
import deleteCommand from '../../commands/delete'
import favorite from '../../commands/favorite'
import indent from '../../commands/indent'
import note from '../../commands/note'
import outdent from '../../commands/outdent'
import swapParent from '../../commands/swapParent'
import uncategorize from '../../commands/uncategorize'
import useSheetTransforms from '../../hooks/useSheetTransforms'
import isTutorial from '../../selectors/isTutorial'
import durations from '../../util/durations'
import fastClick from '../../util/fastClick'
import sheetEasing from '../../util/sheetEasing'
import SheetBlur from '../SheetBlur'
import SheetFalloff from '../SheetFalloff'
import PanelCommand from './PanelCommand'
import PanelCommandGroup from './PanelCommandGroup'

/**
 * A custom hook that returns the last non-zero number of multicursors.
 * This is used to avoid showing the MultiselectMessage changing as the Command Center is closed.
 */
const useNonzeroNumMulticursors = () => {
  const numMulticursors = useSelector(state => Object.keys(state.multicursors).length)
  const lastNumMulticursorsRef = useRef(numMulticursors)

  // update ref if numMulticursors is not zero
  if (numMulticursors !== 0) {
    lastNumMulticursorsRef.current = numMulticursors
  }

  return lastNumMulticursorsRef.current
}

/** Shows a message with the number of thoughts selected, and a cancel button to deselect all. */
const MultiselectMessage: FC = () => {
  const displayNumMulticursors = useNonzeroNumMulticursors()
  return (
    <div>
      <span
        className={css({
          color: 'fg',
          fontWeight: 700,
          letterSpacing: '-0.011em',
          opacity: 0.6,
          fontSize: '1.3em',
        })}
      >
        {displayNumMulticursors} {pluralize('thought', displayNumMulticursors, false)} selected
      </span>
    </div>
  )
}

/**
 * A panel that displays the Command Center.
 */
const CommandCenter = () => {
  const dispatch = useDispatch()
  const showCommandCenter = useSelector(state => state.showCommandCenter)
  const showSidebar = useSelector(state => state.showSidebar)
  const isTutorialOn = useSelector(isTutorial)
  const sheetRef = useRef<SheetRef>(null)
  const { height, opacity, blurHeight } = useSheetTransforms(sheetRef)

  /** Prevent native page scroll when dragging the sheet. The page body is scrollable, and without this the browser scrolls the body on touchmove, stealing touch from the sheet's drag handler. React touch handlers are passive so we need a non-passive listener via addEventListener. */
  const preventTouchMoveRef = useCallback((el: HTMLDivElement | null) => {
    if (!el) return
    /** Prevent native page scroll on touchmove. */
    const handler: EventListenerOrEventListenerObject = e => e.preventDefault()
    el.addEventListener('touchmove', handler, { passive: false })
  }, [])

  const onClose = useCallback(() => {
    dispatch([toggleDropdown({ dropDownType: 'commandCenter', value: false }), clearMulticursors()])
  }, [dispatch])

  useEffect(() => {
    if (isTouch && showCommandCenter && showSidebar) onClose()
  }, [onClose, showCommandCenter, showSidebar])

  const isOpen = showCommandCenter && !showSidebar

  if (isTouch && !isTutorialOn) {
    return (
      <>
        {isOpen && <SheetBlur height={blurHeight} />}
        <Sheet
          data-testid='command-center-panel'
          ref={sheetRef}
          isOpen={isOpen}
          onClose={onClose}
          detent='content'
          unstyled
          tweenConfig={{
            duration: durations.get('commandCenter') / 1000,
            ease: isOpen ? sheetEasing.open : sheetEasing.close,
          }}
          style={{
            /** Override default Sheet zIndex. */
            zIndex: token('zIndex.commandCenter'),
          }}
          /** Fixes sheet shifting up on ios when it opens. */
          disableScrollLocking
          /** Lifts the sheet above the keyboard only while it is open. On Chromium the lift tracks the live keyboard inset, so a keyboard that rises while the sheet is closing (e.g. after Note) would grow the sheet back up into view mid-tween. */
          avoidKeyboard={isOpen}
        >
          <SheetFalloff height={height} opacity={opacity} />
          <Sheet.Container
            ref={preventTouchMoveRef}
            data-testid='command-menu-panel'
            className={css({
              backgroundColor: 'transparent',
              overflow: 'visible',
              boxShadow: 'none',
            })}
            style={{
              // override default Sheet.Container styles
              maxHeight: '70%',
              zIndex: 'auto',
            }}
          >
            <Sheet.Content
              className={css({
                overflow: 'visible',
              })}
            >
              <div
                className={css({
                  display: 'flex',
                  flexDirection: 'column',
                  margin: '0 1.333rem calc(1.333rem + env(safe-area-inset-bottom)) 1.333rem',
                  gap: '0.889rem',
                })}
              >
                <div
                  className={css({
                    display: 'flex',
                    alignItems: 'flex-end',
                    justifyContent: 'space-between',
                  })}
                >
                  <MultiselectMessage />
                  <button
                    {...fastClick(onClose)}
                    data-testid='command-center-done'
                    className={css({
                      all: 'unset',
                      fontSize: '0.85em',
                      fontWeight: 500,
                      letterSpacing: '-0.011em',
                      color: 'fg',
                      opacity: 0.5,
                      borderRadius: 46,
                      cursor: 'pointer',
                      padding: '8px 16px',
                      background: 'commandCenterDoneButton',
                    })}
                  >
                    Done
                  </button>
                </div>
                <div
                  className={css({
                    display: 'grid',
                    gridTemplateColumns: 'repeat(4, 1fr)',
                    gridTemplateRows: 'auto',
                    gridAutoFlow: 'row',
                    gap: '0.622rem',
                    gridRowGap: '0.889rem',
                  })}
                >
                  <PanelCommand command={{ ...copyCursorCommand, label: 'Copy' }} size='small' />
                  <PanelCommand command={note} size='small' />
                  <PanelCommand command={{ ...favorite, label: 'Favorite' }} size='small' />
                  <PanelCommand command={deleteCommand} size='small' />
                  <PanelCommandGroup commandSize='small' commandCount={2}>
                    <PanelCommand command={{ ...outdent, label: '' }} size='small' />
                    <PanelCommand command={{ ...indent, label: '' }} size='small' />
                  </PanelCommandGroup>
                  <PanelCommand command={swapParent} size='medium' />
                  <PanelCommand command={categorize} size='medium' />
                  <PanelCommand command={uncategorize} size='medium' />
                </div>
              </div>
            </Sheet.Content>
          </Sheet.Container>
        </Sheet>
      </>
    )
  }
}

export default CommandCenter
