// there are multiple function callling it self (recursive) so we just disable the lint error
/* eslint-disable @typescript-eslint/no-use-before-define */
/* eslint-disable import/prefer-default-export */
import * as idb from 'idb-keyval'
import _ from 'lodash'
import { nanoid } from 'nanoid'
import Block from '../@types/Block'
import Context from '../@types/Context'
import Dispatch from '../@types/Dispatch'
import Index from '../@types/IndexType'
import Path from '../@types/Path'
import State from '../@types/State'
import ThoughtId from '../@types/ThoughtId'
import Thunk from '../@types/Thunk'
import { alertWithMinistore } from '../actions/alert'
import { deleteThoughtActionCreator as deleteThought } from '../actions/deleteThought'
import { newThoughtActionCreator as newThought } from '../actions/newThought'
import { pullActionCreator as pull } from '../actions/pull'
import { setCursorActionCreator as setCursor } from '../actions/setCursor'
import { updateThoughtsActionCreator as updateThoughts } from '../actions/updateThoughts'
import { AlertType, HOME_TOKEN } from '../constants'
import getTextContentFromHTML from '../device/getTextContentFromHTML'
import findDescendant from '../selectors/findDescendant'
import { anyChild, findAnyChild, getAllChildren } from '../selectors/getChildren'
import { getLexeme } from '../selectors/getLexeme'
import getRootPath from '../selectors/getRootPath'
import getThoughtById from '../selectors/getThoughtById'
import isPending from '../selectors/isPending'
import nextSibling from '../selectors/nextSibling'
import rootedParentOf from '../selectors/rootedParentOf'
import abandonImportStore from '../stores/abandonImportStore'
import syncStatusStore from '../stores/syncStatusStore'
import addContext from '../util/addContext'
import appendToPath from '../util/appendToPath'
import hashThought from '../util/hashThought'
import head from '../util/head'
import htmlToJson from '../util/htmlToJson'
import isAttribute from '../util/isAttribute'
import newLexeme from '../util/newLexeme'
import numBlocks from '../util/numBlocks'
import parentOf from '../util/parentOf'
import parseJsonSafe from '../util/parseJsonSafe'
import pathToContext from '../util/pathToContext'
import series from '../util/series'
import storage from '../util/storage'
import textToHtml from '../util/textToHtml'
import unroot from '../util/unroot'
import { setImportThoughtPathActionCreator as setImportThoughtPath } from './setImportThoughtPath'

/** Represents a file that is imported with drag-and-drop. Unifies imports from the File API and Clipboard. */
interface VirtualFile {
  lastModified: number
  name: string
  size: number
  text: () => Promise<string>
}

/** Meta information for a file import that is stored in IDB and automatically resumed on initialize. */
interface ResumeImport {
  /** Unique id for the import.
      Importing the same file a second time will generate a new ResumeImport with a new id. */
  id: string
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

type ResumableFile = VirtualFile & ResumeImport

interface ImportFilesPayload {
  /** Files to import into the path. Either files or resume must be set. */
  files?: VirtualFile[]
  /** Insert the imported thoughts before the path instead of as children of the path. Creates a new empty thought to import into. */
  insertBefore?: boolean
  /** Import destination path. Ignored during resume import, where the path is stored in the ResumeImport manifest. */
  path?: Path
  /** If true, resumes unfinished imports. Either files or resume must be set. */
  resume?: boolean
}

// key for localStorage ResumeImport manifest
// base for idb resume import file
const RESUME_IMPORTS_KEY = 'resume-imports'
const UNSUPPORTED_IMPORT_FILE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'mov', 'mp4']

/** Returns the lowercase file extension without the leading ".". */
const getFileExtension = (filename: string) => filename.split('.').pop()?.toLowerCase() || ''

/** Generate the IDB key for a ResumeImport file. */
const resumeImportKey = (id: string) => `${RESUME_IMPORTS_KEY}-${id}`

/** Deletes the ResumeImport file manifest and raw file in IDB. */
export const deleteResumableFile = async (id: string) => {
  await idb.del(resumeImportKey(id))
  const resumeImports = parseJsonSafe<Index<ResumeImport>>(storage.getItem(RESUME_IMPORTS_KEY) || '{}', {})
  storage.setItem(RESUME_IMPORTS_KEY, JSON.stringify(_.omit(resumeImports, id)))
}

