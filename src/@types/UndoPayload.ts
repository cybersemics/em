/** Payload fields that control how an action is recorded in the undo history. Extended by the payloads of actions that set them. Read by undoRedoEnhancer rather than by the reducer. */
interface UndoPayload {
  /** Merges the action that follows into the same undo step. */
  mergeNext?: boolean
  /** Names the undo step. */
  undoLabel?: string
}

export default UndoPayload
