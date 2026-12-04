import type { BillingPrice, UsageRequestRecord } from './billing.ts'
import { calculateRequestCost, resolveBillingPrice } from './billing.ts'

/** Most recent compactions returned with advice. */
export const COMPACTION_LIMIT = 3
/** The prompt before the event must be at least this large. */
export const COMPACTION_MIN_PREVIOUS_TOKENS = 2000
/** The prompt must shrink to below this share of the previous prompt. */
export const COMPACTION_MAX_RATIO = 0.6

/**
 * - `pending`: no request after the compaction turn yet, so nothing to compare.
 * - `recovering`: later turns are cheaper but the cache-miss premium is not earned back yet.
 * - `paid-back`: the cheaper turns since have covered the premium.
 * - `no-payback`: the turns after were not cheaper than before the compaction.
 */
export type CompactionStatus = 'pending' | 'recovering' | 'paid-back' | 'no-payback'

export interface CompactionEvent {
  sessionId: string
  seq: number
  turn: number
  time: string
  provider: string
  model: string
  promptBefore: number
  promptAfter: number
  status: CompactionStatus
  /** Requests seen after the compaction turn. */
  turnsSince: number
  /** Turns needed to earn back the premium; set when each later turn is cheaper. */
  paybackTurns?: number
  /** Cost of the compaction turn minus the follow-up turn: what the cold cache cost. Native currency. */
  premiumUsd?: number
  premiumCny?: number
  /** Cost of a turn before compaction minus the follow-up turn. May be negative. Native currency. */
  savingsPerTurnUsd?: number
  savingsPerTurnCny?: number
}

function promptTokens(record: UsageRequestRecord): number {
  return record.inputTokens + record.cacheWriteTokens + record.cacheReadTokens
}

function compareTime(left: string, right: string): number {
  const a = Date.parse(left)
  const b = Date.parse(right)
  if (Number.isFinite(a) && Number.isFinite(b)) return a - b
  return left.localeCompare(right)
}

function roundMoney(value: number): number {
  return Math.round(value * 1_000_000_000_000) / 1_000_000_000_000
}

/**
 * Find compactions in the session log (the prompt shrank sharply on the same
 * model) and report what the cold-cache turn cost, whether later turns are
 * cheaper, and after how many turns that pays back. Estimates from logged
 * token shapes; the summarizer request itself is not in the log.
 * Newest first, capped at `limit`.
 */
export function detectCompactions(
  records: readonly UsageRequestRecord[],
  overrides: readonly BillingPrice[] = [],
  limit = COMPACTION_LIMIT,
): CompactionEvent[] {
  const ordered = records
    .filter(record => record.billingStatus === 'priced' && record.provider !== null && record.model !== null && promptTokens(record) > 0)
    .sort((left, right) => compareTime(left.time, right.time) || left.seq - right.seq)
  const events: CompactionEvent[] = []
  for (let index = 1; index < ordered.length; index++) {
    const before = ordered[index - 1]!
    const record = ordered[index]!
    if (before.provider !== record.provider || before.model !== record.model) continue
    if (promptTokens(before) < COMPACTION_MIN_PREVIOUS_TOKENS) continue
    if (promptTokens(record) >= promptTokens(before) * COMPACTION_MAX_RATIO) continue
    const time = Date.parse(record.time)
    const price = Number.isFinite(time) ? resolveBillingPrice(record.provider!, record.model!, time, overrides) : undefined
    if (price === undefined) continue
    const cost = (item: UsageRequestRecord) => calculateRequestCost({
      inputTokens: item.inputTokens, outputTokens: item.outputTokens,
      cacheReadTokens: item.cacheReadTokens, cacheWriteTokens: item.cacheWriteTokens,
    }, price, Date.parse(item.time))
    const after = ordered[index + 1]
    const sameTarget = after !== undefined && after.provider === record.provider && after.model === record.model
    const turnsSince = ordered.length - 1 - index
    const event: CompactionEvent = {
      sessionId: record.sessionId, seq: record.seq, turn: record.turn, time: record.time,
      provider: record.provider!, model: record.model!,
      promptBefore: promptTokens(before), promptAfter: promptTokens(record),
      status: 'pending', turnsSince,
    }
    if (sameTarget) {
      const premium = roundMoney(Math.max(cost(record) - cost(after), 0))
      const savings = roundMoney(cost(before) - cost(after))
      if (price.currency === 'CNY') { event.premiumCny = premium; event.savingsPerTurnCny = savings }
      else { event.premiumUsd = premium; event.savingsPerTurnUsd = savings }
      if (savings <= 0) event.status = 'no-payback'
      else {
        event.paybackTurns = Math.max(Math.ceil(premium / savings), 1)
        event.status = turnsSince >= event.paybackTurns ? 'paid-back' : 'recovering'
      }
    }
    events.push(event)
  }
  return events.slice(-Math.max(limit, 0)).reverse()
}