/** Creates a small object that can be used to manage the persistence of a ResumableFile. */
const resumeImportsManager = (file: ResumableFile) => {
  /** Initializes the ResumeImport file manifest and raw file in IDB. */
  const init = async (text: string) => {
    await update(file.path, 0, file.insertBefore)
    await idb.set(resumeImportKey(file.id), text)
  }

  /** Updates the persisted ResumeImport file to the latest number of imported thoughts. */
  // TODO: throttling update breaks resume file.path for some reason
  const update = async (path: Path | null, thoughtsImported: number, insertBefore?: boolean) => {
    if (abandonImportStore.getState()) return

    const resumeImports = parseJsonSafe<Index<ResumeImport>>(storage.getItem(RESUME_IMPORTS_KEY) || '{}', {})
    storage.setItem(
      RESUME_IMPORTS_KEY,
      JSON.stringify({
        ...(resumeImports || {}),
        [file.id]: {
          id: file.id,
          // use the original insertBefore for the first import of the first thought
          // See: insertBeforeNew
          insertBefore: thoughtsImported === 1 ? insertBefore : file.insertBefore,
          lastModified: file.lastModified,
          thoughtsImported,
          name: file.name,
          path: path || file.path,
          size: file.size,
        },
      }),
    )
  }

  return { del: () => deleteResumableFile(file.id), init, update }
}

/** Gets all saved imports as ResumableFiles. */
resumeImportsManager.getFiles = async (): Promise<ResumableFile[]> => {
  const resumeImports = parseJsonSafe<Index<ResumeImport>>(storage.getItem(RESUME_IMPORTS_KEY) || '{}', {})
  return Object.values(resumeImports).map(resumeImport => ({
    id: resumeImport.id,
    insertBefore: resumeImport.insertBefore,
    lastModified: resumeImport.lastModified,
    thoughtsImported: resumeImport.thoughtsImported,
    name: resumeImport.name,
    path: resumeImport.path,
    size: resumeImport.size,
    text: async () => {
      const text = await idb.get<string>(resumeImportKey(resumeImport.id))
      if (text == null) {
        console.warn(`Resume file missing from IDB: ${resumeImport.id}`, resumeImport)
        return ''
      }
      return text
    },
  }))
}

/** Pulls the thoughts in the given context if they exist. */
const pullDuplicateDescendants =
  (id: ThoughtId, context: Context): Thunk =>
  async (dispatch, getState) => {
    const thought = getThoughtById(getState(), id)
    if (!thought || context.length === 0) return

    const stateBeforePull = getState()

    // if thought is pending, pull it
    if (isPending(stateBeforePull, thought)) {
      // Must be forced, otherwise thoughts can be missed.
      // (Not sure how, since pull calls getPendingDescentants, which should be the same.)
      await dispatch(pull([id], { force: true, maxDepth: 1 }))
    }

    // if there is a duplicate, recurse
    const stateAfterPull = getState()
    const duplicate = findDescendant(stateAfterPull, id, context[0])
    if (duplicate) {
      await dispatch(pullDuplicateDescendants(duplicate, context.slice(1)))
    }
  }

/** Returns the id of the child that was added to a thought, given its children before the addition. */
const addedChild = (state: State, id: ThoughtId, childrenBefore: Set<ThoughtId>): ThoughtId | undefined =>
  getAllChildren(state, id).find(childId => !childrenBefore.has(childId))

/** Resolves a descendant Path by walking the given values down from a base Path. Returns null if any value has no matching child. Unlike contextToPath, the ids of the base Path are preserved, which is essential when there are duplicate thoughts, as a Context resolves a value to the first matching thought. */
const descendantPath = (state: State, basePath: Path, values: string[]): Path | null =>
  values.reduce<Path | null>((accum, value) => {
    const child = accum ? findAnyChild(state, head(accum), child => child.value === value) : null
    return accum && child ? appendToPath(accum, child.id) : null
  }, basePath)

