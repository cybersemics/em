import { PropsWithChildren } from 'react'
import { css } from '../../../styled-system/css'

/** Presents a dialog header row; its caller composes the title and controls. */
const DialogHeader = ({ children }: PropsWithChildren) => (
  <div
    className={css({
      position: 'relative',
      display: 'flex',
      alignItems: 'center',
      paddingInline: '16px',
      paddingTop: '16px',
      paddingBottom: '8px',
      lg: { gap: '0.5rem' },
    })}
  >
    {children}
  </div>
)

export default DialogHeader
