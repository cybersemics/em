import Command from '../@types/Command'
import Path from '../@types/Path'
import SimplePath from '../@types/SimplePath'
import State from '../@types/State'
import Thought from '../@types/Thought'
import ThoughtId from '../@types/ThoughtId'
import Thunk from '../@types/Thunk'
import { alertActionCreator as alert } from '../actions/alert'
import { editThoughtActionCreator as editThought } from '../actions/editThought'
import { errorActionCreator as error } from '../actions/error'
import { setCursorActionCreator as setCursor } from '../actions/setCursor'
import { setIsMulticursorExecutingActionCreator as setIsMulticursorExecuting } from '../actions/setIsMulticursorExecuting'
import { showModalActionCreator as showModal } from '../actions/showModal'
import { updateThoughtsActionCreator as updateThoughts } from '../actions/updateThoughts'
import GenerateThoughtIcon from '../components/icons/GenerateThoughtIcon'
import { getChildrenRanked } from '../selectors/getChildren'
import getThoughtById from '../selectors/getThoughtById'
import hasMulticursor from '../selectors/hasMulticursor'
import isCursorThought from '../selectors/isCursorThought'
import rootedParentOf from '../selectors/rootedParentOf'
import simplifyPath from '../selectors/simplifyPath'
import thoughtCursor from '../selectors/thoughtCursor'
import requestAiDisclosure from '../util/aiDisclosure'
import equalPath from '../util/equalPath'
import head from '../util/head'
import isAttribute from '../util/isAttribute'
import isDocumentEditable from '../util/isDocumentEditable'
import isURL from '../util/isURL'
import parentOf from '../util/parentOf'
import pathToContext from '../util/pathToContext'

/** Fetches the title of a webpage from its URL. */
const fetchWebpageTitle = async (url: string): Promise<string | null> => {
  // Ensure the URL has a protocol
  const fullUrl = url.startsWith('http') ? url : `https://${url}`

  const response = await fetch(fullUrl, {
    method: 'GET',
    mode: 'cors',
    headers: {
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
  })

  if (!response.ok) {
    return null
  }

  const html = await response.text()

  // Extract title from HTML
  const titleMatch = html.match(/<title[^>]*>([^<]*)<\/title>/i)
  if (titleMatch && titleMatch[1]) {
    // Decode HTML entities in the title content
    const rawTitle = titleMatch[1].trim()
    // Decode HTML entities manually for the most common ones
    const decodedTitle = rawTitle
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&nbsp;/g, ' ')

    // Replace < and > with ( and ) to avoid HTML tag conflicts in the thought system
    const cleanTitle = decodedTitle.replace(/</g, '(').replace(/>/g, ')')

    return cleanTitle
  }

  return null
}

/** Returns true when generating the thought at the given path will send context to the AI service. */
const generatesWithAi = (state: State, path: Path) => {
  const simplePath = simplifyPath(state, path)
  const thought = getThoughtById(state, head(simplePath))
  if (!thought || thought.generating) return false
  const firstChild = getChildrenRanked(state, thought.id)[0]
  return thought.value !== '' || !firstChild || !isURL(firstChild.value)
}

/** A thought whose value is being generated, captured from the pre-generation snapshot. */
interface GenerationTarget {
  simplePath: SimplePath
  thought: Thought
  /** The URL whose webpage title becomes the value, or null when the value is generated with AI. */
  url: string | null
}

/** Builds the indented outline of a thought's ancestors and siblings that is sent to the AI service, marking the thought with [x] and its context with []. Metaprogramming attributes are omitted from the siblings, since they configure the app rather than describe the user's thoughts. */
const buildInput = (state: State, { simplePath, thought }: GenerationTarget): string => {
  const ancestors = pathToContext(state, parentOf(simplePath))
  // Sibling attributes are omitted regardless of showHiddenThoughts, so that a view toggle cannot change what leaves
  // the device. The target is kept even when it is an attribute, otherwise the outline would have no [x] to replace.
  // Ancestors are not filtered: an attribute in the path to the target is the context the target actually lives in,
  // and dropping it would place the target under a parent that is not its own.
  const siblings = getChildrenRanked(state, head(rootedParentOf(state, simplePath))).filter(
    sibling => sibling.id === thought.id || !isAttribute(sibling.value),
  )
  const ancestorLines = ancestors.map((ancestor, index) => `${'  '.repeat(index)}[]${ancestor ? ` ${ancestor}` : ''}`)
  const siblingIndent = '  '.repeat(ancestors.length)
  const siblingLines = siblings.map(
    sibling => `${siblingIndent}${sibling.id === thought.id ? '[x]' : '[]'}${sibling.value ? ` ${sibling.value}` : ''}`,
  )
  return [...ancestorLines, ...siblingLines].join('\n')
}

