import { FC } from 'react'
import { css } from '../../styled-system/css'
import type { AlertPart } from '../@types/Alert'
import toVisibleText from '../util/toVisibleText'
import Link from './Link'

/** A thought piece with the quotes that surround it in the message, so they render together. */
type QuotedThought = Exclude<AlertPart, string> & { before: string; after: string }

/**
 * Moves a quote that touches a thought out of the neighboring text and into the thought. The quote then stays on the
 * same line as the thought, and stays visible when the thought is cut.
 */
const attachQuotes = (parts: AlertPart[]): (string | QuotedThought)[] =>
  parts.map((part, i) => {
    if (typeof part !== 'string') {
      const prev = parts[i - 1]
      const next = parts[i + 1]
      return {
        ...part,
        // A lone '"' between two thoughts belongs to the thought before it, so it is not drawn twice.
        before:
          typeof prev === 'string' && prev.endsWith('"') && !(prev === '"' && typeof parts[i - 2] === 'object')
            ? '"'
            : '',
        after: typeof next === 'string' && next.startsWith('"') ? '"' : '',
      }
    }
    const prevIsThought = i > 0 && typeof parts[i - 1] !== 'string'
    const nextIsThought = i < parts.length - 1 && typeof parts[i + 1] !== 'string'
    const start = prevIsThought && part.startsWith('"') ? 1 : 0
    const end = nextIsThought && part.endsWith('"') ? part.length - 1 : part.length
    return part.slice(start, Math.max(start, end))
  })

/**
 * Renders an alert message built with `alertMessage` as ordinary wrapping text. Each thought is shown in full when it fits
 * on one line. A thought longer than one line is cut with an ellipsis at the end of that line, so the text around it
 * always stays visible.
 */
const AlertMessage: FC<{ parts: AlertPart[] }> = ({ parts }) => (
  <span
    // Notification lifts its 30em cap on alert content that contains this line, so the text can use the full screen width.
    data-alert-line
    className={css({ display: 'block', minWidth: 0 })}
  >
    {attachQuotes(parts).map((part, i) =>
      typeof part === 'string' ? (
        part
      ) : (
        <span
          key={i}
          // The thought and its quotes wrap as one word, and are never wider than the alert.
          className={css({ display: 'inline-flex', maxWidth: '100%', whiteSpace: 'nowrap' })}
        >
          {part.before}
          <span
            data-testid='alert-thought'
            className={css({ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' })}
          >
            {part.simplePath ? (
              <Link
                simplePath={part.simplePath}
                label={toVisibleText(part.thought) || 'empty thought'}
                style={{ cursor: 'pointer', textDecoration: 'underline' }}
              />
            ) : (
              toVisibleText(part.thought)
            )}
          </span>
          {part.after}
        </span>
      ),
    )}
  </span>
)

export default AlertMessage
