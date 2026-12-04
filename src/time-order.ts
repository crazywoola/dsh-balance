/** Chronological order; ISO strings with different UTC offsets do not sort correctly as text. */
export function compareTime(left: string, right: string): number {
  const a = Date.parse(left)
  const b = Date.parse(right)
  if (Number.isFinite(a) && Number.isFinite(b)) return a - b
  return left.localeCompare(right)
}