/**
 * Generates a new value for the thought at each of the given paths and applies it to the thought. If a thought is
 * empty and its first child is a URL, the title of the webpage is fetched; otherwise the value is generated with AI.
 * Every thought that is generated with AI is sent in one request and one LLM completion, and every prompt is built
 * from the same pre-generation snapshot. Each thought is marked as generating while its request is in flight; the
 * stored value is left unchanged. Returns the new values in path order, or null for a thought that was not generated.
 *
 * Takes an explicit list of paths instead of reading thoughtCursor(state) so that it can be run for every thought of a
 * multiselect.
 * The caret at the end of the generated value is the caller's responsibility, since it applies to a single thought
 * and this may be one of many.
 */
const generateThoughtAtPathsActionCreator =
  (paths: Path[]): Thunk<Promise<(string | null)[]>> =>
  async (dispatch, getState) => {
    const state = getState()

    const targets = paths.map(path => {
      const simplePath = simplifyPath(state, path)
      const thought = getThoughtById(state, head(simplePath))
      // Do nothing if a generation is already in progress for this thought. Two overlapping runs would each restore
      // their own snapshot of the thought and race to edit it.
      if (!thought || thought.generating) return null
      const firstChild = getChildrenRanked(state, thought.id)[0]
      // Fetch the webpage title when the thought is empty and its first child is a URL. Otherwise generate with AI.
      const url = thought.value === '' && !!firstChild && isURL(firstChild.value) ? firstChild.value : null
      return { simplePath, thought, url } satisfies GenerationTarget
    })
    const activeTargets = targets.filter(target => target !== null)
    const titleTargets = activeTargets.filter(
      (target): target is GenerationTarget & { url: string } => target.url !== null,
    )
    const aiTargets = activeTargets.filter(target => target.url === null)

    if (aiTargets.length > 0 && !import.meta.env.VITE_AI_URL) {
      throw new Error('import.meta.env.VITE_AI_URL is not configured')
    }

    if (activeTargets.length === 0) return targets.map(() => null)

    // Mark as generating while the values are produced. The stored value is left unchanged so that undo reverts to
    // the original text rather than a pending placeholder, and so empty thoughts can show a display-only placeholder.
    dispatch(
      updateThoughts({
        thoughtIndexUpdates: Object.fromEntries(
          activeTargets.map(target => [
            target.thought.id,
            {
              ...target.thought,
              generating: true,
            },
          ]),
        ),
        lexemeIndexUpdates: {},
        local: false,
        remote: false,
        overwritePending: true,
      }),
    )

    /** Fetches the webpage title for a target, or an empty string when it cannot be fetched. */
    const generateTitle = async (target: GenerationTarget & { url: string }): Promise<string> => {
      try {
        const title = await fetchWebpageTitle(target.url)
        return title || ''
      } catch {
        dispatch(error({ value: 'Failed to fetch webpage title' }))
        return ''
      }
    }

    /** Generates every AI target in one request. Returns the original values when the request fails, so that the thoughts are restored. */
    const generateWithAi = async (): Promise<string[]> => {
      const originalValues = aiTargets.map(target => target.thought.value)
      if (aiTargets.length === 0) return originalValues

      try {
        const res = await fetch(`${import.meta.env.VITE_AI_URL!}/generateThought`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ inputs: aiTargets.map(target => buildInput(state, target)) }),
        })
        const response: unknown = await res.json()
        if (!response || typeof response !== 'object') {
          throw new Error('Invalid AI response')
        }
        const generatedThoughts = 'thoughts' in response ? response.thoughts : undefined
        const errorMessage = 'error' in response ? response.error : undefined
        if (typeof errorMessage === 'string') {
          if (res.status === 429) {
            dispatch(alert('Rate limit reached. Please try again later.'))
          } else {
            dispatch(error({ value: errorMessage }))
          }
          return originalValues
        }

        // The batch is applied all or nothing: a response that is missing a thought cannot be matched to the selection.
        if (
          !Array.isArray(generatedThoughts) ||
          generatedThoughts.length !== aiTargets.length ||
          generatedThoughts.some(thought => typeof thought !== 'string' || !thought.trim())
        ) {
          throw new Error('Invalid AI response')
        }
        return generatedThoughts.map(thought => (thought as string).trim())
      } catch {
        dispatch(error({ value: 'Failed to generate thought' }))
        return originalValues
      }
    }

    // Fetch webpage titles concurrently with the single AI request, so that the selection takes one round trip.
    const [titles, aiValues] = await Promise.all([Promise.all(titleTargets.map(generateTitle)), generateWithAi()])
    const valuesNew = new Map<ThoughtId, string>([
      ...titleTargets.map((target, index) => [target.thought.id, titles[index]] as const),
      ...aiTargets.map((target, index) => [target.thought.id, aiValues[index]] as const),
    ])

    return targets.map(target => {
      if (!target) return null
      const { simplePath, thought } = target
      const valueNew = valuesNew.get(thought.id)!

      const stateNew = getState()
      const thoughtPending = getThoughtById(stateNew, thought.id)
      // bail if the thought was deleted while its value was being generated
      if (!thoughtPending) return null

      const isCursor = isCursorThought(stateNew, thought.id)

      dispatch([
        // Restore the snapshot value and clear generating before applying the generated one. updateThoughts is not
        // undoable. An interleaved edit of this thought must be rolled back to the snapshot so editThought's oldValue
        // matches the lexeme, and generating must be cleared here because editThought no-ops when the generated value
        // equals the original. Both updates are dispatched in the same batch, so the restored snapshot is never
        // rendered.
        updateThoughts({
          thoughtIndexUpdates: {
            [thought.id]: {
              ...thoughtPending,
              value: thought.value,
              generating: false,
            },
          },
          lexemeIndexUpdates: {},
          local: false,
          remote: false,
          overwritePending: true,
        }),
        // editThought automatically sets Thought.generating to false
        editThought({
          cursorOffset: isCursor && !stateNew.isMulticursorExecuting ? valueNew.length : undefined,
          // a forced render would replace text that the user is typing into another thought in the meantime
          force: isCursor,
          oldValue: thought.value,
          newValue: valueNew,
          path: simplePath,
          // The generation completes whenever the request returns, not as part of a typing stream, so it must never
          // merge with a user edit that happens to be contiguous in the same direction.
          preventMerge: true,
        }),
      ])

      return valueNew
    })
  }

