import Path from './Path'
import ThoughtId from './ThoughtId'

/** Meta information for a file import that is stored in localStorage, with its raw text in IDB, and automatically resumed on initialize. */
interface ResumeImport {
  /** Unique id for the import.
      Importing the same file a second time will generate a new ResumeImport with a new id. */
  id: string
  /** The block being imported, recorded before its thought is created and cleared when thoughtsImported is recorded after it is saved. A refresh in between leaves thoughtsImported one behind, so a resumed import uses this to find the thought that was already created rather than importing it again. */
  importing?: {
    /** The in-order index of the block. */
    index: number
    /** The children of the block's parent that already had its value before its thought was created. */
    existing: ThoughtId[]
  }
  /** The Path of the last thought whose progress was recorded, or undefined if it was not found. A resumed import takes the Paths of the thoughts it does not import again from it, so that their remaining descendants are imported into the same thoughts rather than into the first thought with the same value. */
  lastImported?: Path
  /** Insert the imported thoughts before the path instead of as children of the path. Creates a new empty thought to import into. */
  insertBefore?: boolean
  lastModified: number
  /** Number of thoughts that have already been imported. */
  thoughtsImported: number
  name: string
  /** Import destination path. */
  path: Path
  size: number
}

export default ResumeImport
