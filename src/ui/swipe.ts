// A horizontal swipe, told apart from a scroll with a thumb that drifts sideways.
export const SWIPE_MIN_PX = 60
/** The drag must be mostly sideways: this many times further across than down. */
export const SWIPE_DOMINANCE = 1.5

export function swipeDirection(dx: number, dy: number): 'left' | 'right' | null {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null
  if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * SWIPE_DOMINANCE) return null
  return dx < 0 ? 'left' : 'right'
}
