import type { AlertPart } from '../@types/Alert'
import { ALERT_MAX_WIDTH_RATIO, APPROXIMATE_CHAR_WIDTH_EM, ELLIPSIZE_MAX_CHARS } from '../constants'
import ellipsize from './ellipsize'
import toVisibleText from './toVisibleText'

/**
 * Cuts the thoughts in an alert message only as much as it takes to fit the message on one line, and returns every
 * thought as visible text (see toVisibleText).
 * - A message that fits on one line is returned in full.
 * - Otherwise every thought is cut to the same length: the longest that still fits, found by binary search.
 * - A thought is never cut below ELLIPSIZE_MAX_CHARS. If the message still does not fit at that length, it wraps.
 *
 * The line length is estimated from the screen width and APPROXIMATE_CHAR_WIDTH_EM instead of measured, so it causes
 * no layout.
 */
const ellipsizeAlertThoughts = (
  parts: AlertPart[],
  {
    innerWidth,
    fontSize,
    maxWidth = Infinity,
  }: {
    /** Width of the screen in px, from viewportStore. */
    innerWidth: number
    /** Font size in px, from state.fontSize. */
    fontSize: number
    /** Width the alert text is capped at in px, if it stops short of the screen. */
    maxWidth?: number
  },
): AlertPart[] => {
  /** How many characters fit on one line of the alert. */
  const maxLineChars = Math.floor(
    Math.min(innerWidth * ALERT_MAX_WIDTH_RATIO, maxWidth) / (APPROXIMATE_CHAR_WIDTH_EM * fontSize),
  )

  /** Returns the message with every thought cut to at most charLimit characters, or in full if charLimit is omitted. */
  const ellipsizeThoughts = (charLimit?: number): AlertPart[] =>
    parts.map(part =>
      typeof part === 'string'
        ? part
        : {
            ...part,
            thought: charLimit === undefined ? toVisibleText(part.thought) : ellipsize(part.thought, charLimit),
          },
    )

  /** Returns true if the message fits on one line, counting the characters of the plain text that AlertMessage renders. */
  const fitsOnOneLine = (message: AlertPart[]) =>
    Array.from(message.map(part => (typeof part === 'string' ? part : toVisibleText(part.thought))).join('')).length <=
    maxLineChars

  const fullMessage = ellipsizeThoughts()
  // Return the full message without ellipsizing if it fits on one line.
  if (fitsOnOneLine(fullMessage)) return fullMessage

  // find the longest thought's length to set the initial upper bound for the thought character limit before ellipsizing.
  // Ideally, the length of thought before ellipsizing should be consistent if there are multiple thought in an alert.
  // This is to prevent one thought from being disproportionately truncated compared to others.
  const longestThoughtLength = Math.max(
    0,
    ...fullMessage.map(part => (typeof part === 'string' ? 0 : Array.from(part.thought).length)),
  )

  // Since the full message doesn't fit on a single line, the goal is to
  // find the maximum thought length that can still fit within the full width.
  // Binary search is used to figure this out.

  // In each iteration, it checks whether the rendered text exceeds the available width
  // with the current thought character limit. It also checks whether too many characters
  // are being ellipsized while there's still room to show more text.

  // The iteration stops once it finds the optimal render: showing as many thought
  // characters as possible without exceeding the full width, or reaching
  // the minimum ellipsized character limit.

  let minLimit = ELLIPSIZE_MAX_CHARS
  let maxLimit = longestThoughtLength - 1
  while (minLimit < maxLimit) {
    const candidateLimit = Math.ceil((minLimit + maxLimit) / 2)
    // Check whether the message fits when each thought is ellipsized to the candidate limit.
    if (fitsOnOneLine(ellipsizeThoughts(candidateLimit))) minLimit = candidateLimit
    else maxLimit = candidateLimit - 1
  }

  return ellipsizeThoughts(minLimit)
}

export default ellipsizeAlertThoughts
