import State from '../@types/State'
import { HOME_TOKEN } from '../constants'
import isAttribute from '../util/isAttribute'
import getContexts from './getContexts'
import getLexeme from './getLexeme'
import getThoughtById from './getThoughtById'
import thoughtToContext from './thoughtToContext'

/** Superscripts and portals share the same visibility rules, including paths outside the buffer. */
const getVisibleContexts = (state: State, value: string) => {
  const contexts = getContexts(state, value)
  if (state.showHiddenThoughts || contexts.length === 0) return contexts
  const hidden = getLexeme(state, value)?.hiddenContexts
  return contexts.filter(id => {
    if (!getThoughtById(state, id)) return !hidden?.[id]
    // A complete loaded path includes optimistic moves. For a partial path thoughtToContext
    // prefixes the loaded suffix with HOME_TOKEN, so the persisted ancestors still matter.
    const context = thoughtToContext(state, id)
    return !context.some(isAttribute) && (context[0] !== HOME_TOKEN || !hidden?.[id])
  })
}

export default getVisibleContexts
