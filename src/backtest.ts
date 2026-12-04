import type { BillingPrice, UsageRequestRecord } from './billing.ts'
import { calculateRequestCost, resolveBillingPrice } from './billing.ts'
import { compareTime } from './time-order.ts'
import { medianTokenShape } from './token-shape.ts'

/** Earlier same-model requests needed before a turn can be predicted. */
export const BACKTEST_MIN_HISTORY = 3
/** Predictions needed before an error band is reported. */
export const BACKTEST_MIN_SAMPLES = 3
/** Most recent predictions summarised. */
export const BACKTEST_LIMIT = 20
/** A prediction within this relative error counts as "close". */
export const BACKTEST_CLOSE_ERROR = 0.25

export type BacktestBand = 'good' | 'fair' | 'poor'

export interface AdviceBacktest {
  /** Past turns that were predicted from the turns before them. */
  samples: number
  /** Median of |predicted - actual| / actual, 0..n (0.12 = 12%). */
  medianAbsError: number
  /** Median of (predicted - actual) / actual; negative means estimates tend to run low. */
  bias: number
  /** Share of predicted turns within ±25% of the actual cost, 0..1. */
  withinBand: number
  band: BacktestBand
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right)
  const mid = Math.floor((sorted.length - 1) / 2)
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid]! + sorted[mid + 1]!) / 2
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000
}

export function backtestBand(medianAbsError: number): BacktestBand {
  return medianAbsError <= 0.15 ? 'good' : medianAbsError <= 0.35 ? 'fair' : 'poor'
}

/**
 * Replay the session: for each priced request, estimate its cost from the
 * median token shape of the preceding same-model requests (the same method the
 * advisor uses for the next turn) and compare it with what it actually cost.
 * Relative errors make mixed currencies comparable. Returns undefined when the
 * log is too short to say anything.
 */
export function backtestAdvice(
  records: readonly UsageRequestRecord[],
  overrides: readonly BillingPrice[] = [],
  sampleLimit = 8,
): AdviceBacktest | undefined {
  const ordered = records
    .filter(record => record.billingStatus === 'priced' && record.provider !== null && record.model !== null)
    .sort((left, right) => compareTime(left.time, right.time) || left.seq - right.seq)
  const errors: number[] = []
  for (let index = BACKTEST_MIN_HISTORY; index < ordered.length; index++) {
    const target = ordered[index]!
    const history = ordered.slice(0, index)
      .filter(record => record.provider === target.provider && record.model === target.model)
      .slice(-Math.max(sampleLimit, 1))
    if (history.length < BACKTEST_MIN_HISTORY) continue
    const time = Date.parse(target.time)
    if (!Number.isFinite(time)) continue
    const price = resolveBillingPrice(target.provider!, target.model!, time, overrides)
    const shape = medianTokenShape(history)
    if (price === undefined || shape === undefined) continue
    const actual = calculateRequestCost(target, price, time)
    if (!(actual > 0)) continue
    errors.push((calculateRequestCost(shape, price, time) - actual) / actual)
  }
  const recent = errors.slice(-BACKTEST_LIMIT)
  if (recent.length < BACKTEST_MIN_SAMPLES) return undefined
  const medianAbsError = round(median(recent.map(Math.abs)))
  return {
    samples: recent.length,
    medianAbsError,
    bias: round(median(recent)),
    withinBand: round(recent.filter(value => Math.abs(value) <= BACKTEST_CLOSE_ERROR).length / recent.length),
    band: backtestBand(medianAbsError),
  }
}
