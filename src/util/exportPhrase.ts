import pluralize from 'pluralize'
import type { AlertPart } from '../@types/Alert'
import ThoughtId from '../@types/ThoughtId'
import composeAlert from './composeAlert'
import isRoot from './isRoot'

interface Options {
  // override the name of the root thought being exported
  value?: string
}

/** Generates a user-friendly phrase describing how many thoughts will be exported. The thought value is marked with composeAlert, so an alert can shrink it. */
const exportPhrase = (
  idOrIds: ThoughtId | ThoughtId[],
  numDescendants: number | null,
  { value }: Options = {},
): AlertPart[] => {
  if (Array.isArray(idOrIds) && idOrIds.length > 1) {
    return [
      `${idOrIds.length} thoughts ${numDescendants ? ` and ${pluralize('subthought', numDescendants, true)}` : ''}`,
    ]
  }

  const id = Array.isArray(idOrIds) ? idOrIds[0] : idOrIds

  const label = value ? composeAlert`"${{ thought: value }}"` : 'empty thought'

  return isRoot([id])
    ? [
        numDescendants === 1
          ? '1 thought'
          : `all${numDescendants ? ' ' + numDescendants.toLocaleString() : ''} thoughts`,
      ]
    : composeAlert`${label}${numDescendants ? ` and ${pluralize('subthought', numDescendants, true)}` : ''}`
}

export default exportPhrase
