import _ from 'lodash'
import { UnknownAction, isAction } from 'redux'
import { ThunkMiddleware } from 'redux-thunk'
import Path from '../@types/Path'
import State from '../@types/State'
import ThoughtId from '../@types/ThoughtId'
import Thunk from '../@types/Thunk'
import { AuthenticateAction } from '../actions/authenticate'
import { pullActionCreator as pull } from '../actions/pull'
import { pullAncestorsActionCreator as pullAncestors } from '../actions/pullAncestors'
import { EM_TOKEN, HOME_TOKEN, REGEX_PUNCTUATIONS, REGEX_TAGS, Settings } from '../constants'
import db, { thoughtspaceRuntime } from '../data-providers/thoughtspace'
import calculateAutofocus from '../selectors/calculateAutofocus'
import childIdsToThoughts from '../selectors/childIdsToThoughts'
import { childrenFilterPredicate, getAllChildrenAsThoughts, getChildren } from '../selectors/getChildren'
import getContextVisibility from '../selectors/getContextVisibility'
import getContexts from '../selectors/getContexts'
import getRootPath from '../selectors/getRootPath'
import getThoughtById from '../selectors/getThoughtById'
import getUserSetting from '../selectors/getUserSetting'
import isContextViewActive from '../selectors/isContextViewActive'
import simplifyPath from '../selectors/simplifyPath'
import thoughtToPath from '../selectors/thoughtToPath'
import ministore from '../stores/ministore'
import syncStatusStore from '../stores/syncStatusStore'
import appendToPath from '../util/appendToPath'
import equalArrays from '../util/equalArrays'
import equalPath from '../util/equalPath'
import hashPath from '../util/hashPath'
import hashThought from '../util/hashThought'
import head from '../util/head'
import isRoot from '../util/isRoot'
import isUnarchivedAttribute from '../util/isUnarchivedAttribute'
import keyValueBy from '../util/keyValueBy'

/** Debounce visible thought checks to avoid checking on every action. */
const updatePullQueueDelay = 10

/** Limit frequency of fetching pull queue contexts. Ignored on first flush. */
const flushPullQueueDelay = 100

/** Tracks if any pulls have executed yet. Used to pull favorites only on the first pull. A ministore rather than a module variable so that resetStores restores it between tests; nothing subscribes, so a write costs one comparison. Not reset by the clear action, so favorites are still pulled once per session. */
const favoritesPulledStore = ministore(false)

/** Creates the initial pullQueue with only the em and root contexts. */
const initialPullQueue = (): Record<ThoughtId, true> => ({
  [EM_TOKEN]: true,
  [HOME_TOKEN]: true,
})

/** Collect thoughts needed to load the outline, including pending ancestors and breadcrumbs. */
const expandPullQueue = (state: State) => {
  const root = getRootPath(state)
  const cursor = state.cursor || []
  const queue: Record<ThoughtId, true> = {}

  // Cursor ancestors may need pulling even before they are expanded.
  const expandedPaths: Record<string, Path> = {
    [hashPath(root)]: root,
    ...state.expanded,
    ...keyValueBy(cursor, (_, i) => {
      const ancestor = cursor.slice(0, i + 1) as Path
      return { [hashPath(ancestor)]: ancestor }
    }),
  }

  Object.values(expandedPaths).forEach(path => {
    const thoughtId = head(path)
    const thought = getThoughtById(state, thoughtId)
    if (!thought) return

    if (thought.pending) queue[thoughtId] = true
    getChildren(state, thoughtId).forEach(child => {
      queue[child.id] = true
    })
    if (!isContextViewActive(state, path)) return

    // Pull even partial paths on each pass until the ancestors are loaded (#2797).
    getContexts(state, thought.value).forEach(id => {
      thoughtToPath(state, id).forEach(ancestor => {
        queue[ancestor] = true
      })
      queue[id] = true
      const context = getThoughtById(state, id)
      if (!context || !state.expanded[hashPath(appendToPath(path, context.parentId))]) return
      getChildren(state, id).forEach(child => {
        queue[child.id] = true
      })
    })
  })

  return queue
}

