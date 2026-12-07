import { ALERT_THOUGHT_MAX_WIDTH_RATIO, APPROXIMATE_CHAR_WIDTH_EM, ELLIPSIZE_MAX_CHARS } from '../constants'

/**
 * Returns how many characters of a thought an alert shows, for ellipsize. Every thought in an alert gets the same
 * budget, so two long thoughts are cut to the same length.
 * - The budget is about ALERT_THOUGHT_MAX_WIDTH_RATIO of the screen width.
 * - Characters are counted with APPROXIMATE_CHAR_WIDTH_EM instead of measured, so the budget causes no layout.
 * - It is never below ELLIPSIZE_MAX_CHARS, so a narrow screen shows as much as ellipsize does by default.
 */
const getAlertCharLimit = ({
  innerWidth,
  fontSize,
}: {
  /** Width of the screen in px, from viewportStore. */
  innerWidth: number
  /** Font size in px, from state.fontSize. */
  fontSize: number
}): number =>
  Math.max(
    ELLIPSIZE_MAX_CHARS,
    Math.floor((innerWidth * ALERT_THOUGHT_MAX_WIDTH_RATIO) / (APPROXIMATE_CHAR_WIDTH_EM * fontSize)),
  )

export default getAlertCharLimit
