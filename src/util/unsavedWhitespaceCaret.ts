import State from '../@types/State'
import noteValue from '../selectors/noteValue'
import pathToThought from '../selectors/pathToThought'
import editableSyncStore from '../stores/editableSyncStore'
import trimHtml from './trimHtml'

/**
 * Matches the whitespace that trimHtml removes from either end of a value, in the text rather than the HTML: everything
 * that \s matches, including Unicode spaces such as the ideographic space, except the no-break space. That one is
 * kept by trimHtml because the HTML holds it as &nbsp;, which \s does not match, while textContent holds it as U+00A0.
 */
const REGEX_LEADING_WHITESPACE = /^[^\S\u00a0]+/
const REGEX_BOUNDARY_WHITESPACE = /^[^\S\u00a0]+|[^\S\u00a0]+$/g

/** Returns where to place the caret if the cursor's editable, or its note's while the caret is on the note, shows whitespace at either end that was never saved, or null if it shows its saved value. A thought's value and a note's are saved trimmed, so whitespace typed at either end of either is no undo step of its own (#6347). Undo discards it first. */
const unsavedWhitespaceCaret = (state: State): { cursorOffset: number } | { noteOffset: number } | null => {
  if (!state.cursor) return null
  const thought = pathToThought(state, state.cursor)
  // Only the last thing done is discarded: an input that changed nothing saved, with no undoable action since. Moving
  // to another editable is undoable navigation, so the input was in the cursor's editable. Whitespace left by an input
  // that did change the saved value, such as the space before "y" in " yx" or after deleting the first word, goes with
  // that input's own undo step.
  const { unsavedInput } = editableSyncStore.getState()
  if (!thought || unsavedInput?.undoPatches !== state.undoPatches) return null
  const editable = document.querySelector(
    state.noteFocus
      ? `[aria-label="note-editable"][data-thought-id="${thought.id}"]`
      : `[aria-label="editable-${thought.id}"]`,
  )
  const saved = state.noteFocus ? noteValue(state, state.cursor) : thought.value
  if (!editable || saved === null) return null

  const html = editable.innerHTML
  if (html === saved || trimHtml(html) !== saved) return null

  // The caret where the input left it rather than where it is now, as Undo restores the caret of a saved edit. The text
  // is the same as it was then, since any later input either replaced the record or cleared it. Counted in the saved
  // text: less the leading whitespace that is discarded, and no further than its end.
  const text = editable.textContent ?? ''
  const leadingWhitespace = text.match(REGEX_LEADING_WHITESPACE)?.[0].length ?? 0
  const offset = unsavedInput.offset ?? text.length
  const caret = Math.min(Math.max(0, offset - leadingWhitespace), text.replace(REGEX_BOUNDARY_WHITESPACE, '').length)
  return state.noteFocus ? { noteOffset: caret } : { cursorOffset: caret }
}

export default unsavedWhitespaceCaret
