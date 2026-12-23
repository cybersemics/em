import { startCase } from 'lodash'
import Patch from '../@types/Patch'

/** Returns the display label of the latest non-navigation patch. Labels are already authored for display;
 * an action without one is named by its type, converted from camel case. */
const getLatestActionLabel = (patches: Patch[], n = 1): string | undefined => {
  const patch = patches[patches.length - n]
  if (!patch) return undefined
  if (patch.metadata.isNavigation) return getLatestActionLabel(patches, n + 1)
  return patch.metadata.label ?? startCase(patch.metadata.actionTypes[0])
}

export default getLatestActionLabel
