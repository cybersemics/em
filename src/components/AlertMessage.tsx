import { FC, useMemo } from 'react'
import { useSelector } from 'react-redux'
import type { AlertPart } from '../@types/Alert'
import viewportStore from '../stores/viewportStore'
import ellipsizeAlertThoughts from '../util/ellipsizeAlertThoughts'
import Link from './Link'

/**
 * Renders an alert message built with `alertMessage` as ordinary wrapping text.
 * - A thought flows inline with the text around it.
 * - Thoughts are cut by ellipsizeAlertThoughts only as much as the message needs to fit on one line.
 * - Every thought is cut to the same length.
 * - Only thoughts are cut, so the rest of the message always stays visible.
 */
const AlertMessage: FC<{ parts: AlertPart[] }> = ({ parts }) => {
  const innerWidth = viewportStore.useSelector(state => state.innerWidth)
  const fontSize = useSelector(state => state.fontSize)
  const visibleParts = useMemo(
    () => ellipsizeAlertThoughts(parts, { innerWidth, fontSize }),
    [parts, innerWidth, fontSize],
  )

  return (
    <span>
      {visibleParts.map((part, i) =>
        typeof part === 'string' ? (
          part
        ) : part.simplePath ? (
          <Link
            key={i}
            simplePath={part.simplePath}
            label={part.thought || 'empty thought'}
            style={{ cursor: 'pointer', textDecoration: 'underline' }}
          />
        ) : (
          <span key={i} data-testid='alert-thought'>
            {part.thought}
          </span>
        ),
      )}
    </span>
  )
}

export default AlertMessage