/** Visit repeated Lexemes on reachable outline rows, without sorting or calculating layout. */
const visitSuperscriptContexts = (state: State, visit: (id: ThoughtId) => void) => {
  if (getUserSetting(Settings.hideSuperscripts)(state)) return
  const getAutofocus = calculateAutofocus(state)
  const seen = new Set<ThoughtId[]>()

  /** Follow linearizeTree from the root. An expanded path can be below a suppressed context row. */
  const walk = (path: Path, contextId?: ThoughtId) => {
    if (!isRoot(path) && !state.expanded[hashPath(path)] && !equalPath(state.expandHoverDownPath, path)) return

    const thought = getThoughtById(state, head(path))
    if (!thought) return
    const showContexts = isContextViewActive(state, path)
    // Wait for confirmed visibility before fetching matches for a context's parent.
    const children = showContexts
      ? childIdsToThoughts(
          state,
          getContexts(state, thought.value).filter(id => getContextVisibility(state, id) === true),
        )
      : getAllChildrenAsThoughts(state, contextId || thought.id)
    const visible = children.filter(childrenFilterPredicate(state, simplifyPath(state, path)))
    if (showContexts && visible.length === 1) return

    visible.forEach(child => {
      const row = showContexts ? getThoughtById(state, child.parentId) : child
      if (!row) return
      const rowPath = appendToPath(path, row.id)
      const autofocus = getAutofocus(rowPath)
      const isVisible = autofocus === 'show' || autofocus === 'dim'
      const { value } = row
      if (isVisible && value && !REGEX_PUNCTUATIONS.test(value.replace(REGEX_TAGS, ''))) {
        const contexts = getContexts(state, value)
        if (contexts.length > 1 && !seen.has(contexts)) {
          seen.add(contexts)
          contexts.forEach(visit)
        }
      }
      // Autofocus can hide a parent while leaving its descendants visible.
      // Normalized siblings can share a displayed parent path but have distinct children.
      walk(rowPath, showContexts ? child.id : undefined)
    })
  }

  walk(getRootPath(state))
}

/** An action-creator that pulls the =favorite Lexeme and all contexts. */
const pullFavorites = (): Thunk => async dispatch => {
  const lexeme = await db.getLexemeById(hashThought('=favorite'))
  return dispatch(pullAncestors(lexeme?.contexts || [], { force: true, maxDepth: 0 }))
}

/** See if the given action is the AUTH one. Mostly an extraction of TS horror of `action` now being `unknown` in Redux v5. */
const isAuthenticateAction = (action: unknown): action is AuthenticateAction => {
  const { type, value, connected } = action as UnknownAction
  return Boolean(type === 'authenticate' && value && connected)
}

/** Middleware that manages the in-memory thought cache (state.thoughts). Marks contexts to be loaded based on cursor and expanded contexts. Queues missing contexts every (debounced) action so that they may be fetched from the data providers and flushes the queue at a throttled interval.
 *
 * There are two main functions that are called after every action, albeit debounced and throttled, respectively:
 * - updatePullQueueDebounced.
 * - flushPullQueueThrottled.
 */
