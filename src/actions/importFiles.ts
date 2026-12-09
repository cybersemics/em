// there are multiple function callling it self (recursive) so we just disable the lint error
/* eslint-disable @typescript-eslint/no-use-before-define */
/* eslint-disable import/prefer-default-export */
import { nanoid } from 'nanoid'
import Block from '../@types/Block'
import Context from '../@types/Context'
import Dispatch from '../@types/Dispatch'
import Path from '../@types/Path'
import ResumeImport from '../@types/ResumeImport'
import State from '../@types/State'
import ThoughtId from '../@types/ThoughtId'
import Thunk from '../@types/Thunk'
import { alertWithMinistore } from '../actions/alert'
import { deleteThoughtActionCreator as deleteThought } from '../actions/deleteThought'
import { newThoughtActionCreator as newThought } from '../actions/newThought'
import { pullActionCreator as pull } from '../actions/pull'
import { setCursorActionCreator as setCursor } from '../actions/setCursor'
import { updateThoughtsActionCreator as updateThoughts } from '../actions/updateThoughts'
import { AlertType, HOME_PATH, HOME_TOKEN } from '../constants'
import getTextContentFromHTML from '../device/getTextContentFromHTML'
import findDescendant from '../selectors/findDescendant'
import { anyChild, filterAllChildren, findAnyChild, getAllChildren } from '../selectors/getChildren'
import { getLexeme } from '../selectors/getLexeme'
import getThoughtById from '../selectors/getThoughtById'
import isPending from '../selectors/isPending'
import nextSibling from '../selectors/nextSibling'
import rootedParentOf from '../selectors/rootedParentOf'
import syncStatusStore from '../stores/syncStatusStore'
import addContext from '../util/addContext'
import appendToPath from '../util/appendToPath'
import hashThought from '../util/hashThought'
import head from '../util/head'
import isAttribute from '../util/isAttribute'
import newLexeme from '../util/newLexeme'
import numBlocks from '../util/numBlocks'
import parentOf from '../util/parentOf'
import pathToContext from '../util/pathToContext'
import resumeImports from '../util/resumeImports'
import series from '../util/series'
import textToBlocks from '../util/textToBlocks'
import unroot from '../util/unroot'
import { setImportThoughtPathActionCreator as setImportThoughtPath } from './setImportThoughtPath'

/** Represents a file that is imported with drag-and-drop. Unifies imports from the File API and Clipboard. */
interface VirtualFile {
  /** The file's content, already parsed by the router (importData), so that it is not parsed again. A resumed import has none and parses its raw text. */
  blocks?: Block[]
  lastModified: number
  name: string
  size: number
  text: () => Promise<string>
}

type ResumableFile = VirtualFile & ResumeImport

interface ImportFilesPayload {
  /** Files to import into the path. Either files or resume must be set. */
  files?: VirtualFile[]
  /** Insert the imported thoughts before the path instead of as children of the path. Creates a new empty thought to import into. */
  insertBefore?: boolean
  /** Import destination path. Ignored during resume import, where the path is stored in the ResumeImport manifest. */
  path?: Path
  /** Unfinished imports to resume from their checkpoints, reconstructed from storage by initialize. Either files or resume must be set. */
  resume?: (ResumeImport & { text: string })[]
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

/** Returns the depth of the block at an index of a depth-first traversal of the blocks, with the root blocks at depth 0, or null if there are not that many blocks. */
const blockDepth = (blocks: Block[], index: number): number | null => {
  let i = 0
  /** Visits the blocks in order until the index is reached. */
  const visit = (blocks: Block[], depth: number): number | null => {
    for (const block of blocks) {
      if (i++ === index) return depth
      const found = visit(block.children, depth + 1)
      if (found !== null) return found
    }
    return null
  }
  return visit(blocks, 0)
}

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
    const importPath = path || HOME_PATH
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

