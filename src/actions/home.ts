/* eslint-disable import/prefer-default-export */
import Thunk from '../@types/Thunk'
import { restoreCursorBeforeSearch } from '../actions/restoreCursorBeforeSearch'
import { searchActionCreator as search } from '../actions/search'
import { searchContextsActionCreator as searchContexts } from '../actions/searchContexts'
import { setCursorActionCreator as setCursor } from '../actions/setCursor'
import { toggleAbsoluteContextActionCreator as toggleAbsoluteContext } from '../actions/toggleAbsoluteContext'
import scrollTo from '../device/scrollTo'
import * as selection from '../device/selection'
import isAbsolute from '../util/isAbsolute'

/** Navigates home and resets the scroll position. */
export const homeActionCreator = (): Thunk => (dispatch, getState) => {
  const state = getState()

  if (state.search != null) {
    dispatch(search({ value: null }))
    dispatch(searchContexts({ value: null }))
    dispatch(restoreCursorBeforeSearch)
  } else {
    dispatch(
      isAbsolute(state.rootContext)
        ? // leave the absolute context (Quick Add) for the home context, without the cursor from before it was entered
          toggleAbsoluteContext({ restoreCursor: false })
        : setCursor({ path: null, cursorHistoryClear: true }),
    )
    selection.clear()
  }

  scrollTo('top', 'smooth')
}
