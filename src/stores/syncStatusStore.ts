import reactMinistore from './react-ministore'

/** A store that tracks state related to syncing. The pull queue updates isPulling and file import updates importProgress. */
const syncStatusStore = reactMinistore<{
  /** Tracks if the pullQueue is currently pulling. */
  isPulling: boolean
  /**
   * Progress of replicating all thoughts for offline editing (between 0–1).
   * Value of null means replication has not started yet.
   */
  replicationProgress: number | null
  /** Overall progress of importing files and large pastes, which are imported incrementally and serially in chunks (between 0–1). */
  importProgress: number
}>({
  isPulling: false,
  replicationProgress: null,
  importProgress: 1,
})

export default syncStatusStore
