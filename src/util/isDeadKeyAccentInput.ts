/** The accents that macOS composes for its Option dead keys on the US layout: Option + N, E, U, I, and `. */
const DEAD_KEY_ACCENTS = new Set(['˜', '´', '¨', 'ˆ', '`'])

/** Returns true if the event inserts the lone accent of a dead key, which macOS composes before the key that completes it, e.g. ˜ for Option + N. */
const isDeadKeyAccentInput = (e: Event): boolean =>
  e instanceof InputEvent &&
  e.isComposing &&
  e.inputType === 'insertCompositionText' &&
  e.data !== null &&
  DEAD_KEY_ACCENTS.has(e.data)

export default isDeadKeyAccentInput
