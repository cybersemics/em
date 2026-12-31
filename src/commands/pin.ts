import pluralize from 'pluralize'
import Command from '../@types/Command'
import { alertActionCreator as alert } from '../actions/alert'
import { pinActionCreator as pin } from '../actions/pin'
import PinIcon from '../components/icons/PinIcon'
import getRootPath from '../selectors/getRootPath'
import hasMulticursor from '../selectors/hasMulticursor'
import isPinned from '../selectors/isPinned'
import selectedPaths from '../selectors/selectedPaths'
import simplifyPath from '../selectors/simplifyPath'
import thoughtCursor from '../selectors/thoughtCursor'
import head from '../util/head'

const pinCommand = {
  id: 'pin',
  label: 'Pin' as const,
  systemMenu: 'View',
  labelInverse: 'Unpin',
  description: 'Pins open a thought so its subthoughts are always visible.',
  descriptionInverse: 'Unpins a thought so its subthoughts are automatically hidden.',
  keyboard: { key: 'p', meta: true, alt: true },
  gesture: 'ud',
  svg: PinIcon,
  canExecute: state => {
    return !!state.cursor || hasMulticursor(state)
  },
  multicursor: {
    toggle: true,
    onComplete(filteredCursors, dispatch, getState) {
      const state = getState()
      // toggle guarantees that every thought was toggled in the same direction, so the first one is representative
      const pinned = isPinned(state, head(simplifyPath(state, filteredCursors[0])))
      dispatch(alert(`${pinned ? 'Pinned' : 'Unpinned'} ${pluralize('thought', filteredCursors.length, true)}.`))
    },
  },
  exec: (dispatch, getState, e, { type }) => {
    const state = getState()
    const cursor = thoughtCursor(state)
    if (!cursor) return

    // if the user used the keyboard to activate the command, show an alert describing the sort direction
    // since the user won't have the visual feedbavk from the toolbar due to the toolbar hiding logic
    if (type === 'keyboard') {
      const pinned = isPinned(state, head(cursor))
      dispatch(alert(pinned ? 'Unpinned thought' : 'Pinned thought'))
    }

    dispatch(pin())
  },
  // When multiple thoughts are selected, the command is only active if it is active on all of them, i.e. when executing it would unpin them.
  isActive: state => {
    // selectedPaths reads the cursor in a note as the thought the note belongs to.
    const paths = selectedPaths(state)
    return (paths.length > 0 ? paths.map(path => simplifyPath(state, path)) : [getRootPath(state)]).every(
      path => !!isPinned(state, head(path)),
    )
  },
} satisfies Command

export default pinCommand
