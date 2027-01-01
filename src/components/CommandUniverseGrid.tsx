import { RefObject } from 'react'
import { useSelector } from 'react-redux'
import { css } from '../../styled-system/css'
import Command from '../@types/Command'
import nonNull from '../util/nonNull'
import CommandUniverseGridItem from './CommandUniverseGridItem'

interface CommandUniverseGridProps {
  commands: Command[]
  entryId: string
  /** Search text that will be highlighted within the matched command title. */
  search?: string
  /** The inner dialog scroller used to decide which gesture diagrams are near view. */
  scrollRootRef: RefObject<HTMLDivElement | null>
  /** The page root that zoom origins are measured against. */
  pageRef: RefObject<HTMLDivElement | null>
}

/** Renders a 2-column grid of commands for the Command Universe surfaces. Keeps rendered gestures mounted while the page is inactive so Back can reveal them immediately. */
const CommandUniverseGrid = ({ commands, entryId, search, scrollRootRef, pageRef }: CommandUniverseGridProps) => {
  const fontSize = useSelector(state => state.fontSize)
  const isActivePage = useSelector(state => {
    const { entries, index } = state.commandUniverseNavigation
    return !!state.showCommandUniverse && entries[index].entryId === entryId
  })
  return (
    <table className={css({ fontSize: '14px' })}>
      <tbody
        className={css({
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
          gap: '0.75rem',
        })}
        // anchor all `em` units used in children to `fontSize`.
        style={{ fontSize }}
      >
        {commands.filter(nonNull).map(command => (
          <CommandUniverseGridItem
            key={command.id}
            command={command}
            retainGesture={!isActivePage}
            search={search}
            scrollRootRef={scrollRootRef}
            pageRef={pageRef}
          />
        ))}
      </tbody>
    </table>
  )
}

export default CommandUniverseGrid
