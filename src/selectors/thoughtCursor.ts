import Path from '../@types/Path'
import State from '../@types/State'
import noteComponentOwner from './noteComponentOwner'
import noteOwner from './noteOwner'

/**
 * Returns the cursor as the thought it is on: the cursor itself, or, for a cursor in a note, the thought the note belongs to (see noteOwner).
 *
 * Read it wherever the caret in a note should act or be laid out as the caret on its thought, which is how a note has always behaved: commands such as Delete or Move Thought Down act on the thought, and autofocus, expansion and breadcrumbs are those of the thought. Read state.cursor where the caret's own text matters, such as formatting, or where the cursor is set or compared (#5491).
 */
const thoughtCursor = (state: State): Path | null =>
  // With hidden thoughts shown, a literal note's text is rendered as a row of its own, and is a thought like any other.
  // A path-based or inherited note is still rendered by the Note component within its thought's row.
  (state.showHiddenThoughts ? noteComponentOwner(state, state.cursor) : noteOwner(state, state.cursor)) ?? state.cursor

export default thoughtCursor
