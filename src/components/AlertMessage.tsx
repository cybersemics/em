import { FC } from 'react'
import { useSelector } from 'react-redux'
import type { AlertPart } from '../@types/Alert'
import viewportStore from '../stores/viewportStore'
import ellipsize from '../util/ellipsize'
import getAlertCharLimit from '../util/getAlertCharLimit'
import Link from './Link'

/**
 * Renders an alert message built with `alertMessage` as ordinary wrapping text.
 * - A thought flows inline with the text around it, so it starts mid-line and wraps between words.
 * - Every thought is cut to the same character budget from getAlertCharLimit, which grows with the screen width.
 * - Only thoughts are cut, so the rest of the message always stays visible.
 */
const AlertMessage: FC<{ parts: AlertPart[] }> = ({ parts }) => {
  const innerWidth = viewportStore.useSelector(state => state.innerWidth)
  const fontSize = useSelector(state => state.fontSize)
  const charLimit = getAlertCharLimit({ innerWidth, fontSize })

  return (
    <span>
      {parts.map((part, i) =>
        typeof part === 'string' ? (
          part
        ) : part.simplePath ? (
          <Link
            key={i}
            simplePath={part.simplePath}
            label={ellipsize(part.thought, charLimit) || 'empty thought'}
            style={{ cursor: 'pointer', textDecoration: 'underline' }}
          />
        ) : (
          <span key={i} data-testid='alert-thought'>
            {ellipsize(part.thought, charLimit)}
          </span>
        ),
      )}
    </span>
  )
}

export default AlertMessage
