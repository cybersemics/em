/* eslint-disable import/prefer-default-export -- bridge module */
import type { MaterializationEvent } from '@treecrdt/interface/engine'
import type Index from '../../../@types/IndexType'
import type Lexeme from '../../../@types/Lexeme'
import type Thought from '../../../@types/Thought'
import type { ThoughtspaceMaterializationBridge } from '../../thoughtspace'
import { waitForTreecrdtWriteBarrier } from '../writeBarrier'
import { enqueueMaterializedThoughtsToStoreWork } from './materializationQueue'
import { type MaterializationStore, refreshThoughtsFromMaterializationChanges } from './materializationThoughtUpdates'

/** Dependencies captured when a client registers its materialization listener. */
type MaterializationContext = Readonly<{
  bridge: ThoughtspaceMaterializationBridge
  db: MaterializationStore
  /** Dependencies captured at event delivery, before queued reads replace their paths. */
  keys: Set<string>
  readUpdates: (keys: Set<string>, before: Index<Lexeme>) => Promise<Index<Lexeme | null>>
  /** Resolves once every change materialized so far is in the attribute index. */
  indexed: () => Promise<void>
}>

/**
 * After remote TreeCRDT ops are materialized into SQLite, refresh the app-facing thoughtspace in one batch.
 * This is used for cross-tab and server sync events; same-tab local writes are already applied optimistically.
 */
export async function applyMaterializedThoughtsToStore(
  event: MaterializationEvent,
  { bridge, db, indexed, keys, readUpdates }: MaterializationContext,
): Promise<void> {
  if (event.changes.length === 0) return

  // Local writes and materialization callbacks can race. Wait for queued em -> TreeCRDT writes before reading
  // SQLite back into app state, otherwise a remote refresh can reapply stale rows over newer optimistic state.
  await waitForTreecrdtWriteBarrier()

  // Thought reads include attribute children, and writes don't wait for the index, so wait until it has applied this
  // event and the local writes before it.
  await indexed()

  const snapshot = bridge.getSnapshot()
  const { deletedIds, thoughts, missingKeys } = await refreshThoughtsFromMaterializationChanges(
    event.changes,
    db,
    snapshot,
  )

  const lexemeIndexUpdates = await readUpdates(new Set([...keys, ...missingKeys]), snapshot.lexemeIndex)
  const thoughtIndexUpdates: Index<Thought | null> = {}

  for (const id of deletedIds) {
    thoughtIndexUpdates[id] = null
  }

  for (const latest of thoughts) {
    const thoughtInState = snapshot.thoughtIndex[latest.id]
    const parentInState = snapshot.thoughtIndex[latest.parentId]
    // Pending is not part of the TreeCRDT payload. Preserve the local UI flag until auth/sync handling owns it.
    const pending = thoughtInState?.pending || parentInState?.pending
    const latestWithPending = {
      ...latest,
      ...(pending ? { pending } : null),
    }

    thoughtIndexUpdates[latest.id] = latestWithPending
  }

  if (Object.keys(thoughtIndexUpdates).length > 0 || Object.keys(lexemeIndexUpdates).length > 0) {
    await bridge.apply({ thoughtIndex: thoughtIndexUpdates, lexemeIndex: lexemeIndexUpdates })
  }
}

/** Serializes materialization refreshes so overlapping async events cannot apply out of order. */
export function enqueueMaterializedThoughtsToStore(
  event: MaterializationEvent,
  context: MaterializationContext,
): Promise<void> {
  return enqueueMaterializedThoughtsToStoreWork(() => applyMaterializedThoughtsToStore(event, context))
}
