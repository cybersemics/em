import { FC, PropsWithChildren, useState } from 'react'
import { ErrorBoundary, FallbackProps, getErrorMessage } from 'react-error-boundary'
import { css, cx } from '../../styled-system/css'
import { anchorButtonRecipe, invalidOptionRecipe } from '../../styled-system/recipes'
import { token } from '../../styled-system/tokens'
import debugLog from '../util/debugLog'
import fastClick from '../util/fastClick'

/** A triangular toggle component. */
const Toggle: FC<{ expand?: boolean; title?: string } & PropsWithChildren> = ({ children, title }) => {
  const [expanded, setExpanded] = useState(false)

  return (
    <div>
      <div
        {...fastClick(() => setExpanded(!expanded))}
        className={css({ cursor: 'pointer', marginBottom: 20, userSelect: 'none' })}
      >
        <svg
          viewBox='0 0 600 600'
          className={css({ height: 18, width: 18, position: 'relative', top: 4, marginRight: 3 })}
        >
          <g>
            <path
              d='M260.8529375873694,149.42646091838702 L260.8529375873694,450.5735238982077 L409.1470616167427,297.55825763741126 L260.8529375873694,149.42646091838702 z'
              fill={token('colors.fg')}
              className={css({
                transform: expanded ? 'rotate(90deg) translateX(10px)' : '',
                transformOrigin: 'center center',
                transition: `transform {durations.veryFast} ease-out`,
              })}
            />
          </g>
        </svg>
        <span>{title || ''}</span>
      </div>
      {expanded && <div>{children}</div>}
    </div>
  )
}

/** A fallback component for a global error boundary that the main App component is wrapped in. */
const ErrorFallback: FC<FallbackProps> = ({ error }) => (
  // Let the error be copied, though the rest of the page cannot be selected on mobile.
  <div className={css({ margin: 50, userSelect: 'text' })}>
    <p>Oops, there was an error.</p>
    <div className={css({ fontSize: 14 })}>
      {!!error && <pre className={invalidOptionRecipe()}>{getErrorMessage(error) || 'Error'}</pre>}
      {error instanceof Error && (
        <div>
          <Toggle title='Details:'>
            <pre className={css({ color: 'gray66' })}>{error.stack}</pre>
          </Toggle>
        </div>
      )}
      <a {...fastClick(() => window.location.reload())} className={cx(anchorButtonRecipe(), css({ minWidth: 0 }))}>
        Refresh
      </a>
    </div>
  </div>
)

/** A higher-order component that catches errors of all descendant components. When an error is caught, a fallback component will be rendered. */
const ErrorBoundaryContainer: FC<PropsWithChildren> = ({ children }) => (
  <ErrorBoundary
    FallbackComponent={ErrorFallback}
    // A render error replaces the app with the fallback and never reaches the window error handler, so it is
    // recorded here, with the component stack that locates it in the tree.
    onError={(error, info) => debugLog.logError('render', error, { componentStack: info.componentStack })}
  >
    {children}
  </ErrorBoundary>
)

export default ErrorBoundaryContainer
