import State from '../@types/State'
import stripTags from '../util/stripTags'

/** Returns true if the last undo patch is a formatting-only edit, inferred from its diff operations.
 * A formatting patch changes a thought's value without changing its plain text content.
 * This is detected by finding an operation that restores a thoughtIndex value where
 * stripTags(restored_value) === stripTags(current_value) — same plain text, different HTML.
 * Letter case changes (e.g. "hello" → "HELLO") are also treated as formatting since they do not
 * add or remove content, only change its presentation. */
const isLastUndoFormatting = (state: State): boolean =>
  !!state.undoPatches[state.undoPatches.length - 1]?.ops.some(op => {
    const match = op.path.match(/^\/thoughts\/thoughtIndex\/([^/]+)\/value$/)
    if (!match) return false
    const id = match[1]
    const currentValue = state.thoughts.thoughtIndex[id]?.value
    if (currentValue === undefined || !('value' in op) || op.value === undefined) return false
    const restoredPlain = stripTags(op.value as string)
    const currentPlain = stripTags(currentValue)
    return restoredPlain === currentPlain || restoredPlain.toLowerCase() === currentPlain.toLowerCase()
  })

export default isLastUndoFormatting
