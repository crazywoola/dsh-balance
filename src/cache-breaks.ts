import type { BillingPrice, UsageRequestRecord } from './billing.ts'
import { calculateRequestCost, resolveBillingPrice } from './billing.ts'

/** Most recent breaks returned with advice. */
export const CACHE_BREAK_LIMIT = 3
/** A prompt must be at least this large for a hit-ratio drop to mean anything. */
export const CACHE_BREAK_MIN_PROMPT_TOKENS = 2000
/** The previous request must have hit at least this share of its prompt. */
export const CACHE_BREAK_MIN_PREVIOUS_RATIO = 0.5
/** The hit ratio must fall by at least this much (absolute) to count as a collapse. */
export const CACHE_BREAK_MIN_DROP = 0.4

export type CacheBreakCause = 'model-switch' | 'context-shrink' | 'prefix-change'

export interface CacheBreak {
  sessionId: string
  seq: number
  turn: number
  step: number
  time: string
  provider: string
  model: string
  cause: CacheBreakCause
  /** True when this is the most recent priced request, i.e. the next turn starts from a freshly broken cache. */
  latest: boolean
  /** True only for a prefix change: model switches and compactions reset the cache by design, so they are not actionable. */
  avoidable: boolean
  previousHitRatio: number
  hitRatio: number
  /** Estimated extra spend versus keeping the previous cache-hit prefix; native currency of the price. Only set for avoidable breaks. */
  extraCostUsd?: number
  extraCostCny?: number
}

function promptTokens(record: UsageRequestRecord): number {
  return record.inputTokens + record.cacheWriteTokens + record.cacheReadTokens
}

function hitRatio(record: UsageRequestRecord): number {
  const total = promptTokens(record)
  return total === 0 ? 0 : record.cacheReadTokens / total
}

/** Chronological order; ISO strings with different UTC offsets do not sort correctly as text. */
function compareTime(left: string, right: string): number {
  const a = Date.parse(left)
  const b = Date.parse(right)
  if (Number.isFinite(a) && Number.isFinite(b)) return a - b
  return left.localeCompare(right)
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function roundMoney(value: number): number {
  return Math.round(value * 1_000_000_000_000) / 1_000_000_000_000
}

/**
 * Flag requests whose cache-hit share collapsed relative to the previous priced
 * request, with a likely cause and the extra cost versus keeping the prefix.
 * Cause is a heuristic: a different model/provider resets the cache, a much
 * smaller prompt looks like a compaction or new context, anything else is a
 * prefix change. Newest breaks first, capped at `limit`.
 */
export function detectCacheBreaks(
  records: readonly UsageRequestRecord[],
  overrides: readonly BillingPrice[] = [],
  limit = CACHE_BREAK_LIMIT,
): CacheBreak[] {
  const ordered = records
    .filter(record => record.billingStatus === 'priced' && record.provider !== null && record.model !== null && promptTokens(record) > 0)
    .sort((left, right) => compareTime(left.time, right.time) || left.seq - right.seq)
  const breaks: CacheBreak[] = []
  for (let index = 1; index < ordered.length; index++) {
    const previous = ordered[index - 1]!
    const record = ordered[index]!
    const before = hitRatio(previous)
    const after = hitRatio(record)
    if (promptTokens(record) < CACHE_BREAK_MIN_PROMPT_TOKENS) continue
    if (before < CACHE_BREAK_MIN_PREVIOUS_RATIO || before - after < CACHE_BREAK_MIN_DROP) continue
    const sameTarget = previous.provider === record.provider && previous.model === record.model
    const cause: CacheBreakCause = !sameTarget ? 'model-switch'
      : promptTokens(record) < promptTokens(previous) * 0.6 ? 'context-shrink'
        : 'prefix-change'
    const found: CacheBreak = {
      sessionId: record.sessionId,
      seq: record.seq,
      turn: record.turn,
      step: record.step,
      time: record.time,
      provider: record.provider!,
      model: record.model!,
      cause,
      latest: index === ordered.length - 1,
      avoidable: cause === 'prefix-change',
      previousHitRatio: round(before, 3),
      hitRatio: round(after, 3),
    }
    const time = Date.parse(record.time)
    const price = Number.isFinite(time) ? resolveBillingPrice(record.provider!, record.model!, time, overrides) : undefined
    if (price !== undefined && cause === 'prefix-change') {
      const total = promptTokens(record)
      const keepHit = Math.min(record.cacheReadTokens + Math.round((before - after) * total), total)
      const usage = {
        inputTokens: Math.max(total - keepHit - record.cacheWriteTokens, 0),
        outputTokens: record.outputTokens,
        cacheReadTokens: keepHit,
        cacheWriteTokens: record.cacheWriteTokens,
      }
      const actual = calculateRequestCost({ ...usage, inputTokens: record.inputTokens, cacheReadTokens: record.cacheReadTokens }, price, time)
      const extra = roundMoney(Math.max(actual - calculateRequestCost(usage, price, time), 0))
      if (price.currency === 'CNY') found.extraCostCny = extra
      else found.extraCostUsd = extra
    }
    breaks.push(found)
  }
  return breaks.slice(-Math.max(limit, 0)).reverse()
}
