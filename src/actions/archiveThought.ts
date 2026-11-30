import _ from 'lodash'
import Path from '../@types/Path'
import SimplePath from '../@types/SimplePath'
import State from '../@types/State'
import ThoughtId from '../@types/ThoughtId'
import Thunk from '../@types/Thunk'
import alert from '../actions/alert'
import deleteThought from '../actions/deleteThought'
import moveThought from '../actions/moveThought'
import setCursor from '../actions/setCursor'
import setDescendant from '../actions/setDescendant'
import { HOME_PATH } from '../constants'
import deleteThoughtAlertText from '../selectors/deleteThoughtAlertText'
import { findAnyChild, getAllChildren } from '../selectors/getChildren'
import getPrevRank from '../selectors/getPrevRank'
import getThoughtById from '../selectors/getThoughtById'
import isContextViewActive from '../selectors/isContextViewActive'
import lastThoughtsFromContextChain from '../selectors/lastThoughtsFromContextChain'
import nextSibling from '../selectors/nextSibling'
import prevSibling from '../selectors/prevSibling'
import rootedParentOf from '../selectors/rootedParentOf'
import splitChain from '../selectors/splitChain'
import { registerActionMetadata } from '../util/actionMetadata.registry'
import appendToPath from '../util/appendToPath'
import equalThoughtValue from '../util/equalThoughtValue'
import head from '../util/head'
import isDescendantPath from '../util/isDescendantPath'
import isDivider from '../util/isDivider'
import isThoughtArchived from '../util/isThoughtArchived'
import parentOf from '../util/parentOf'
import pathToContext from '../util/pathToContext'
import reducerFlow from '../util/reducerFlow'
import unroot from '../util/unroot'
import updateCursorAfterDelete from './updateCursorAfterDelete'
import thoughtCursor from '../selectors/thoughtCursor'

/** Returns path to the archive of the given context. */
export const pathAndRankToArchive = (
  state: State,
  path: Path,
  pathParent: Path,
): {
  path: Path
  rank: number
} | null => {
  const rankedArchive = findAnyChild(state, head(pathParent), equalThoughtValue('=archive'))
  if (!rankedArchive) return null
  const archivePath = rankedArchive ? appendToPath(parentOf(path), rankedArchive.id) : parentOf(path)
  const newRank = getPrevRank(state, head(archivePath))
  return {
    path: [...parentOf(path), rankedArchive.id, head(path)],
    rank: newRank,
  }
}

/** Moves the thought to =archive. If the thought is already in =archive, permanently deletes it. */
const archiveThought = (
  state: State,
  {
    path: pathOption,
    showAlert = true,
  }: {
    /** Defaults to cursor. */
    path?: Path
    /** Alerts the user that the thought was deleted. Default: true. */
    showAlert?: boolean
  },
): State => {
  const path = pathOption || thoughtCursor(state)

  if (!path) return state

  const contextChain = splitChain(state, path)
  // Only rewrite the operation if the path actually crosses the context view. A SimplePath such as a/m/x is not rewritten even though a context view is active on its parent a/m, otherwise the rewrite would recurse infinitely on the same path.
  const showContexts = contextChain.length > 1 && isContextViewActive(state, rootedParentOf(state, path))
  const simplePath = contextChain.length > 1 ? lastThoughtsFromContextChain(state, contextChain) : (path as SimplePath)

  // rewrite context view operaton in terms of normal view and update cursor
  if (showContexts) {
    return reducerFlow([
      state => archiveThought(state, { path: simplePath, showAlert }),
      stateNew => updateCursorAfterDelete(stateNew, state),
    ])(state)
  }

  const pathParent = simplePath.length > 1 ? parentOf(simplePath) : HOME_PATH
  const context = pathToContext(state, pathParent)
  const thought = getThoughtById(state, head(simplePath))

  if (!thought) {
    console.error(`achiveThought: Thought not found for id ${head(simplePath)}`)

    return state
  }
  const thoughts = pathToContext(state, simplePath)

  const isEmpty = thought.value === ''
  const isArchive = thought.value === '=archive'
  const isArchived = isThoughtArchived(state, path)
  const hasDescendants = getAllChildren(state, head(path)).length !== 0
  const isDeletable = (isEmpty && !hasDescendants) || isArchive || isArchived || isDivider(thought.value)

  // prev must be calculated before dispatching deleteThought
  const prev = prevSibling(state, path)
  const next = nextSibling(state, simplePath)?.id

  const [cursorNew, offset]: [Path | null, number | undefined] =
    // Case I: set cursor on prev thought
    prev
      ? // TODO: Fix offset here
        [appendToPath(parentOf(path), prev.id), 0]
      : // Case II: set cursor on next thought
        next
        ? [unroot(appendToPath(parentOf(path), next as ThoughtId)), 0]
        : // Case III: delete last thought in context; set cursor on context
          thoughts.length > 1
          ? [rootedParentOf(state, path), head(context).length]
          : // Case IV: delete very last thought; remove cursor
            [null, undefined]

  // Only relocate the cursor when it is on (or within) the thought being archived. When a
  // different thought is archived (e.g. dragged to the DropGutter while the cursor is elsewhere),
  // preserve the cursor's last known position rather than moving it to a sibling of the archived
  // thought. (#4077)
  const cursorOnArchived = isDescendantPath(state.cursor, path)

  return reducerFlow([
    ...(isDeletable
      ? [
          deleteThought({
            pathParent: parentOf(simplePath),
            thoughtId: head(simplePath),
          }),
        ]
      : [
          // create =archive if it does not exist
          // pathParent is a SimplePath, so =archive must be created as a child even if a context view is active on pathParent (#5858)
          setDescendant({ path: pathParent, values: ['=archive'] }),

          // alert
          showAlert
            ? alert({
                value: deleteThoughtAlertText(state, path, { archive: true }),
              })
            : null,

          // execute moveThought after setDescendant has updated the state
          (state: State) => {
            const { path: newPath, rank } = pathAndRankToArchive(state, path!, pathParent)!
            return moveThought(state, {
              oldPath: path,
              // TODO: Are we sure pathToArchive cannot return null?
              newPath: newPath!,
              offset,
              newRank: rank,
            })
          },
        ]),

    cursorOnArchived
      ? setCursor({
          path: cursorNew,
          isKeyboardOpen: state.isKeyboardOpen,
          offset,
        })
      : null,
  ])(state)
}

/** Action-creator for archiveThought. */
export function archiveThoughtActionCreator(payload: Parameters<typeof archiveThought>[1]): Thunk {
  return dispatch => dispatch({ type: 'archiveThought', ...payload })
}

export default _.curryRight(archiveThought)

// Register this action's metadata
registerActionMetadata('archiveThought', {
  undoable: true,
})
