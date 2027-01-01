import _ from 'lodash'
import pluralize from 'pluralize'
import SimplePath from '../@types/SimplePath'
import State from '../@types/State'
import Thought from '../@types/Thought'
import ThoughtId from '../@types/ThoughtId'
import Thunk from '../@types/Thunk'
import { EM_TOKEN } from '../constants'
import findDescendant from '../selectors/findDescendant'
import getContexts from '../selectors/getContexts'
import getThoughtById from '../selectors/getThoughtById'
import thoughtToPath from '../selectors/thoughtToPath'
import { registerActionMetadata } from '../util/actionMetadata.registry'
import ellipsize from '../util/ellipsize'
import hashThought from '../util/hashThought'
import head from '../util/head'
import isAttribute from '../util/isAttribute'
import isDivider from '../util/isDivider'
import isVisibleContext from '../util/isVisibleContext'
import reducerFlow from '../util/reducerFlow'
import stripTags from '../util/stripTags'
import alert from './alert'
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

  // The Lexeme ignores the plurality of most phrases but not all, e.g. "blue titmice" is a different Lexeme from
  // "blue titmouse". In that case use the new text as is, so that the variation still shares the Lexeme.
  const text = hashThought(numbered) === hashThought(newCore) ? numbered : newCore

  const cased = letterCase(core) === letterCase(oldCore) ? text : toLetterCase(text, letterCase(core))

  return prefix + cased + suffix
}

/** Returns true if a thought must not be renamed from the context view of another thought: em's own thoughts, such as /EM/Settings, which the app looks up by value, and thoughts whose text the user cannot edit. */
const isProtected = (state: State, { id, parentId }: Thought) =>
  thoughtToPath(state, id)[0] === EM_TOKEN ||
  !!findDescendant(state, id, '=readonly') ||
  !!findDescendant(state, id, '=uneditable') ||
  !!findDescendant(state, parentId, '=options')

/** Gets the new value of every other thought that shares the Lexeme of the edited thought and is listed in its context view. Thoughts that are not loaded, that are protected, or whose value would not change, are omitted. Returns an empty list if the edit does not change the text of the thought, e.g. only its punctuation. */
const getRenames = (
  state: State,
  { id: editedId, oldValue, newValue }: { id: ThoughtId; oldValue: string; newValue: string },
): { id: ThoughtId; oldValue: string; newValue: string }[] =>
  [oldValue, newValue].some(value => isAttribute(value) || isDivider(value)) ||
  textCore(oldValue) === textCore(newValue)
    ? []
    : getContexts(state, oldValue)
        .filter(id => id !== editedId && isVisibleContext(state, id))
        .flatMap(id => {
          const thought = getThoughtById(state, id)
          if (!thought || isProtected(state, thought)) return []
          const value = renameVariation(thought.value, { oldValue, newValue })
          return value === thought.value ? [] : [{ id, oldValue: thought.value, newValue: value }]
        })

/** Describes a rename of the given number of thoughts, the edited one included, to a new value, shortened so that a long thought does not fill the screen. Used by the alert and as the label of the undo step. */
const renamedLabel = (count: number, newValue: string) =>
  `Renamed ${pluralize('thought', count, true)} to ${ellipsize(newValue)}`

/** Edits a thought and renames every other thought that shares its Lexeme, keeping each one's variation. This is how a thought whose context view is open is edited. */
const renameLexeme = (
  state: State,
  {
    cursorOffset,
    newValue,
    path,
  }: {
    /** The caret offset in the edited thought, so that it is included in the undo patch. */
    cursorOffset?: number
    /** The new value of the edited thought. */
    newValue: string
    /** The path of the edited thought. */
    path: SimplePath
  },
) => {
  const thought = getThoughtById(state, head(path))
  if (!thought) return state

  const renames = getRenames(state, { id: thought.id, oldValue: thought.value, newValue })

  return reducerFlow([
    editThought({ cursorOffset, oldValue: thought.value, newValue, path }),
    ...renames.map(
      rename => (state: State) =>
        editThought(state, {
          oldValue: rename.oldValue,
          newValue: rename.newValue,
          path: thoughtToPath(state, rename.id),
        }),
    ),
    renames.length > 0
      ? alert({
          // Do not follow the ellipsis of a shortened thought with a period.
          value: renamedLabel(renames.length + 1, newValue).replace(/(?<!\.\.\.)$/, '.'),
        })
      : null,
  ])(state)
}

/** Action-creator for renameLexeme. Labels the undo step with what the rename did, so that Undo and Redo say it as the alert did. */
export const renameLexemeActionCreator =
  (payload: Parameters<typeof renameLexeme>[1]): Thunk =>
  (dispatch, getState) => {
    const state = getState()
    const thought = getThoughtById(state, head(payload.path))
    const renames = thought
      ? getRenames(state, { id: thought.id, oldValue: thought.value, newValue: payload.newValue })
      : []
    dispatch({
      type: 'renameLexeme',
      ...payload,
      undoLabel: renames.length > 0 ? renamedLabel(renames.length + 1, payload.newValue) : 'Rename',
    })
  }

export default _.curryRight(renameLexeme)

// Register this action's metadata
registerActionMetadata('renameLexeme', {
  undoable: true,
  isNavigation: false,
})
