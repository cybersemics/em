import _ from 'lodash'
import pluralize from 'pluralize'
import Path from '../@types/Path'
import State from '../@types/State'
import ThoughtId from '../@types/ThoughtId'
import Thunk from '../@types/Thunk'
import getContexts from '../selectors/getContexts'
import getThoughtById from '../selectors/getThoughtById'
import isContextViewActive from '../selectors/isContextViewActive'
import thoughtToPath from '../selectors/thoughtToPath'
import { isNavigation, registerActionMetadata } from '../util/actionMetadata.registry'
import head from '../util/head'
import isAttribute from '../util/isAttribute'
import isDivider from '../util/isDivider'
import isVisibleContext from '../util/isVisibleContext'
import reducerFlow from '../util/reducerFlow'
import stripTags from '../util/stripTags'
import toVisibleText from '../util/toVisibleText'
import { alertActionCreator as alert } from './alert'
import editThought from './editThought'

/** The letter case of a word or phrase. A phrase with no letters, or with a mix that is none of the others, is mixed. */
type LetterCase = 'lower' | 'upper' | 'title' | 'mixed'

/** Splits a value into the leading and trailing characters that the Lexeme ignores (emoji, punctuation, whitespace, formatting tags and character entities such as &lt;) and the text between them. A character entity is matched whole, so that its letters are never taken for the text. */
const splitAffixes = (value: string) => {
  const prefix = value.match(/^(?:<[^>]*>|&(?:#\d+|#x[\da-f]+|\w+);|[^\p{L}\p{N}])*/iu)![0]
  const rest = value.slice(prefix.length)
  const suffix = rest.match(/(?:<[^>]*>|&(?:#\d+|#x[\da-f]+|\w+);|[^\p{L}\p{N}])*$/iu)![0]
  return { prefix, core: rest.slice(0, rest.length - suffix.length), suffix }
}

/** Gets the text of a value without its affixes and without formatting tags. Tags inside the text, such as a bolded part of a word, are dropped, so that a closing tag is never copied into another thought without its opening tag. */
const textCore = (value: string) => stripTags(splitAffixes(value).core)

/** Gets the letter case of a string from its letters alone. */
const letterCase = (s: string): LetterCase => {
  const letters = s.replace(/[^\p{L}]/gu, '')
  return !letters
    ? 'mixed'
    : letters === letters.toLowerCase()
      ? 'lower'
      : letters === letters.toUpperCase() && letters.length > 1
        ? 'upper'
        : letters[0] === letters[0].toUpperCase() && letters.slice(1) === letters.slice(1).toLowerCase()
          ? 'title'
          : 'mixed'
}

/** Converts a string to the given letter case. Title case capitalizes the first letter, and lowercases the rest only if they were all uppercase. */
const toLetterCase = (s: string, target: LetterCase): string => {
  if (target === 'lower') return s.toLowerCase()
  if (target === 'upper') return s.toUpperCase()
  if (target === 'mixed') return s
  const rest = letterCase(s) === 'upper' ? s.toLowerCase() : s
  return rest.replace(/\p{L}/u, letter => letter.toUpperCase())
}

/**
 * Returns true if the word or phrase is plural, i.e. it singularizes to something else. Uncountable words such as
 * "sheep" count as singular. The built-in pluralize.isPlural counts them as plural, which would make renameVariation
 * drop the plural of a variation like "fishes" when the edited thought is "fish".
 */
const isPlural = (s: string) => pluralize.singular(s.toLowerCase()) !== s.toLowerCase()

/**
 * Renames a variation of a Lexeme. The text that changed from oldValue to newValue replaces the variation's own text,
 * which keeps the form that made it a variation rather than an exact copy: its leading and trailing emoji, punctuation
 * and formatting, its plurality, and its letter case, wherever it differs from the edited thought's.
 */
const renameVariation = (value: string, { oldValue, newValue }: { oldValue: string; newValue: string }): string => {
  const { prefix, suffix } = splitAffixes(value)
  const core = textCore(value)
  const oldCore = textCore(oldValue)
  const newCore = textCore(newValue)
  if (!core || !newCore) return value

  const numbered =
    isPlural(core) === isPlural(oldCore)
      ? newCore
      : isPlural(core)
        ? pluralize.plural(newCore)
        : pluralize.singular(newCore)

  const cased = letterCase(core) === letterCase(oldCore) ? numbered : toLetterCase(numbered, letterCase(core))

  return prefix + cased + suffix
}

/** Gets the new value of each thought that shares the Lexeme of oldValue and is listed in the context view, other than the edited thought. Thoughts that are not loaded, or whose value would not change, are omitted. */
const getRenames = (
  state: State,
  { thoughtId, oldValue, newValue }: { thoughtId: ThoughtId; oldValue: string; newValue: string },
): { id: ThoughtId; oldValue: string; newValue: string }[] =>
  // When the old and new values hash to the same key, the edited thought is still in the Lexeme, so it is excluded here.
  getContexts(state, oldValue)
    .filter(id => id !== thoughtId && isVisibleContext(state, id))
    .flatMap(id => {
      const thought = getThoughtById(state, id)
      if (!thought) return []
      const value = renameVariation(thought.value, { oldValue, newValue })
      return value === thought.value ? [] : [{ id, oldValue: thought.value, newValue: value }]
    })

/** Renames every other thought that shares the Lexeme of an edited thought's old value, keeping each one's variation. */
const renameLexeme = (
  state: State,
  {
    thoughtId,
    oldValue,
    newValue,
  }: {
    /** The thought that was edited, which already has the new value. */
    thoughtId: ThoughtId
    /** The value of the edited thought before editing began. */
    oldValue: string
    /** The value of the edited thought when editing ended. */
    newValue: string
  },
) =>
  reducerFlow(
    getRenames(state, { thoughtId, oldValue, newValue }).map(
      rename => (state: State) =>
        editThought(state, {
          oldValue: rename.oldValue,
          newValue: rename.newValue,
          path: thoughtToPath(state, rename.id),
        }),
    ),
  )(state)

/**
 * When editing of a thought whose context view is open ends, renames every other thought that shares its Lexeme, shows
 * an alert with an Undo link, and folds the edits made while editing into the rename's undo step, so that a single undo
 * restores every thought. Does nothing when the context view is closed.
 */
export const renameLexemeActionCreator =
  ({
    path,
    oldValue,
    newValue,
    undoPatchCount,
  }: {
    /** The path of the edited thought. */
    path: Path
    /** The value of the edited thought before editing began. */
    oldValue: string
    /** The value of the edited thought when editing ended. */
    newValue: string
    /** The number of undo patches before editing began. */
    undoPatchCount: number
  }): Thunk =>
  (dispatch, getState) => {
    const state = getState()
    if (
      !isContextViewActive(state, path) ||
      [oldValue, newValue].some(value => isAttribute(value) || isDivider(value)) ||
      textCore(oldValue) === textCore(newValue)
    ) {
      return
    }

    const thoughtId = head(path)
    const renames = getRenames(state, { thoughtId, oldValue, newValue })
    if (!renames.length) return

    // The edits made while editing are folded into the rename's undo step only if nothing else was done in the meantime.
    const sessionPatches = state.undoPatches.slice(undoPatchCount)
    const mergePrevious =
      undoPatchCount <= state.undoPatches.length &&
      sessionPatches.every(patch =>
        patch.metadata.actionTypes.every(type => type === 'editThought' || isNavigation(type)),
      )
        ? sessionPatches.length
        : 0

    dispatch({ type: 'renameLexeme', thoughtId, oldValue, newValue, mergePrevious, undoLabel: 'Rename' })
    dispatch((dispatch, getState) =>
      dispatch(
        alert(`Renamed ${pluralize('thought', renames.length + 1, true)} to ${toVisibleText(newValue)}.`, {
          undoPatchCount: getState().undoPatches.length,
        }),
      ),
    )
  }

export default _.curryRight(renameLexeme)

// Register this action's metadata
registerActionMetadata('renameLexeme', {
  undoable: true,
  isNavigation: false,
})
