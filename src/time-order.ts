/**
 * Chronological order; ISO strings with different UTC offsets do not sort correctly as text.
 * Unparseable timestamps sort before every valid one (and tie with each other), so the
 * comparator stays transitive and callers fall back to `seq` for a stable order.
 */
export function compareTime(left: string, right: string): number {
  const a = Date.parse(left)
  const b = Date.parse(right)
  const aValid = Number.isFinite(a)
  const bValid = Number.isFinite(b)
  if (aValid && bValid) return a - b
  if (aValid) return 1
  if (bValid) return -1
  return 0
}
