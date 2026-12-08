import type { AlertPart } from '../@types/Alert'
import {
  ALERT_MAX_WIDTH_RATIO,
  ALERT_THOUGHT_CUT_STEP,
  APPROXIMATE_CHAR_WIDTH_EM,
  ELLIPSIZE_MAX_CHARS,
} from '../constants'
import alertMessageText from './alertMessageText'
import ellipsize from './ellipsize'
import toVisibleText from './toVisibleText'

/**
 * Cuts the thoughts in an alert message only as much as it takes to fit the message on one line, and returns every
 * thought as visible text (see toVisibleText).
 * - A message that fits on one line is returned in full.
 * - Otherwise every thought is cut to the same length, starting at 90% of the longest thought.
 * - Each attempt that still does not fit cuts ALERT_THOUGHT_CUT_STEP more of the longest thought.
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
  }: {
    /** Width of the screen in px, from viewportStore. */
    innerWidth: number
    /** Font size in px, from state.fontSize. */
    fontSize: number
  },
): AlertPart[] => {
  /** How many characters fit on one line of the alert. */
  const maxChars = Math.floor((innerWidth * ALERT_MAX_WIDTH_RATIO) / (APPROXIMATE_CHAR_WIDTH_EM * fontSize))

  /** Returns the message with every thought cut to at most charLimit characters, or in full if charLimit is omitted. */
  const cutThoughts = (charLimit?: number): AlertPart[] =>
    parts.map(part =>
      typeof part === 'string'
        ? part
        : {
            ...part,
            thought: charLimit === undefined ? toVisibleText(part.thought) : ellipsize(part.thought, charLimit),
          },
    )

  /** Returns true if the message fits on one line. */
  const fits = (message: AlertPart[]) => Array.from(alertMessageText(message)).length <= maxChars

  const full = cutThoughts()
  if (fits(full)) return full

  const longest = Math.max(0, ...full.map(part => (typeof part === 'string' ? 0 : Array.from(part.thought).length)))

  // Steps through 90%, 80% … 10% of the longest thought. Counting steps instead of adding up ratios avoids floating
  // point drift such as 0.1 + 0.2.
  const steps = Math.round(1 / ALERT_THOUGHT_CUT_STEP)
  for (let step = 1; step < steps; step++) {
    const charLimit = Math.max(ELLIPSIZE_MAX_CHARS, Math.floor(longest * (1 - step * ALERT_THOUGHT_CUT_STEP)))
    const cut = cutThoughts(charLimit)
    if (fits(cut) || charLimit === ELLIPSIZE_MAX_CHARS) return cut
  }

  return cutThoughts(ELLIPSIZE_MAX_CHARS)
}

export default ellipsizeAlertThoughts
