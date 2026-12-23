import Path from '../@types/Path'
import State from '../@types/State'
import ellipsize from '../util/ellipsize'
import head from '../util/head'
import headValue from '../util/headValue'
import parentOf from '../util/parentOf'
import { anyChild } from './getChildren'
import getThoughtById from './getThoughtById'
import isContextViewActive from './isContextViewActive'
import lastThoughtsFromContextChain from './lastThoughtsFromContextChain'
import splitChain from './splitChain'
import subthoughtsAlertText from './subthoughtsAlertText'

/** Generates the alert text for deleting or achiving a thought. Handles empty thought, note, and context view. */
const deleteThoughtAlertText = (
  state: State,
  path: Path,
  {
    archive,
  }: {
    /** If true, returns `Archived "a"` instead of `Deleted "a"`. */
    archive?: boolean
  } = {},
): string => {
  const contextChain = splitChain(state, path)
  // Only a path that crosses the context view is a context. A hidden child of a thought whose context view is active, such as =favorite, is an ordinary child.
  const showContexts = contextChain.length > 1 && isContextViewActive(state, parentOf(path))
  const simplePath = lastThoughtsFromContextChain(state, contextChain)
  const thought = getThoughtById(state, head(simplePath))
  const child = anyChild(state, head(simplePath))
  const context = showContexts ? ' from ' + ellipsize(headValue(state, path) ?? 'MISSING_THOUGHT') : ''

  const isNote = thought?.value === '=note'
  const value = ellipsize(isNote ? child?.value : thought?.value)
  const emptyLabel = isNote ? 'empty note' : archive ? '"Empty thought"' : 'empty thought'
  const label = value ? `${isNote ? 'note ' : ''}"${value}"` : emptyLabel

  const subthoughts = subthoughtsAlertText(state, [head(simplePath)])

  return `${archive ? 'Archived' : 'Deleted'} ${label}${subthoughts}${context}${subthoughts ? '.' : ''}`
}

export default deleteThoughtAlertText
