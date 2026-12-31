import State from '../@types/State'
import ThoughtId from '../@types/ThoughtId'
import findDescendant from './findDescendant'
import getThoughtById from './getThoughtById'

interface NoteKeyResult {
  noteId?: ThoughtId
}

/**
 * Resolves the id of a thought's own =note. A =note that is still pending counts as no note until it is pulled, since
 * until then its text is not known. A =note under a parent's =children does not give its children a note until shared
 * notes are rebuilt as a query (#6719), and a =note/=path is not read as a reference to another thought until path
 * notes are rebuilt (#6704).
 */
const resolveNoteKey = (state: State, thoughtId: ThoughtId): NoteKeyResult => {
  const noteId = findDescendant(state, thoughtId, '=note')
  return noteId && !getThoughtById(state, noteId)?.pending ? { noteId } : {}
}

export default resolveNoteKey