    // normalize native files from drag-and-drop and the unfinished imports reconstructed by initialize
    const resumableFiles: ResumableFile[] = files
      ? files.map(file => ({
          blocks: file.blocks,
          id: nanoid(),
          insertBefore: insertBeforeNew,
          lastModified: file.lastModified,
          thoughtsImported: 0,
          name: file.name,
          path: pathNew,
          size: file.size,
          text: () => file.text(),
        }))
      : (resume ?? []).map(({ text, ...resumeImport }) => ({ ...resumeImport, text: async () => text }))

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
          const updateImportProgress = async (pathImported: Path | null) => {
            // update resumeImports with thoughtsImported
            const importProgress = (i + 1) / numThoughts
            const importProgressString = (Math.floor(importProgress * 1000) / 10).toFixed(1)
            syncStatusStore.update({ importProgress })
            dispatch(
              alertWithMinistore(`Importing ${fileProgressString}... ${importProgressString}%`, {
                alertType: AlertType.ImportFile,
                // Don't auto-dismiss intermediate progress alerts, but do auto-dismiss the final one
                clearDelay: i === numThoughts - 1 ? undefined : null,
                importFileId: file.id,
              }),
            )

            await manager.update(i + 1, pathImported)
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

          // if inserting into an empty destination with a sibling afterwards, import into the parent
          // Calculated before the pull, so that the pull loads the same thoughts that the parent is then looked up in.
          const basePath =
            file.insertBefore || (destEmpty && ancestors.length === 0) ? rootedParentOf(getState(), path) : path

          // The Path of a parent recorded by a previous session may not be loaded yet, or may name a thought that was
          // deleted since. Load it, and walk by value instead if it no longer exists.
          let parentImported = ancestorPath
          if (ancestorPath && !getThoughtById(getState(), head(ancestorPath))) {
            await dispatch(pull([head(ancestorPath)], { maxDepth: 0 }))
            if (!getThoughtById(getState(), head(ancestorPath))) parentImported = null
          }

          if ((ancestors.length > 0 && !parentImported) || isMeta) {
            await dispatch(pullDuplicateDescendants(head(basePath), [...relativeAncestorContext, block.scope]))
          }

          const stateAfterPull = getState()
          const baseContext = pathToContext(stateAfterPull, basePath)
          const parentContext =
            ancestors.length === 0 ? baseContext : [...unroot(baseContext), ...relativeAncestorContext]
          // Prefer the Path of the parent thought as it was actually imported. Fall back to walking by value when its
          // Path is not known, as for an import recorded before Paths were.
          const parentPath =
            ancestors.length === 0
              ? basePath
              : (parentImported ?? descendantPath(stateAfterPull, basePath, relativeAncestorContext))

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
          // read from the file rather than the payload, since a resumed import has no payload path to derive them from
          const importThoughtPath = ancestors.length === 0 && file.insertBefore ? file.path : parentPath

          const id = head(parentPath)

          // The checkpoint is recorded after a thought is saved, so an import interrupted in between has already imported
          // the block it resumes with (#6465). That thought is the child with the block's value that was not among the
          // children with that value recorded before it was created. The parent's children must be loaded, both to find it
          // and to record them.
          const isResumeBlock = !!resume && i === file.thoughtsImported
          const parentThought = getThoughtById(stateAfterPull, id)
          if (isResumeBlock || (parentThought && isPending(stateAfterPull, parentThought))) {
            await dispatch(pull([id], { force: true, maxDepth: 1 }))
          }
          const stateBeforeImport = getState()
          const importing = isResumeBlock && file.importing?.index === i ? file.importing : undefined
          const resumedThought = importing
            ? findAnyChild(
                stateBeforeImport,
                id,
                child => child.value === block.scope && !importing.existing.includes(child.id),
              )
            : undefined

          // Do not treat empty thoughts as duplicates: an empty thought is a placeholder with no identity, so merging
          // it into an existing empty sibling would silently drop it (e.g. pasting a series with multiple empty thoughts).
          // See https://github.com/cybersemics/em/issues/4448.
          // Like moveThought, only metaprogramming attributes should auto-merge/skip duplicates.
          // Normal duplicate siblings must coexist.
          const isMetaDuplicate = isAttribute(block.scope) || parentContext.some(isAttribute)
          const duplicate =
            resumedThought ??
            (block.scope !== '' && isMetaDuplicate
              ? findAnyChild(stateBeforeImport, id, child => child.value === block.scope)
              : undefined)
          const lexeme = getLexeme(stateBeforeImport, block.scope)
          const hasContext = !!lexeme?.contexts.includes(id)

          // The id of a new thought is assigned when it is created, so the Path of the imported thought is only known
          // once the thought exists: it is the child that was added to the parent. A duplicate is merged into rather
          // than created, so no child is added and the duplicate's own id is used.
          const childrenBefore = new Set(getAllChildren(stateBeforeImport, id))
          /** Returns the Path of the imported thought, or null if it was not created. */
          const importedPath = (state: State): Path | null => {
            const idImported = duplicate ? duplicate.id : addedChild(state, id, childrenBefore)
            return idImported ? appendToPath(parentPath, idImported) : null
          }

          // Record the children that already have the block's value, so that a resumed import can tell the thought apart
          // from them if it is interrupted after the thought is saved and before its checkpoint is recorded.
          if (!duplicate) {
            manager.importing(
              i,
              filterAllChildren(stateBeforeImport, id, child => child.value === block.scope).map(child => child.id),
            )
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
                    // Keep the times recorded in the source, such as those of a Roam export. A thought without
                    // times of its own takes those of its first child, as importJson does for an atomic import.
                    created: block.created ?? block.children[0]?.created,
                    insertNewSubthought: ancestors.length > 0 || !file.insertBefore,
                    insertBefore: ancestors.length === 0 && file.insertBefore,
                    lastUpdated: block.lastUpdated ?? block.children[0]?.lastUpdated,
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

      const manager = resumeImports.manager(file)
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

      const json = file.blocks ?? textToBlocks(text)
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

      // The depth of the last block whose progress was recorded by a previous session. Its Path, recorded with the
      // progress, holds the Paths of all its ancestors.
      const lastImportedDepth =
        file.lastImported && file.thoughtsImported > 0 ? blockDepth(json, file.thoughtsImported - 1) : null

      /** Returns the Path of a block at the given depth that was imported by a previous session, taken from the Path of the last block it recorded, or null if it is not known. Only the blocks on the last block's ancestor chain still have descendants to import, and the prefix of its Path at their depth is their own Path. A block off that chain gets the Path of the chain's block at the same depth instead, which is harmless, since all of its descendants were imported before the last block. */
      const resumedPath = (depth: number): Path | null =>
        file.lastImported && lastImportedDepth !== null && depth <= lastImportedDepth
          ? (file.lastImported.slice(0, file.lastImported.length - (lastImportedDepth - depth)) as Path)
          : null

      /** Recursively imports a list of blocks as children of ancestorPath, serially and depth-first. Each block's Path is handed down to its children rather than derived from their Context, as a Context resolves a value to the first matching thought and would thus attach the descendants of duplicate siblings to the first duplicate. A null ancestorPath means the blocks are root blocks of the import, or that their parent was not imported by this session. */
      const importBlocks = async (blocks: Block[], ancestors: Block[], ancestorPath: Path | null): Promise<void> => {
        for (const block of blocks) {
          const i = index++
          // Blocks before the resume index were imported by a previous session. Descend into them to import their
          // remaining descendants, but do not import them again. Their Paths come from the Path recorded by that
          // session, since walking down by value would take the first thought with a repeated value (#6499).
          const pathImported =
            i < file.thoughtsImported
              ? resumedPath(ancestors.length)
              : await dispatch(importBlock({ block, ancestors, ancestorPath, i }))()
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
