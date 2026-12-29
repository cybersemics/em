import type { AlertPart } from '../@types/Alert'

/** Shown in place of a thought whose value could not be found, such as a cursor that points at a missing thought. */
const UNKNOWN_THOUGHT = 'Unknown Thought'

/** Shown in place of a thought whose value is empty. */
const EMPTY_THOUGHT = 'empty thought'

/** A piece passed to composeAlert. A thought value may be undefined, as returned by headValue for a missing thought. */
type AlertPartInput = string | { thought: string | undefined; simplePath?: Extract<AlertPart, object>['simplePath'] }

/** Fills in a missing thought value with UNKNOWN_THOUGHT. */
const toAlertPart = (part: AlertPartInput): AlertPart =>
  typeof part === 'string' ? part : { ...part, thought: part.thought ?? UNKNOWN_THOUGHT }

/** Whether a piece is a thought with an empty value. */
const isEmptyThought = (part: AlertPart | undefined): boolean => typeof part === 'object' && part.thought === ''

/**
 * Names every empty thought "empty thought" and drops the quotes around it, since the name is not the thought's text.
 * An empty thought without a simplePath becomes plain text, so it is never cut with an ellipsis. One with a simplePath
 * stays a thought piece so that it still renders as a link, which AlertMessage labels "empty thought".
 */
const nameEmptyThoughts = (parts: AlertPart[]): AlertPart[] =>
  parts.map((part, i) => {
    /** Whether the thought at index j is empty and has a quote directly on each side. */
    const isQuotedEmpty = (j: number) => {
      const before = parts[j - 1]
      const after = parts[j + 1]
      return (
        isEmptyThought(parts[j]) &&
        typeof before === 'string' &&
        before.endsWith('"') &&
        typeof after === 'string' &&
        after.startsWith('"')
      )
    }
    if (typeof part === 'string') {
      const start = isQuotedEmpty(i - 1) ? 1 : 0
      const end = isQuotedEmpty(i + 1) ? part.length - 1 : part.length
      return start === 0 && end === part.length ? part : part.slice(start, end)
    }
    return isEmptyThought(part) && !part.simplePath ? EMPTY_THOUGHT : part
  })

/**
 * A tagged template that builds an alert message from pieces. Interpolate a thought value as `{ thought: value }` so that
 * AlertMessage can shrink it with an ellipsis, and the surrounding text stays visible. A thought value of undefined, as
 * returned by headValue for a missing thought, is shown as "Unknown Thought". An empty thought value is shown as
 * "empty thought", without the quotes around it. Adjacent text is merged, and empty text is dropped. An interpolated
 * array of pieces, such as one returned by another composeAlert, is spliced in.
 *
 * @example
 * composeAlert`Drop to remove ${{ thought: value }} from favorites`
 * // ['Drop to remove ', { thought: value }, ' from favorites']
 */
const composeAlert = (strings: TemplateStringsArray, ...values: (AlertPartInput | AlertPart[])[]): AlertPart[] =>
  nameEmptyThoughts(
    strings.flatMap((text, i): AlertPart[] =>
      i < values.length ? [text, ...[values[i]].flat().map(toAlertPart)] : [text],
    ),
  ).reduce<AlertPart[]>((parts, part) => {
    const last = parts[parts.length - 1]
    return part === ''
      ? parts
      : typeof part === 'string' && typeof last === 'string'
        ? [...parts.slice(0, -1), last + part]
        : [...parts, part]
  }, [])

export default composeAlert
