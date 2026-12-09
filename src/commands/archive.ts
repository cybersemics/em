import pluralize from 'pluralize'
import Command from '../@types/Command'
import { alertActionCreator as alert } from '../actions/alert'
import { archiveThoughtActionCreator as archiveThought } from '../actions/archiveThought'
import { errorActionCreator as error } from '../actions/error'
import { setCursorActionCreator as setCursor } from '../actions/setCursor'
import ArchiveIcon from '../components/icons/ArchiveIcon'
import { DELETE_VIBRATE_DURATION } from '../constants'
import findDescendant from '../selectors/findDescendant'
import getThoughtById from '../selectors/getThoughtById'
import hasMulticursor from '../selectors/hasMulticursor'
import noteOwner from '../selectors/noteOwner'
import resolveNoteKey from '../selectors/resolveNoteKey'
import resolveNotePath from '../selectors/resolveNotePath'
import thoughtToPath from '../selectors/thoughtToPath'
import ellipsize from '../util/ellipsize'
import haptics from '../util/haptics'
import head from '../util/head'
import headValue from '../util/headValue'
import isDocumentEditable from '../util/isDocumentEditable'
import isEM from '../util/isEM'
import isRoot from '../util/isRoot'

// eslint-disable-next-line jsdoc/require-jsdoc
const exec: Command['exec'] = (dispatch, getState) => {
  const state = getState()
  const { cursor } = state
  // With the caret in a note, the note is archived rather than the thought it belongs to.
  const owner = noteOwner(state, cursor)

  if (cursor) {
    if (isEM(cursor) || isRoot(cursor)) {
      dispatch(error({ value: `The "${isEM(cursor) ? 'em' : 'home'} context" cannot be archived.` }))
    } else if (findDescendant(state, head(owner ?? cursor), '=readonly')) {
      const cursorThought = getThoughtById(state, head(owner ?? cursor))
      if (!cursorThought) return
      dispatch(error({ value: `"${ellipsize(cursorThought.value)}" is read-only and cannot be archived.` }))
    } else if (owner) {
      // At a minimum, this resolves to a path when =note is present.
      // If =path is present, this resolves to a path with =note/=path structure.
      const targetPath = resolveNotePath(state, owner)
      if (!targetPath) return

      // A note inherited from =children/=note is one =note shared by every child, which resolveNotePath gives under the
      // thought the caret is in. It is archived from where it is defined, in the =children's own archive, so that it
      // leaves every child that shows it, and the cursor returns to the thought, as it does when a literal note is
      // archived.
      const { noteId } = resolveNoteKey(state, head(owner))
      if (noteId && getThoughtById(state, noteId)?.parentId !== head(owner)) {
        dispatch([
          archiveThought({ path: thoughtToPath(state, noteId) }),
          setCursor({ path: owner, offset: headValue(state, owner)?.length ?? 0 }),
        ])
        return
      }

      dispatch(archiveThought({ path: targetPath }))
    } else {
      const value = getThoughtById(state, head(cursor))?.value
      if (value !== '') {
        haptics.vibrate(DELETE_VIBRATE_DURATION)
      }

      // archive the thought
      dispatch(archiveThought({ path: state.cursor ?? undefined }))
    }
  }
}

const archiveCommand = {
  id: 'archive',
  label: 'Archive' as const,
  systemMenu: 'Edit',
  description: 'Move the thought to a hidden archive. It can be recovered or viewed by toggling hidden thoughts.',
  // Main gesture and alternate patterns to help with mis-swipes
  gesture: [
    'ldl',
    'ldlr',
    'lrdl',
    'lrdrl',
    'lrdldr',
    'lrdldlr',
    'ldrlru',
    'ldllru',
    'ldlru',
    'lrdru',
    'lrdlru',
    'lrdldru',
    'lrdldlru',
  ],
  multicursor: {
    preventSetCursor: true,
    clearMulticursor: true,
    onComplete(filteredCursors, dispatch, getState) {
      dispatch(alert(`Deleted ${pluralize('thought', filteredCursors.length, true)}.`))
    },
  },
  svg: ArchiveIcon,
  keyboard: { key: 'Backspace', shift: true, meta: true },
  canExecute: state => {
    return isDocumentEditable() && (!!state.cursor || hasMulticursor(state))
  },
  exec,
} satisfies Command

export default archiveCommand
