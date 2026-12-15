import { TOUCH_SLOP } from '../../constants'

/** How long the finger must rest before the ghost starts to charge, so a pause on the way to a release never shows any. */
export const GHOST_HOLD_GRACE_MS = 150

/** The full hold includes the initial pause before the fog starts to fill. */
const GHOST_HOLD_MS = 4000
const GHOST_CHARGE_MS = GHOST_HOLD_MS - GHOST_HOLD_GRACE_MS

/** How long a full charge takes to drain while the finger moves. Twice as fast as it charges. */
export const GHOST_DRAIN_MS = GHOST_CHARGE_MS / 2

/**
 * The charge levels at which the ghost ticks a haptic as it rises, from 0 to 1. Charging at a steady rate, they fall
 * closer and closer together, so the ticks quicken like a ratchet winding up to the discovery.
 */
export const GHOST_CHARGE_TICKS = [0.2, 0.38, 0.53, 0.66, 0.76, 0.84, 0.9, 0.95, 0.98]

/** The ghost's charge and what it needs to measure the finger's stillness from one frame to the next. */
export interface GhostCharge {
  /** How charged the ghost is, from 0 to 1. */
  charge: number
  /** Where the finger settled. It counts as still while it stays within TOUCH_SLOP of here. */
  anchor: { x: number; y: number } | null
  /** How long the finger has stayed within TOUCH_SLOP of the anchor, in ms. */
  stillFor: number
  /** How many of GHOST_CHARGE_TICKS the charge has reached. */
  ticks: number
}

/** The ghost before the finger has rested on it. */
export const initialGhostCharge: GhostCharge = { charge: 0, anchor: null, stillFor: 0, ticks: 0 }

/**
 * Advances the ghost's charge by one frame. The finger is still while it stays within TOUCH_SLOP of where it settled,
 * so the few pixels a resting finger always drifts do not count as moving. Once it has been still for
 * GHOST_HOLD_GRACE_MS the charge rises, filling in GHOST_CHARGE_MS; while the finger moves it drains twice as fast.
 * Without a finger (between gestures) nothing changes.
 */
const ghostCharge = (
  prev: GhostCharge,
  {
    point,
    dt,
  }: {
    /** Where the gesture's finger is now, or null if no gesture is in progress. */
    point: { x: number; y: number } | null
    /** How long the frame lasted, in ms. */
    dt: number
  },
): GhostCharge => {
  if (!point) return prev

  // The finger has strayed beyond the slop: it is moving, and settles again from here.
  const strayed = !prev.anchor || Math.hypot(point.x - prev.anchor.x, point.y - prev.anchor.y) > TOUCH_SLOP
  const anchor = strayed ? point : prev.anchor
  const stillFor = strayed ? 0 : prev.stillFor + dt

  // A frame can straddle the end of the pause. Only its remaining time counts towards filling the fog.
  const filling = Math.min(dt, Math.max(0, stillFor - GHOST_HOLD_GRACE_MS))
  const remaining = Math.max(0, prev.charge - (dt - filling) / GHOST_DRAIN_MS)
  // Compare elapsed time too, so rounding the fractional increments cannot cost a frame at the threshold.
  const charge = stillFor >= GHOST_HOLD_MS ? 1 : Math.min(1, remaining + filling / GHOST_CHARGE_MS)

  return { charge, anchor, stillFor, ticks: GHOST_CHARGE_TICKS.filter(tick => charge >= tick).length }
}

export default ghostCharge
