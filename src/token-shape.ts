import type { BillingUsage, UsageRequestRecord } from './billing.ts'

/** Median of a non-empty list of non-negative token counts, rounded to an integer. */
export function medianTokens(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right)
  const mid = Math.floor((sorted.length - 1) / 2)
  if (sorted.length % 2 === 1) return sorted[mid]!
  return Math.round((sorted[mid]! + sorted[mid + 1]!) / 2)
}

/** Per-bucket median of the sample; fields are independent and may not match any one request. */
export function medianTokenShape(records: readonly UsageRequestRecord[]): BillingUsage | undefined {
  if (records.length === 0) return undefined
  return {
    inputTokens: medianTokens(records.map(record => record.inputTokens)),
    outputTokens: medianTokens(records.map(record => record.outputTokens)),
    cacheReadTokens: medianTokens(records.map(record => record.cacheReadTokens)),
    cacheWriteTokens: medianTokens(records.map(record => record.cacheWriteTokens)),
  }
}
