import Thought from '../@types/Thought'
import isAttribute from './isAttribute'

/** Identifies meta attributes that hide descendants. Archived contexts still count as ordinary occurrences. */
const isUnarchivedAttribute = ({ value }: Pick<Thought, 'value'>) =>
  value.startsWith('=') && value !== '=archive' && isAttribute(value)

export default isUnarchivedAttribute