/** Action-creator for importFiles. */
export const importFilesActionCreator =
  ({ files, path, resume }: ImportFilesPayload): Thunk<Promise<void>> =>
  async (dispatch, getState) => {
    if (!files && !resume) {
      throw new Error('importFiles must specify files or resume.')
    }

    // allow aborting the import if there is an error
    let abort = false
    const stateStart = getState()
    const importPath = path || getRootPath(stateStart)
    // if the destination thought is empty, then it will get destroyed by importText, so we need to calculate a new insertBefore and path for subsequent thoughts
    // these will be saved to the ResumableFile but ignored on the first thought
    const destThought = getThoughtById(stateStart, head(importPath))
    const destIsLeaf = !anyChild(stateStart, head(importPath))
    const destEmpty = destThought?.value === '' && destIsLeaf
    const siblingAfter = destEmpty ? nextSibling(stateStart, importPath) : null
    const insertBeforeNew = destEmpty && !!siblingAfter
    const pathNew = destEmpty
      ? siblingAfter
        ? appendToPath(parentOf(importPath), siblingAfter.id)
        : rootedParentOf(stateStart, importPath)
      : importPath

    // normalize native files from drag-and-drop and resumed files stored in IDB
    const resumableFiles: ResumableFile[] = files
      ? files.map(file => ({
          id: nanoid(),
          insertBefore: insertBeforeNew,
          lastModified: file.lastModified,
          thoughtsImported: 0,
          name: file.name,
          path: pathNew,
          size: file.size,
          text: () => file.text(),
        }))
      : await resumeImportsManager.getFiles()

    const unsupportedFileExtensions = resumableFiles.reduce<string[]>((extensions, file) => {
      const extension = getFileExtension(file.name)
      const extensionWithDot = `.${extension}`
      return UNSUPPORTED_IMPORT_FILE_EXTENSIONS.includes(extension) && !extensions.includes(extensionWithDot)
        ? [...extensions, extensionWithDot]
        : extensions
    }, [])

    if (unsupportedFileExtensions.length > 0) {
      dispatch(
        alertWithMinistore(
          `Import canceled. Unsupported file type${unsupportedFileExtensions.length > 1 ? 's' : ''}: ${unsupportedFileExtensions.join(', ')}.`,
          { alertType: AlertType.ImportFile },
        ),
      )
      return
    }

    // Keep track of whether the cursor has been set.
    // This is necessary because the cursor is set on the first visible thought that is imported, which may be preceded by one or more hidden meta attributes. We wait until the first visible thought, then flip didSetCursor so that the cursor is not set again.
    let didSetCursor = false

    // import one file at a time
    const fileTasks = resumableFiles.map((file, i) => async () => {
      /** An action-creator that imports a block as a child of ancestorPath and resolves to the Path of the imported thought, or null if it was skipped. A null ancestorPath means the block is a root block of the import, whose destination is derived from the import path, or that its parent was not imported by this session. */
      const importBlock =
        ({
          block,
          ancestors,
          ancestorPath,
          i,
        }: {
          block: Block
          ancestors: Block[]
          ancestorPath: Path | null
          i: number
        }) =>
        (dispatch: Dispatch, getState: () => State) =>
        async (): Promise<Path | null> => {
          /** Updates importProgress alert and resumeImports. */
          const updateImportProgress = async (importedPath: Path | null) => {
            // update resumeImports with thoughtsImported
            const importProgress = (i + 1) / numThoughts
            const importProgressString = (Math.floor(importProgress * 1000) / 10).toFixed(1)
            syncStatusStore.update({ importProgress })
            dispatch(
              alertWithMinistore(`Importing ${fileProgressString}... ${importProgressString}%`, {
                alertType: AlertType.ImportFile,
                // Don't auto-dismiss intermediate progress alerts, but do auto-dismiss the final one
                clearDelay: i === numThoughts - 1 ? undefined : null,
                // Likewise, only the final one can be dismissed. The import's Cancel link is offered either way.
                userCanDismiss: i === numThoughts - 1,
                importFileId: file.id,
              }),
            )

            const resumePath = i === 0 && importedPath ? importedPath : file.path
            await manager.update(resumePath, i + 1)
          }

          const path = resume ? file.path : ancestors.length === 0 ? importPath : pathNew
          // get the context relative to the import root
          // the relative context is appended to the base context to get the destination context
          const relativeAncestorContext = ancestors.map(block => block.scope)

          // Normal duplicates are not merged on import, so there is no need to pull the descendants of the destination
          // for most blocks (#2712). They must still be pulled before calculating baseContext and parentContext when:
          // - The parent was imported by a previous session, since a resumed import finds it by walking loaded children by value.
          // - The block is or descends from a metaprogramming attribute, since attributes are still merged into an existing duplicate.
          const isMeta = isAttribute(block.scope) || relativeAncestorContext.some(isAttribute)
          if ((ancestors.length > 0 && !ancestorPath) || isMeta) {
            await dispatch(pullDuplicateDescendants(head(path), [...relativeAncestorContext, block.scope]))
          }

          const stateAfterPull = getState()

          // if inserting into an empty destination with a sibling afterwards, import into the parent
          const basePath =
            insertBeforeNew || (destEmpty && ancestors.length === 0) ? rootedParentOf(stateAfterPull, path) : path
          const baseContext = pathToContext(stateAfterPull, basePath)
          const parentContext =
            ancestors.length === 0 ? baseContext : [...unroot(baseContext), ...relativeAncestorContext]
          // Prefer the Path of the parent thought as it was actually imported. Fall back to walking by value when the
          // parent was imported by a previous resume session and so its id is not known to this one.
          const parentPath =
            ancestors.length === 0
              ? basePath
              : (ancestorPath ?? descendantPath(stateAfterPull, basePath, relativeAncestorContext))

          // validate parentPath
          if (!parentPath) {
            const partialPath = parentContext.map((id, i) =>
              findDescendant(stateAfterPull, HOME_TOKEN, parentContext.slice(0, i + 1)),
            )
            const errorMessage = `Error importing ${parentContext.join('/')}.`
            console.error(errorMessage, 'Missing parentPath.', {
              importPath,
              baseContext,
              parentContext,
              parentPath: partialPath,
            })

            // ask user if they want to skip the thought or cancel the import
            if (!window.confirm(`${errorMessage}\n\nSkip thought?`)) {
              abort = true
              await manager.del()
            }
            return null
          }

          // import into parent path after empty destination thought is destroyed
          const importThoughtPath = ancestors.length === 0 && insertBeforeNew ? pathNew : parentPath

          const id = head(parentPath)
          // Do not treat empty thoughts as duplicates: an empty thought is a placeholder with no identity, so merging
          // it into an existing empty sibling would silently drop it (e.g. pasting a series with multiple empty thoughts).
          // See https://github.com/cybersemics/em/issues/4448.
          // Like moveThought, only metaprogramming attributes should auto-merge/skip duplicates.
          // Normal duplicate siblings must coexist.
          const isMetaDuplicate = isAttribute(block.scope) || parentContext.some(isAttribute)
          const duplicate =
            block.scope !== '' && isMetaDuplicate
              ? findAnyChild(stateAfterPull, id, child => child.value === block.scope)
              : undefined
          const lexeme = getLexeme(stateAfterPull, block.scope)
          const hasContext = !!lexeme?.contexts.includes(id)

          // The id of a new thought is assigned when it is created, so the Path of the imported thought is only known
          // once the thought exists: it is the child that was added to the parent. A duplicate is merged into rather
          // than created, so no child is added and the duplicate's own id is used.
          const childrenBefore = new Set(getAllChildren(stateAfterPull, id))
          /** Returns the Path of the imported thought, or null if it was not created. */
          const importedPath = (state: State): Path | null => {
            const idImported = duplicate ? duplicate.id : addedChild(state, id, childrenBefore)
            return idImported ? appendToPath(parentPath, idImported) : null
          }

          return new Promise<Path | null>(resolve => {
            /** Updates the progress and resolves the task with the Path of the imported thought. */
            const updateAndResolve = () => {
              const pathImported = importedPath(getState())
              return updateImportProgress(pathImported).then(() => resolve(pathImported))
            }

            dispatch([
              // preserve import thought path from being deallocated during import
              setImportThoughtPath(importThoughtPath),

              // delete empty destination thought
              // ...unless it is a duplicate (i.e. if the pasted parent is empty), otherwise both the destination thought will be deleted and the duplicate will be skipped, leaving no parent to insert the descendants.
              i === 0 && destEmpty && !duplicate
                ? deleteThought({ pathParent: parentPath, thoughtId: head(importPath) })
                : null,
              // If the thought is a duplicate, immediately update the import progress and resolve the task.
              duplicate
                ? // It is possible for the Lexeme to be missing if the import was interrupted after the thought was saved but before the Lexeme was saved.
                  // In this case, recreate the Lexeme.
                  hasContext
                  ? updateAndResolve
                  : updateThoughts({
                      lexemeIndexUpdates: {
                        [hashThought(block.scope)]: lexeme
                          ? addContext(lexeme, {
                              id: duplicate.id,
                            })
                          : newLexeme({
                              created: duplicate.lastUpdated,
                              id: duplicate.id,
                              lastUpdated: duplicate.lastUpdated,
                              value: block.scope,
                            }),
                      },
                      thoughtIndexUpdates: {},
                      idbSynced: updateAndResolve,
                    })
                : // import the new thought
                  // Any missing children from previously interrupted imports are cleaned up in createThought.
                  newThought({
                    at: importThoughtPath,
                    insertNewSubthought: ancestors.length > 0 || !insertBeforeNew,
                    insertBefore: ancestors.length === 0 && insertBeforeNew,
                    preventSetCursor: true,
                    value: block.scope,
                    idbSynced: updateAndResolve,
                  }),
              // set the cursor to the first imported visible thought
              // ensure the last imported thought is not deleted by freeThoughts
              (dispatch, getState) => {
                const stateAfterImport = getState()
                // set cursor to first imported visible thought
                if (!didSetCursor) {
                  const isThoughtVisible =
                    stateAfterImport.showHiddenThoughts ||
                    (!isAttribute(block.scope) && ancestors.every(ancestor => !isAttribute(ancestor.scope)))
                  const pathImported = importedPath(stateAfterImport)

                  if (isThoughtVisible && pathImported) {
                    dispatch(
                      setCursor({
                        path: pathImported,
                        // Preserve the keyboard state rather than closing it. Closing it makes the imported thought's
                        // Editable fire a focus event when the caret is set, which sets the cursor again with no
                        // offset and thus moves the caret back to the beginning of the thought.
                        isKeyboardOpen: stateAfterImport.isKeyboardOpen,
                        // place the caret at the end of the imported thought, as newThought does
                        offset: getTextContentFromHTML(block.scope).length,
                      }),
                    )
                    didSetCursor = true
                  }
                }
              },
            ])
          })
        }

      const manager = resumeImportsManager(file)
      const fileProgressString = file.name + (resumableFiles.length > 1 ? ` (${i + 1}/${resumableFiles.length})` : '')

      dispatch(
        alertWithMinistore(`${resume ? 'Resume import of' : 'Reading'} ${fileProgressString}`, {
          alertType: AlertType.ImportFile,
          importFileId: file.id,
        }),
      )

      // read file
      const text = await file.text()

      // if importing a new file, initialize resumeImports in IDB as soon as possible
      if (!resume) {
        dispatch(alertWithMinistore(`Storing ${fileProgressString}`, { alertType: AlertType.ImportFile }))
        manager.init(text)
      }

      const json = htmlToJson(textToHtml(text))
      const numThoughts = numBlocks(json)

      syncStatusStore.update({ importProgress: 0 / numThoughts })
      dispatch(
        alertWithMinistore(`Importing ${fileProgressString}...`, {
          alertType: AlertType.ImportFile,
          importFileId: file.id,
        }),
      )

      // The in-order index of the block being imported, which drives the progress alert and the resume index.
      let index = 0

      /** Recursively imports a list of blocks as children of ancestorPath, serially and depth-first. Each block's Path is handed down to its children rather than derived from their Context, as a Context resolves a value to the first matching thought and would thus attach the descendants of duplicate siblings to the first duplicate. A null ancestorPath means the blocks are root blocks of the import, or that their parent was not imported by this session. */
      const importBlocks = async (blocks: Block[], ancestors: Block[], ancestorPath: Path | null): Promise<void> => {
        for (const block of blocks) {
          const i = index++
          // Blocks before the resume index were imported by a previous session. Descend into them to import their
          // remaining descendants, but do not import them again.
          const pathImported =
            i < file.thoughtsImported ? null : await dispatch(importBlock({ block, ancestors, ancestorPath, i }))()
          if (abort) return
          await importBlocks(block.children, [...ancestors, block], pathImported)
        }
      }

      // import thoughts serially
      // otherwise thoughts will get imported out of order
      await importBlocks(json, [], null)
      await manager.del()
      dispatch(setImportThoughtPath(null))
    })

    // import files serially
    // this could be parallelized as long as they have different import destinations
    await series(fileTasks)

    dispatch(alertWithMinistore(null, { alertType: AlertType.ImportFile }))
  }
