import State from '../@types/State'
import { registerActionMetadata } from '../util/actionMetadata.registry'

/** Replace the view's transient parent links without changing the editable tree. */
const setContextParents = (state: State, { contextParents }: Pick<State, 'contextParents'>): State => ({
  ...state,
  contextParents,
})

export default setContextParents

registerActionMetadata('setContextParents', { undoable: false })
