import pluralize from 'pluralize'
import Command from '../@types/Command'
import Dispatch from '../@types/Dispatch'
import State from '../@types/State'
import ThoughtId from '../@types/ThoughtId'
import { alertActionCreator as alert } from '../actions/alert'
import { pullActionCreator as pull } from '../actions/pull'
import { isSafari } from '../browser'
import SettingsIcon from '../components/icons/SettingsIcon'
import { copyDeferred } from '../device/copy'
import * as selection from '../device/selection'
import exportContext from '../selectors/exportContext'
import getMulticursorThoughtIds from '../selectors/getMulticursorThoughtIds'
import getThoughtById from '../selectors/getThoughtById'
import hasMulticursor from '../selectors/hasMulticursor'
import isPending from '../selectors/isPending'
import simplifyPath from '../selectors/simplifyPath'
import someDescendants from '../selectors/someDescendants'
import exportPhrase from '../util/exportPhrase'
import head from '../util/head'
import isDocumentEditable from '../util/isDocumentEditable'
import strip from '../util/strip'
import trimBullet from '../util/trimBullet'

/** Pulls any pending descendants for the given thought IDs, exports them to plain text, copies to clipboard, and returns data for constructing the alert message. */
const copyThoughts = async (ids: ThoughtId[], dispatch: Dispatch, getState: () => State): Promise<string> => {
  // Registered before the pull below, because the export is not known until the pull resolves, and a clipboard write
  // issued after it can be refused: by the iOS Capacitor WebView after an await (#3960), and by mobile Safari after a
  // pull as short as an IndexedDB read on iOS 17 (see copyDeferred). The iOS copy test copies thoughts that are
  // already loaded, so inlining this back into a plain copy() call would keep CI green.
  let provideContent: (content: { text: string; html: string }) => void
  copyDeferred(
    new Promise<{ text: string; html: string }>(resolve => {
      provideContent = resolve
    }),
  )

  const state = getState()
  const needsPull = ids.some(id =>
    someDescendants(state, id, child => isPending(state, getThoughtById(state, child.id))),
  )

  if (needsPull) {
    dispatch(alert('Loading thoughts...', { clearDelay: null, userCanDismiss: false }))
    await dispatch(pull(ids, { maxDepth: Infinity }))
  }

  const stateAfterPull = getState()

  const exported = ids.map(id => strip(exportContext(stateAfterPull, id, 'text/plain'))).join('\n')
  const exportedHtml = ids.map(id => exportContext(stateAfterPull, id, 'text/html')).join('\n')
  const exportedVisible = ids
    .map(id => exportContext(stateAfterPull, id, 'text/plain', { excludeMeta: true }))
    .join('\n')

  provideContent!({ text: trimBullet(exported), html: exportedHtml })

  return exportedVisible
}

const copyCursorCommand = {
  id: 'copyCursor',
  label: 'Copy Cursor' as const,
  description: 'Copies the cursor and all descendants.',
  keyboard: { key: 'c', meta: true },
  multicursor: {
    // Copying never moves the cursor, so there is nothing to restore. Restoring it anyway would clear and
    // re-add the multicursors and recompute state.expanded, and that residual change is enough to leave an
    // undo entry labeled Copy Cursor for a command that does not touch the thoughtspace.
    preventSetCursor: true,
    execMulticursor: async (cursors, dispatch, getState) => {
      const ids = getMulticursorThoughtIds(getState())

      const exportedVisible = await copyThoughts(ids, dispatch, getState)

      const numThoughts = ids.length
      const numDescendants = exportedVisible.split('\n').length - numThoughts

      dispatch(
        alert(
          `Copied ${pluralize('thought', numThoughts, true)}${
            numDescendants > 0 ? ` and ${pluralize('descendant', numDescendants, true)}` : ''
          } to the clipboard`,
        ),
      )
    },
  },
  // TODO: Create unique icon
  svg: SettingsIcon,
  // In Safari the clipboard is written through the async Clipboard API (copyDeferred), so the browser's own copy after
  // Cmd+C is prevented: it could land after that write and replace it, with an empty document when a multicursor
  // leaves no thought focused (#3993). Elsewhere it is left to run, and useOnCopy writes into it.
  permitDefault: !isSafari(),
  canExecute: state => {
    // do not copy cursor if there is a browser selection
    return selection.isCollapsed() && (!!state.cursor || hasMulticursor(state)) && isDocumentEditable()
  },
  exec: async (dispatch, getState) => {
    const state = getState()
    const simplePath = simplifyPath(state, state.cursor!)

    const exportedVisible = await copyThoughts([head(simplePath)], dispatch, getState)

    const numDescendants = exportedVisible ? exportedVisible.split('\n').length - 1 : 0
    const phrase = exportPhrase(head(simplePath), numDescendants, {
      value: getThoughtById(getState(), head(simplePath))?.value,
    })

    dispatch(alert(`Copied ${phrase} to the clipboard`))
  },
} satisfies Command

export default copyCursorCommand
