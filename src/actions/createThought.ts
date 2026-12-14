import _ from 'lodash'
import Index from '../@types/IndexType'
import Lexeme from '../@types/Lexeme'
import Path from '../@types/Path'
import State from '../@types/State'
import Thought from '../@types/Thought'
import ThoughtId from '../@types/ThoughtId'
import Thunk from '../@types/Thunk'
import Timestamp from '../@types/Timestamp'
import updateThoughts from '../actions/updateThoughts'
import { clientId } from '../data-providers/thoughtspaceSession'
import getLexeme from '../selectors/getLexeme'
import getMovePlacement from '../selectors/getMovePlacement'
import getSortPreference from '../selectors/getSortPreference'
import getSortedRank from '../selectors/getSortedRank'
import getThoughtById from '../selectors/getThoughtById'
import { registerActionMetadata } from '../util/actionMetadata.registry'
import { childrenMapKey } from '../util/createChildrenMap'
import createId from '../util/createId'
import hashThought from '../util/hashThought'
import head from '../util/head'
import isEmptyOrEmojiOnly from '../util/isEmptyOrEmojiOnly'
import keyValueBy from '../util/keyValueBy'
import timestamp from '../util/timestamp'

interface Payload {
  /** When the thought was created. Defaults to now. An import passes the time recorded in its source. */
  created?: Timestamp
  id?: ThoughtId
  /** Callback for when the updates have been synced with IDB. */
  idbSynced?: () => void
  path: Path
  /** When the thought was last updated. Defaults to now. An import passes the time recorded in its source. */
  lastUpdated?: Timestamp
  rank: number
  splitSource?: ThoughtId
  value: string
}
/**
 * Creates a new thought with a known context and rank. Does not update the cursor. Use the newThought reducer for a higher level function.
 */
const createThought = (
  state: State,
  { path, value, rank, id, idbSynced, splitSource, created, lastUpdated }: Payload,
) => {
  id = id || createId()
  const lexemeOld = getLexeme(state, value)

  // create Lexeme if it does not exist
  const lexemeNew: Lexeme = {
    ...(lexemeOld || {
      created: timestamp(),
      lastUpdated: timestamp(),
      updatedBy: clientId,
    }),
    contexts: [...(lexemeOld?.contexts || []), ...(path.length > 0 ? [id] : [])],
  }

  const parentId = head(path)
  const parent = getThoughtById(state, parentId)

  if (!parent) {
    console.error({ path, value, rank, id, idbSynced, splitSource })
    throw new Error(`createThought: Parent thought with id ${parentId} not found`)
  }

  const thoughtIndexUpdates: Index<Thought> = {}

  const newValue = value

  // TODO: Why is a duplicate id encountered sometimes?
  // const duplicateId = getAllChildren(state, parentId).find(childId => childId === id)
  // if (duplicateId) {
  //   throw new Error(`Parent ${parent.value} (${parentId}) already contains thought ${duplicateId}`)
  // }

  const thoughtNew: Thought = {
    // A new thought has no children yet. A caller that needs children creates them with further createThought calls
    // once this thought exists, so the parent's childrenMap never references a thought that is not in the index.
    childrenMap: {},
    created: created ?? timestamp(),
    id,
    lastUpdated: lastUpdated ?? timestamp(),
    parentId: parentId,
    rank,
    updatedBy: clientId,
    value: newValue,
    ...(splitSource ? { splitSource } : null),
  }

  // Adding a child moves the parent's lastUpdated to now, which is its sort key in a context sorted by Updated, so the
  // parent is re-ranked among its siblings to keep their ranks matching the sort condition (#4098). Empty and
  // emoji-only thoughts are sorted to their point of creation, so they keep the rank they have. A thought imported
  // with the time it was last updated in its source, such as a Roam export, is not an edit made now, so its parent
  // keeps its own time and rank.
  const touchesParent = lastUpdated === undefined
  const parentRank =
    touchesParent && getSortPreference(state, parent.parentId).type === 'Updated' && !isEmptyOrEmojiOnly(parent.value)
      ? getSortedRank(state, parent.parentId, parent.value, { staleId: parentId })
      : parent.rank

  thoughtIndexUpdates[id] = thoughtNew
  thoughtIndexUpdates[parentId] = {
    ...parent,
    id: parentId,
    childrenMap: {
      // Use this opportunity to delete any children that are missing.
      // This was done for the missing children that are created by multiple refreshes during a large import.
      // If any abberant behavior is observed, try reverting to the previous implementation in importFiles.
      ...keyValueBy(parent.childrenMap, (key, childId) => {
        const child = getThoughtById(state, childId)
        if (!child) {
          console.warn(`Sibling ${childId} with missing thought found while creating new thought ${value} (${id})`)
        }
        return child ? { [key]: childId } : null
      }),
      [childrenMapKey(parent.childrenMap, thoughtNew)]: id,
    },
    lastUpdated: touchesParent ? timestamp() : parent.lastUpdated,
    rank: parentRank,
    updatedBy: clientId,
  }

  const lexemeIndexUpdates = {
    [hashThought(value)]: lexemeNew,
  }

  // Ranks are invisible to the persistence layer: sibling order is stored structurally there, so it needs to be told
  // which sibling a thought belongs after. Without a placement, the new thought would be placed by comparing its rank to
  // the positions of its stored siblings, which only match their ranks until the first insertion (#5471). The parent is
  // only moved if it was re-ranked (#5126).
  const movePlacements: Index<ThoughtId | null> = {
    [id]: getMovePlacement(state, parentId, { id, rank }),
    ...(parentRank !== parent.rank
      ? { [parentId]: getMovePlacement(state, parent.parentId, { id: parentId, rank: parentRank }) }
      : null),
  }

  return updateThoughts(state, { lexemeIndexUpdates, thoughtIndexUpdates, idbSynced, movePlacements })
}

/** Action-creator for createThought. */
export const createThoughtActionCreator =
  (payload: Parameters<typeof createThought>[1]): Thunk =>
  dispatch =>
    dispatch({ type: 'createThought', ...payload })

export default _.curryRight(createThought)

// Register this action's metadata
registerActionMetadata('createThought', {
  undoable: true,
})
