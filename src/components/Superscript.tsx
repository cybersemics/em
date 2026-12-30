import React, { FC } from 'react'
import { useSelector } from 'react-redux'
import Index from '../@types/IndexType'
import SimplePath from '../@types/SimplePath'
import getThoughtById from '../selectors/getThoughtById'
import getVisibleContexts from '../selectors/getVisibleContexts'
import head from '../util/head'
import StaticSuperscript from './StaticSuperscript'

interface SuperscriptProps {
  contextViews?: Index<boolean>
  showSingle?: boolean
  superscript?: boolean
  simplePath: SimplePath
  className?: string
}

/** Shows the visible context count for a breadcrumb or thought link. */
const Superscript: FC<SuperscriptProps> = ({ showSingle, simplePath, className }) => {
  const numContexts = useSelector(state => {
    const value = getThoughtById(state, head(simplePath))?.value
    return value ? getVisibleContexts(state, value).length : 0
  })

  return (
    <StaticSuperscript
      show={numContexts > (showSingle ? 0 : 1)}
      n={numContexts}
      className={className}
      thoughtId={head(simplePath)}
      hideZero
    />
  )
}

const SuperscriptMemo = React.memo(Superscript)
SuperscriptMemo.displayName = 'Superscript'

export default SuperscriptMemo
