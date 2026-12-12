import type { AlertPart } from '../@types/Alert'
import Path from '../@types/Path'
import State from '../@types/State'
import composeAlert from '../util/composeAlert'
import head from '../util/head'
import headValue from '../util/headValue'
import parentOf from '../util/parentOf'
import { anyChild } from './getChildren'
import getThoughtById from './getThoughtById'
import isContextViewActive from './isContextViewActive'
import lastThoughtsFromContextChain from './lastThoughtsFromContextChain'
import splitChain from './splitChain'

/** Generates the alert message for deleting or archiving a thought, with the thought values marked so the alert can shrink them. Handles empty thought, note, and context view. */
const deleteThoughtAlertText = (
  state: State,
  path: Path,
  {
    archive,
  }: {
    /** If true, returns "Deleted" instead of "Permanently deleted". */
    archive?: boolean
  } = {},
): AlertPart[] => {
  const contextChain = splitChain(state, path)
  // Only a path that crosses the context view is a context. A hidden child of a thought whose context view is active, such as =favorite, is an ordinary child.
  const showContexts = contextChain.length > 1 && isContextViewActive(state, parentOf(path))
  const simplePath = lastThoughtsFromContextChain(state, contextChain)
  const thought = getThoughtById(state, head(simplePath))
  const child = anyChild(state, head(simplePath))
  const verb = archive ? 'Deleted' : 'Permanently deleted'
  // A note is named by its first child, since the =note thought itself has no readable value.
  const label =
    thought?.value === '=note'
      ? composeAlert`note ${{ thought: child?.value ?? '' }}`
      : thought?.value
        ? composeAlert`${{ thought: thought.value }}`
        : 'empty thought'
  const context = showContexts ? composeAlert` from ${{ thought: headValue(state, path) ?? 'MISSING_THOUGHT' }}` : ''

  return composeAlert`${verb} ${label}${context}`
}

export default deleteThoughtAlertText