const pullQueueMiddleware: ThunkMiddleware<State> = ({ getState, dispatch }) => {
  let readingParents = false

  /** Resolve one missing level per pass. A new link schedules the next pass through the normal pull debounce. */
  const updateContextParents = async () => {
    if (readingParents) return
    const state = getState()
    const { contextParents } = state
    const used = new Set<ThoughtId>()
    const missing = new Set<ThoughtId>()
    const options = { used }
    visitSuperscriptContexts(state, id => {
      const result = getContextVisibility(state, id, options)
      if (typeof result === 'string') missing.add(result)
    })

    const prune = used.size !== Object.keys(contextParents).length
    if (!missing.size && !prune) return

    /** Discard results if a move, deletion, or view change overtook a read. */
    const stale = () => {
      const current = getState()
      return (
        current.thoughts !== state.thoughts ||
        current.contextParents !== contextParents ||
        current.expanded !== state.expanded ||
        current.expandHoverUpPath !== state.expandHoverUpPath ||
        current.expandHoverDownPath !== state.expandHoverDownPath ||
        current.contextViews !== state.contextViews ||
        current.cursor !== state.cursor ||
        current.showHiddenThoughts !== state.showHiddenThoughts
      )
    }
    readingParents = true
    try {
      const next = _.pick(contextParents, Array.from(used))
      // A large paste can evict thoughts before their writes reach TreeCRDT.
      if (missing.size) await thoughtspaceRuntime.waitForIdle()
      // Bound concurrent reads even for a common value with thousands of contexts.
      for (const ids of _.chunk(Array.from(missing), 32)) {
        if (stale()) return
        const links = await db.getContextLinks(ids)
        links.forEach((link, i) => {
          // Leave unavailable records unresolved. A later pull can retry without an update loop.
          if (link === undefined) return
          next[ids[i]] = link && { parentId: link.parentId, hidden: isUnarchivedAttribute(link) }
        })
      }
      if (!stale() && (prune || Object.keys(next).length > used.size)) {
        dispatch({ type: 'setContextParents', contextParents: next })
      }
    } catch (error) {
      if (!stale()) console.error('Could not read context parents', error)
    } finally {
      readingParents = false
      // A debounced pass may have run while this read was in flight.
      // eslint-disable-next-line @typescript-eslint/no-use-before-define
      if (getState().cursorInitialized && stale()) updatePullQueueDebounced()
    }
  }

  // use isLoaded to ignore throttling on first load
  let isLoaded = false

  // track changed pullQueue to short circuit flushPullQueue when no visible thoughts have changed
  let lastExpandedPullQueue: Record<ThoughtId, true> = {}

  // enqueue thoughts be pulled from the data source
  // initialize with em and root contexts
  let pullQueue = initialPullQueue()

  // A set of Indexes of ThoughtIds that are currently being pulled used to prevent redundant pulls.
  // Each inner object is the expandedPullQueueFiltered of a single pull.
  // The outer object allows the inner objects to be removed in O(1) when the pull is complete.
  const pulling = new Set<Record<ThoughtId, true>>()

  // A cancel ref for thethat can be set to true to terminate recursive replication in fetchDescendants.
  // Re-assigned on each new flush, but the pull will retain a reference to the old object to read that it has been cancelled.
  let cancelRef = { canceled: false }

  // Track the previous cursor so that we can avoid canceling the previous pull when the cursor has not changed.
  // If the cursor is unchanged, then are probably newly expanded descendants that need to be pulled. While fetchDescendants will properly set the pending state to allow the redundant pull, it seems better to avoid it and allow all pulls with the same cursor to complete.
  let prevCursor: Path | null = getState().cursor

  /** Flush the pull queue, pulling them from local and remote and merge them into state. Triggers updatePullQueue if there are any pending thoughts. */
  const flushPullQueue = async ({ force }: { force?: boolean } = {}) => {
    syncStatusStore.update({ isPulling: true })

    // Cancel the previous pull for efficiency.
    // See prevCursor above for why we should only do this when the cursor has changed.
    const cursor = getState().cursor
    if (cursor !== prevCursor) {
      prevCursor = cursor

      // Cancel the ref that is retained by the previous pull.
      // Assigning a new ref does not affect the previous pull.
      cancelRef.canceled = true
      cancelRef = { canceled: false }
    }

    // filter out thoughts that are currently being pulled, except when forcing the initial remote pull
    const expandedPullQueueFiltered = force
      ? lastExpandedPullQueue
      : keyValueBy(lastExpandedPullQueue, id => {
          // use a for loop for short circuiting
          for (const pullQueueRecord of pulling.values()) {
            if (id in pullQueueRecord) return null
          }
          return { [id]: true as const }
        })

    pullQueue = {}

    // if there are any visible pending descendants from the pull, we need to add them to the pullQueue and immediately flush
    pulling.add(expandedPullQueueFiltered)
    await dispatch(pull(Object.keys(expandedPullQueueFiltered) as ThoughtId[], { cancelRef, force }))
    syncStatusStore.update({ isPulling: false })
    pulling.delete(expandedPullQueueFiltered)

    // pull favorites in the background on the first pull
    // note that syncStatusStore.isPulling does not include favorites because we want them to load in the background and not block push
    if (!favoritesPulledStore.getState()) {
      dispatch(pullFavorites())
      favoritesPulledStore.update(true)
    }
  }

  /**
   * Adds unloaded contexts based on cursor and state.expanded to the pull queue.
   *
   * @param forceFlush   Calculates a new pullQueue and ignores memoization so that flush is guaranteed.
   * @param forceRemote    Passes force: true to pull to fetch all descendants up to the buffer depth, not just pending. Implies forceFlush.
   */
  const updatePullQueue = ({ forceFlush, force }: { forceFlush?: boolean; force?: boolean } = {}) => {
    // if updatePullQueue is called directly, do not allow updatePullQueueDebounced to call it again
    // eslint-disable-next-line @typescript-eslint/no-use-before-define
    updatePullQueueDebounced.cancel()

    // If we are forcing, cancel the existing throttled flush since it could outrace this flush and pull without force.
    // This can cause remote thoughts to not be pulled on load if thoughts are already loaded from the local db.
    if (forceFlush || force) {
      // eslint-disable-next-line @typescript-eslint/no-use-before-define
      flushPullQueueThrottled.cancel()
    }

    const state = getState()

    // expand pull queue to include visible ancestors, descendants, and search contexts
    const expandedPullQueue = { ...pullQueue, ...expandPullQueue(state) }

    // A newly loaded Lexeme or ancestor can change the count without changing the visible ids.
    void updateContextParents()

    // short circuit if no visible thoughts have changed
    if (!forceFlush && !force && equalArrays(Object.keys(expandedPullQueue), Object.keys(lastExpandedPullQueue))) return

    // update last state
    lastExpandedPullQueue = expandedPullQueue

    // do not throttle initial flush or flush on authenticate
    if (isLoaded) {
      // eslint-disable-next-line @typescript-eslint/no-use-before-define
      flushPullQueueThrottled({ force })
    } else {
      flushPullQueue({ force })
      isLoaded = true
    }
  }

  const updatePullQueueDebounced = _.debounce(updatePullQueue, updatePullQueueDelay)
  const flushPullQueueThrottled = _.throttle(flushPullQueue, flushPullQueueDelay)

  return next => action => {
    next(action)
    const state = getState()

    // reset internal pullQueue when clear action is dispatched
    if (isAction(action) && action.type === 'clear') {
      updatePullQueueDebounced.cancel()
      flushPullQueueThrottled.cancel()
      pullQueue = initialPullQueue()
      lastExpandedPullQueue = {}
    }
    // Update pullQueue and flush on authenticate to force a remote fetch and make remote-only updates.
    // Otherwise, because thoughts are previously loaded from local storage which turns off pending on the root context, a normal pull will short circuit and remote thoughts will not be loaded.
    else if (isAuthenticateAction(action)) {
      pullQueue = { ...pullQueue, ...initialPullQueue() }
      // do not debounce, as forceRemote could be overwritten by other calls to the debounced function
      updatePullQueue({ force: true })
    }
    // do not pull before cursor has been initialized
    else if (state.cursorInitialized) {
      updatePullQueueDebounced()
    }
  }
}

export default pullQueueMiddleware
