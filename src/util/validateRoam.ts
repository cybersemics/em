import { RoamBlock, RoamPage } from './roamJsonToBlocks'

/**
 * Validates the strucutre of RoamBlocks.
 */
const isRoamBlock = (children: RoamBlock[] = []): boolean =>
  children.every(
    ({ uid, string, children = [], 'create-time': createTime, 'create-email': createEmail }: RoamBlock) =>
      Array.isArray(children) &&
      isRoamBlock(children) &&
      typeof uid === 'string' &&
      typeof string === 'string' &&
      typeof createTime === 'number' &&
      typeof createEmail === 'string',
  )

/**
 * Validates if a given string can be parsed as a Roam JSON. An export has at least one page, so an empty array, such as
 * the text [], is not one.
 */
const validateRoam = (input: string) => {
  try {
    const json = JSON.parse(input) as RoamPage[]
    return (
      Array.isArray(json) &&
      json.length > 0 &&
      json.every(({ title, children }) => typeof title === 'string' && Array.isArray(children) && isRoamBlock(children))
    )
  } catch {
    return false
  }
}

export default validateRoam