/** Generate a thought using AI. */
const generateThought = {
  id: 'generateThought',
  label: 'Generate Thought' as const,
  description: 'Generates a thought using AI.',
  // svg: Icon,
  keyboard: { key: 'g', meta: true, alt: true },
  gesture: 'ur',
  svg: GenerateThoughtIcon,
  multicursor: {
    // preventSetCursor is not needed: execMulticursor never moves the cursor, so the restore at the end of the loop
    // sets it to the path it is already on.
    execMulticursor: (cursors, dispatch, getState) => {
      /** Generates a thought for every selected thought in one request within a single undo bracket. */
      const generateAll = async () => {
        // Yield before opening the undo bracket. executeCommandWithMulticursor is synchronous: it opens its own
        // bracket, calls execMulticursor, and closes the bracket again as soon as it returns — long before any
        // generation completes. A bracket opened here synchronously would be closed by that same run, and every
        // generated thought would land outside it and cost the user another undo.
        await Promise.resolve()

        dispatch(setIsMulticursorExecuting({ value: true }))

        // finally rather than a bare await, so that a rejected request cannot skip the dispatch below and leave the
        // bracket open over subsequent edits.
        try {
          await dispatch(generateThoughtAtPathsActionCreator(cursors))
        } finally {
          dispatch(setIsMulticursorExecuting({ value: false }))
        }
      }

      /** Requests disclosure when any selected thought will use AI, then generates the full selection. */
      const generateAllWithDisclosure = () => {
        const usesAi = cursors.some(path => generatesWithAi(getState(), path))
        if (usesAi && requestAiDisclosure(generateAllWithDisclosure)) {
          dispatch(showModal({ id: 'aiDisclosure' }))
          return
        }
        return generateAll()
      }

      return generateAllWithDisclosure()
    },
  },
  // A thought already generating cannot be generated again. Checked here rather than in exec so that the invocation does not count as a success. Each multicursor thought already generating is skipped by generateThoughtAtPaths instead.
  canExecute: state => {
    const cursor = thoughtCursor(state)
    return (
      isDocumentEditable() && (hasMulticursor(state) || (!!cursor && !getThoughtById(state, head(cursor))?.generating))
    )
  },
  exec: async (dispatch, getState, e, commandContext) => {
    const state = getState()
    const cursor = thoughtCursor(state)!
    const thought = getThoughtById(state, head(cursor))

    if (!thought) return

    if (
      generatesWithAi(state, cursor) &&
      requestAiDisclosure(() => generateThought.exec(dispatch, getState, e, commandContext))
    ) {
      dispatch(showModal({ id: 'aiDisclosure' }))
      return
    }

    const [valueNew] = await dispatch(generateThoughtAtPathsActionCreator([cursor]))

    // place the caret after the generated value, unless the user has moved to another thought in the meantime
    if (valueNew !== null && equalPath(getState().cursor, cursor)) {
      dispatch(setCursor({ path: cursor, offset: valueNew.length }))
    }
  },
} satisfies Command

export default generateThought
