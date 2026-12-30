import type { LocalWriteOptions, MaterializationEvent } from '@treecrdt/interface/engine'
import { registerReset } from '../../stores/ministore'

/** The tail of the queued writes, or null when every write has settled. */
let pendingTreecrdtWrite: Promise<void> | null = null
let pendingTreecrdtWriteError: unknown = null
let pendingTreecrdtWriteVersion = 0
let localWriteCounter = 0

/** Incremented at every test boundary, so that a failure is recorded only if its write was queued since the last one. Constant outside tests. */
let pendingTreecrdtWriteGeneration = 0

// Discard a failure that no one waited for at the test boundary, and any failure still in flight from work queued
// before it, so that it is not thrown at whichever later test waits for idle next. The chain itself is left alone:
// replacing it would detach work that is still running, and initStore's wait for idle must still await it. The
// version counter and localWriteCounter are left alone too, since writeIds must stay unique for the page load.
registerReset(() => {
  pendingTreecrdtWriteError = null
  pendingTreecrdtWriteGeneration += 1
})

const localWriteSourceId =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`

const localWriteIdPrefix = `em-local:${localWriteSourceId}:`

/**
 * Queues em -> TreeCRDT persistence work and exposes an idle barrier for materialization refreshes.
 * This is a local ordering guard, not a CRDT requirement; it keeps app-state refreshes from racing local persistence.
 */
export function withTreecrdtWriteBarrier<T>(work: () => Promise<T>): Promise<T> {
  pendingTreecrdtWriteVersion += 1
  const generation = pendingTreecrdtWriteGeneration
  const run = (pendingTreecrdtWrite ?? Promise.resolve()).then(work, work)
  const settled: Promise<void> = run
    .then(
      () => undefined,
      err => {
        if (generation === pendingTreecrdtWriteGeneration) pendingTreecrdtWriteError = err
      },
    )
    .then(() => {
      // a write queued in the meantime has replaced the tail
      if (pendingTreecrdtWrite === settled) pendingTreecrdtWrite = null
    })
  pendingTreecrdtWrite = settled
  return run
}

/** Monotonically increases whenever TreeCRDT persistence work is queued. */
export const getTreecrdtWriteBarrierVersion = (): number => pendingTreecrdtWriteVersion

/** Returns true while a write is queued or in progress. */
export const isTreecrdtWritePending = (): boolean => pendingTreecrdtWrite !== null

/** Waits until TreeCRDT persistence is idle, including work queued while waiting. */
export async function waitForTreecrdtWriteBarrier(): Promise<void> {
  let pending: Promise<void> | null
  do {
    pending = pendingTreecrdtWrite
    await pending
  } while (pending !== pendingTreecrdtWrite)

  if (pendingTreecrdtWriteError) {
    const err = pendingTreecrdtWriteError
    pendingTreecrdtWriteError = null
    throw err
  }
}

/** Creates local write metadata used to identify materialization events already applied optimistically by the app. */
export function createTreecrdtLocalWriteOptions(): LocalWriteOptions {
  localWriteCounter += 1
  return { writeId: `${localWriteIdPrefix}${localWriteCounter}` }
}

/** True when a materialization event was produced by this tab's own optimistic TreeCRDT write. */
export const isTreecrdtLocalMaterialization = (event: MaterializationEvent): boolean => {
  return (
    event.changes.length > 0 &&
    event.changes.every(change => {
      const writeIds = change.source?.writeIds
      return !!writeIds?.length && writeIds.every(writeId => writeId.startsWith(localWriteIdPrefix))
    })
  )
}

export default {
  createTreecrdtLocalWriteOptions,
  getTreecrdtWriteBarrierVersion,
  isTreecrdtLocalMaterialization,
  isTreecrdtWritePending,
  waitForTreecrdtWriteBarrier,
  withTreecrdtWriteBarrier,
}
