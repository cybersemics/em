import React, { FC, useRef } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { css } from '../../styled-system/css'
import Dispatch from '../@types/Dispatch'
import { Thunk } from '../@types/Thunk'
import { closeDropdownsActionCreator as closeDropdowns } from '../actions/closeDropdowns'
import { closeModalActionCreator as closeModal } from '../actions/closeModal'
import { toggleRedoChooserActionCreator as toggleRedoChooser } from '../actions/toggleRedoChooser'
import { isTouch } from '../browser'
import {
  CONTENT_BOX_PADDING_LEFT,
  CONTENT_BOX_PADDING_RIGHT,
  LongPressState,
  TUTORIAL2_STEP_SUCCESS,
} from '../constants'
import * as selection from '../device/selection'
import { childrenFilterPredicate, filterAllChildren } from '../selectors/getChildren'
import getRootPath from '../selectors/getRootPath'
import getSetting from '../selectors/getSetting'
import isTutorial from '../selectors/isTutorial'
import fastClick from '../util/fastClick'
import head from '../util/head'
import EmptyThoughtspace from './EmptyThoughtspace'
import LayoutTree from './LayoutTree'
import Search from './Search'

/** The main content section of em. */
const Content: FC = () => {
  const dispatch = useDispatch()
  const tutorial = useSelector(isTutorial)
  const tutorialStep = useSelector(state => +(getSetting(state, 'Tutorial Step') || 1))
  /* reduce bottom space during tutorial to try to keep the tutorial in view as much as possible */
  const reduceBottomSpace = isTouch && tutorial && tutorialStep !== TUTORIAL2_STEP_SUCCESS
  const search = useSelector(state => state.search)
  const rootThoughtsLength = useSelector(state => {
    const rootPath = getRootPath(state)
    const children = filterAllChildren(state, head(rootPath), childrenFilterPredicate(state, rootPath))
    return children.length
  })

  // Whether the current press began on a thought. Pressing a thought can move the content before the release, such as
  // when the new cursor is scrolled out from under the Color Picker, and then the browser dispatches the click to the
  // common ancestor of the press and release targets rather than to the thought (#6057).
  const pressedThoughtRef = useRef(false)

  /** Closes modals, dropdowns and the Redo chooser if the click goes all the way through to the content. */
  const clickOnEmptySpace: Thunk = (dispatch: Dispatch, getState) => {
    const state = getState()

    // make sure that the click doesn't occur during a long press (#3120)
    if (state.longPress !== LongPressState.Inactive) return

    // if disableOnFocus is true, the click came from an Editable onFocus event and we should not reset the cursor
    dispatch([
      state.showModal ? closeModal() : null,
      closeDropdowns(),
      state.showRedoChooser ? toggleRedoChooser({ value: false }) : null,
    ])
  }

  return (
    <div
      id='content-wrapper'
      {...fastClick(
        e => {
          // make sure the the actual Content element has been clicked
          // otherwise it will incorrectly be called on mobile due to touch vs click ordering (#1029)
          // A press that began on a thought is not a click on empty space, even if it was released elsewhere.
          if (!selection.isThought(e.target) && !pressedThoughtRef.current) dispatch(clickOnEmptySpace)
        },
        {
          enableHaptics: false,
          // A tap outside a thought dismisses the keyboard by blurring the editable, but the browser keeps a native
          // touch selection alive across the blur, leaving the selection handles and the text context menu on screen
          // after the keyboard is gone (#4833). Collapsing the range on tap down dismisses them before the tap's own
          // blur starts the keyboard animation, so the two teardowns do not overlap and the menu does not flash back.
          // Only a range is collapsed: a caret is dismissed by the blur anyway.
          tapDown: e => {
            pressedThoughtRef.current = selection.isThought(e.target)
            if (!pressedThoughtRef.current) selection.collapse()
          },
        },
      )}
    >
      <div
        id='content'
        className={css({
          position: 'relative',
          transition: 'transform 0 ease-out, margin 0 ease-out',
          boxSizing: 'border-box',
          // limit line width for easier reading
          maxWidth: '60em',
          margin: '0 auto',
          // Each property takes its own ternary rather than being overridden by a conditional spread, because PandaCSS
          // does not extract a value that a later spread in the same css call overrides.
          minHeight: reduceBottomSpace ? 'auto' : '100vh',
          paddingBottom: reduceBottomSpace ? '20px' : undefined,
          // Disallow text selection on the entire tree to prevent selection of scroll zone and other background elements when dragging.
          // This is overriden by the editable recipe to enable text selection on editable thoughts.
          // https://github.com/cybersemics/em/pull/2962
          userSelect: 'none',
          zIndex: 'content',
          '@media (max-width: 960px)': {
            maxWidth: '80%',
          },
          '@media (max-width: 560px)': {
            maxWidth: '50em',
            paddingLeft: '40px',
          },
        })}
        style={{
          // Moved from css({...}) because PandaCSS requires statically analyzable values at build time.
          // Template literals with runtime variables like `80px ${CONTENT_BOX_PADDING_RIGHT}px 153px ${CONTENT_BOX_PADDING_LEFT}px`
          // cannot be determined during static analysis, so PandaCSS doesn't generate the corresponding CSS.
          // Using inline styles ensures these dynamic padding values work correctly at runtime.
          padding: `80px ${CONTENT_BOX_PADDING_RIGHT}px 153px ${CONTENT_BOX_PADDING_LEFT}px`,
        }}
      >
        {search != null ? (
          <Search />
        ) : rootThoughtsLength === 0 ? (
          <EmptyThoughtspace isTutorial={tutorial} />
        ) : (
          <LayoutTree />
        )}
      </div>
    </div>
  )
}

const ContentMemo = React.memo(Content)
ContentMemo.displayName = 'Content'

export default Content
