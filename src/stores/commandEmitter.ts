import Emitter from 'emitter20'

/**
 * Carries one-off signals about commands that change no state.
 *
 * - `command` — before a command executes, once its caller has decided to execute it, or before a tap moves the cursor. Each Editable saves the edit waiting in its throttle, so that the command or the move comes after it in the undo history. The find bar moves the cursor to its current match before a command, but not before a tap, which carries no command.
 * - `commandSucceeded` — after a top-level invocation succeeds, with its CommandSuccess outcome.
 * - `pinnedGestureDryRun` — the pinned command's gesture was traced over the Mobile Command Universe as a dry run.
 * - `pinnedGestureRejected` — a gesture other than the pinned command's was traced while its tooltip was open, whether or not it matches a command.
 */
const commandEmitter = new Emitter()

export default commandEmitter
