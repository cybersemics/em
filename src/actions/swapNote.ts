import State from '../@types/State'
import Thunk from '../@types/Thunk'
import alert from '../actions/alert'
import moveThought from '../actions/moveThought'
import findDescendant from '../selectors/findDescendant'
import { findAnyChild, firstVisibleChild, getAllChildren } from '../selectors/getChildren'
import getRankAfter from '../selectors/getRankAfter'
import getThoughtById from '../selectors/getThoughtById'
import isContextViewActive from '../selectors/isContextViewActive'
import noteOwner from '../selectors/noteOwner'
import pathToThought from '../selectors/pathToThought'
import simplifyPath from '../selectors/simplifyPath'
import thoughtCursor from '../selectors/thoughtCursor'
import { registerActionMetadata } from '../util/actionMetadata.registry'
import appendToPath from '../util/appendToPath'
import ellipsize from '../util/ellipsize'
import head from '../util/head'
import headValue from '../util/headValue'
import isEM from '../util/isEM'
import isRoot from '../util/isRoot'
import normalizeThought from '../util/normalizeThought'
import parentOf from '../util/parentOf'
import reducerFlow from '../util/reducerFlow'
import deleteThought from './deleteThought'
import newThought from './newThought'
import setCursor from './setCursor'
import uncategorize from './uncategorize'

/** Swaps a thought with its note, or with its parent's note if it has none. */
const swapNote = (state: State): State => {
  const cursor = thoughtCursor(state)

  if (!cursor) return state

  const thoughtId = head(cursor)
  const parentNoteId = findDescendant(state, head(parentOf(cursor)), '=note')
  // A thought may have several notes. The first is swapped, unless the caret is in one of them.
  const parentNoteChildId = parentNoteId ? firstVisibleChild(state, parentNoteId)?.id : undefined
  const noteId = findDescendant(state, thoughtId, '=note')
  const cursorNoteId = noteOwner(state, state.cursor) ? head(state.cursor!) : undefined

  // cancel if cursor is the em or home contexts
  if (isEM(cursor) || isRoot(cursor)) {
    return alert(state, { value: `The "${isEM(cursor) ? 'em' : 'home'}" context cannot be converted to a note.` })
  }
  // cancel if cursor is in the home context
  if (!noteId && cursor.length < 2) {
    return alert(state, { value: `Thoughts in the home context cannot be converted to a note.` })
  }
  // cancel if parent is readonly or unextendable
  else if (findDescendant(state, head(parentOf(cursor)), '=readonly')) {
    return alert(state, {
      value: `"${ellipsize(headValue(state, parentOf(cursor)) ?? 'MISSING_THOUGHT')}" is read-only so "${ellipsize(headValue(state, cursor))}" cannot be converted to a note.`,
    })
  } else if (findDescendant(state, head(parentOf(cursor)), '=uneditable')) {
    return alert(state, {
      value: `"${ellipsize(headValue(state, parentOf(cursor)) ?? 'MISSING_THOUGHT')}" is unextendable so "${ellipsize(headValue(state, cursor))}" cannot be converted to a note.`,
    })
  } else if (isContextViewActive(state, parentOf(cursor))) {
    return alert(state, {
      value: `A context in a portal cannot be converted to a note.`,
    })
  }

  // Capture the cursor thought's value before uncategorize may delete it (when it has children)
  const value = headValue(state, cursor) ?? ''
  const simplePath = simplifyPath(state, cursor)

  return reducerFlow(
    // if the cursor thought has a note, then convert the note to a thought
    noteId
      ? // move =note's child to the parent
        [
          state => {
            const noteChildId = cursorNoteId ?? firstVisibleChild(state, noteId)!.id
            const oldPath = appendToPath(cursor, noteId, noteChildId)
            const newPath = appendToPath(cursor, noteChildId)
            const newRank = getRankAfter(state, appendToPath(simplePath, noteId))
            const note = pathToThought(state, oldPath)

            return note
              ? reducerFlow([
                  moveThought({ oldPath, newPath, newRank }),
                  // delete =note once its last note has left it
                  state =>
                    getAllChildren(state, noteId).length === 0
                      ? deleteThought(state, { pathParent: cursor, thoughtId: noteId })
                      : state,
                  // Set the cursor on the converted thought. If a sibling with the same value
                  // already existed, moveThought merged the note child into it and noteChildId
                  // no longer exists, so resolve the surviving thought by value to avoid an
                  // "Invalid path... No thought found with id" error.
                  state => {
                    const resultChild = getThoughtById(state, noteChildId)
                      ? getThoughtById(state, noteChildId)
                      : findAnyChild(
                          state,
                          head(cursor),
                          child => normalizeThought(child.value) === normalizeThought(note.value),
                        )
                    return resultChild
                      ? setCursor(state, {
                          offset: resultChild.value.length,
                          path: appendToPath(cursor, resultChild.id),
                        })
                      : state
                  },
                ])(state)
              : null
          },
        ]
      : // if the cursor thought does not have a note, swap it with its parent's note (or create a note if one does not exist)
        [
          // create =note in thn cursor's parent if one does not exist
          !parentNoteId
            ? newThought({
                at: parentOf(cursor),
                insertBefore: true,
                insertNewSubthought: true,
                preventSetCursor: true,
                value: '=note',
              })
            : null,
          // move the existing =note child into the parent if it exists
          state => {
            return parentNoteChildId
              ? moveThought(state, {
                  oldPath: appendToPath(
                    parentOf(cursor),
                    findDescendant(state, head(parentOf(cursor)), '=note')!,
                    parentNoteChildId,
                  ),
                  newPath: appendToPath(parentOf(cursor), parentNoteChildId),
                  newRank: getRankAfter(state, simplePath),
                })
              : null
          },
          // use uncategorize to move the cursor's children to the parent
          // uncategorize is a no-op when there are no children, so this is safe in all cases
          uncategorize({ at: simplePath }),
          // if the cursor thought still exists (had no children), move it into =note
          // if uncategorize deleted it (had children), recreate it under =note with the original value
          state => {
            const noteId = findDescendant(state, head(parentOf(cursor)), '=note')!
            return getThoughtById(state, thoughtId)
              ? moveThought(state, {
                  oldPath: cursor,
                  newPath: appendToPath(parentOf(cursor), noteId, thoughtId),
                  newRank: 0,
                })
              : newThought(state, {
                  at: appendToPath(parentOf(cursor), noteId),
                  insertNewSubthought: true,
                  preventSetCursor: true,
                  value: value,
                })
          },
          setCursor({ path: parentNoteChildId ? appendToPath(parentOf(cursor), parentNoteChildId) : parentOf(cursor) }),
        ],
  )(state)
}

/** Action-creator for swapNote. */
export const swapNoteActionCreator = (): Thunk => dispatch => dispatch({ type: 'swapNote' })

export default swapNote

// Register this action's metadata
registerActionMetadata('swapNote', {
  undoable: true,
})
