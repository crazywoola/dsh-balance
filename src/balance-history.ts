import { isPeakHour, nextPeriodChange } from './pricing.ts'
import { compareTime } from './time-order.ts'
import type { BalanceHistoryPoint, BalanceInfo, BalanceRunway, BalanceSuccess } from './types.ts'

/** Keep at most 90 days of snapshots so a runway can be estimated across restarts. */
export const BALANCE_HISTORY_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000

/** Hard cap so a very chatty refresh loop cannot grow the file without bound. */
export const BALANCE_HISTORY_MAX_POINTS = 400

/** A numeric runway needs enough wall-clock time to avoid wild rates from two quick refreshes. */
export const RUNWAY_MIN_ELAPSED_MS = 60 * 60 * 1000

/** Display cap: longer estimates are reported as "90+ days". */
export const RUNWAY_MAX_DAYS = 90


export interface RunwayOptions {
  /** When true, also estimate peak vs off-peak DeepSeek rates. */
  peakAware?: boolean
  /** Instant used for "current period"; defaults to the latest snapshot. */
  at?: number
}

export function historyPointFromBalance(value: Pick<BalanceSuccess, 'fetchedAt' | 'isAvailable' | 'balanceInfos'>): BalanceHistoryPoint {
  return {
    fetchedAt: value.fetchedAt,
    isAvailable: value.isAvailable,
    balances: value.balanceInfos.map(info => ({ currency: info.currency, totalBalance: info.totalBalance })),
  }
}

/** Oldest-first, age-capped, de-duplicated by `fetchedAt`. */
export function pruneBalanceHistory(points: readonly BalanceHistoryPoint[], nowMs: number): BalanceHistoryPoint[] {
  const cutoff = nowMs - BALANCE_HISTORY_MAX_AGE_MS
  const byTime = new Map<string, BalanceHistoryPoint>()
  const sorted = [...points].sort((left, right) => compareTime(left.fetchedAt, right.fetchedAt) || left.fetchedAt.localeCompare(right.fetchedAt))
  for (const point of sorted) {
    const time = Date.parse(point.fetchedAt)
    if (Number.isFinite(time) && time < cutoff) continue
    byTime.set(point.fetchedAt, point)
  }
  return [...byTime.values()].slice(-BALANCE_HISTORY_MAX_POINTS)
}

/** Append one live observation and return the pruned, oldest-first history for the provider. */
export function recordBalanceHistory(
  history: Map<string, BalanceHistoryPoint[]>,
  providerId: string,
  value: Pick<BalanceSuccess, 'fetchedAt' | 'isAvailable' | 'balanceInfos'>,
  nowMs = Date.parse(value.fetchedAt),
): BalanceHistoryPoint[] {
  const at = Number.isFinite(nowMs) ? nowMs : Date.now()
  const points = pruneBalanceHistory([...(history.get(providerId) ?? []), historyPointFromBalance(value)], at)
  history.set(providerId, points)
  return points
}

/** Same-currency observations, case-insensitive, in chronological order, with parseable times and amounts. */
export function historySeries(history: readonly BalanceHistoryPoint[], currency: string): { time: number; value: number; currency: string }[] {
  const wanted = currency.toUpperCase()
  const series: { time: number; value: number; currency: string }[] = []
  for (const point of history) {
    const time = Date.parse(point.fetchedAt)
    if (!Number.isFinite(time)) continue
    const row = point.balances.find(item => item.currency.toUpperCase() === wanted)
    if (row === undefined) continue
    const value = Number(row.totalBalance)
    if (!Number.isFinite(value)) continue
    series.push({ time, value, currency: row.currency })
  }
  return series.sort((left, right) => left.time - right.time)
}

/** Map a time series onto an SVG viewBox; X is wall-clock time, not observation index. */
export function sparklineCoords(
  points: readonly { time: number; value: number }[],
  width = 100,
  height = 28,
): { x: number; y: number }[] {
  if (points.length === 0) return []
  const values = points.map(point => point.value)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min
  const start = points[0]!.time
  const elapsed = points.at(-1)!.time - start
  return points.map(point => ({
    x: elapsed === 0 ? width : ((point.time - start) / elapsed) * width,
    y: span === 0 ? height / 2 : height - 2 - ((point.value - min) / span) * (height - 4),
  }))
}

/** Peak vs off-peak duration between two instants, using the DeepSeek Beijing calendar. */
export function periodSplitMs(fromMs: number, toMs: number): { peakMs: number; offPeakMs: number } {
  if (!(toMs > fromMs)) return { peakMs: 0, offPeakMs: 0 }
  let peakMs = 0
  let offPeakMs = 0
  let cursor = fromMs
  for (let i = 0; i < 20_000 && cursor < toMs; i += 1) {
    const boundary = nextPeriodChange(new Date(cursor)).getTime()
    const next = Math.min(Number.isFinite(boundary) && boundary > cursor ? boundary : cursor + 60_000, toMs)
    const duration = next - cursor
    if (isPeakHour(new Date(cursor))) peakMs += duration
    else offPeakMs += duration
    cursor = next
  }
  return { peakMs, offPeakMs }
}

function currenciesOf(infos: readonly BalanceInfo[] | undefined, history: readonly BalanceHistoryPoint[]): string[] {
  const seen = new Set<string>()
  const labels: string[] = []
  const add = (currency: string) => {
    const key = currency.toUpperCase()
    if (seen.has(key)) return
    seen.add(key)
    labels.push(currency)
  }
  for (const info of infos ?? []) add(info.currency)
  for (const point of history) {
    for (const row of point.balances) add(row.currency)
  }
  return labels
}

/**
 * Estimate days of balance left from recent drops. Rising intervals are treated as
 * top-ups and skipped (spend during a top-up cannot be separated). Equal balances
 * count as idle time. Peak/off-peak rates use DeepSeek windows when `peakAware`.
 */
export function estimateRunway(
  history: readonly BalanceHistoryPoint[],
  currency: string,
  options: RunwayOptions = {},
): BalanceRunway {
  const series = historySeries(history, currency)
  const label = series.at(-1)?.currency ?? currency
  if (series.length < 2) return { currency: label, status: 'insufficient' }

  let spend = 0
  let elapsedMs = 0
  let first = 0
  let last = 0
  let rising = false
  let peakSpend = 0
  let peakMs = 0
  let offPeakSpend = 0
  let offPeakMs = 0

  for (let index = 1; index < series.length; index += 1) {
    const previous = series[index - 1]!
    const current = series[index]!
    const duration = current.time - previous.time
    if (!(duration > 0)) continue
    const delta = previous.value - current.value
    if (delta < 0) {
      rising = true
      continue
    }
    spend += delta
    elapsedMs += duration
    if (first === 0) first = previous.time
    last = current.time
    if (options.peakAware === true) {
      const split = periodSplitMs(previous.time, current.time)
      const weighted = split.peakMs * 2 + split.offPeakMs
      if (weighted > 0 && delta > 0) {
        peakSpend += delta * (split.peakMs * 2) / weighted
        offPeakSpend += delta * split.offPeakMs / weighted
      }
      peakMs += split.peakMs
      offPeakMs += split.offPeakMs
    }
  }

  if (elapsedMs < RUNWAY_MIN_ELAPSED_MS) {
    return { currency: label, status: rising && spend === 0 ? 'topped-up' : 'insufficient' }
  }
  if (spend <= 0) {
    return { currency: label, status: rising ? 'topped-up' : 'no-spend' }
  }

  const burnPerDay = spend / (elapsedMs / 86_400_000)
  const daysLeft = series.at(-1)!.value / burnPerDay
  const at = options.at ?? series.at(-1)!.time
  const runway: BalanceRunway = {
    currency: label,
    status: 'ok',
    daysLeft,
    burnPerDay,
    windowStart: new Date(first).toISOString(),
    windowEnd: new Date(last).toISOString(),
  }

  if (options.peakAware === true) {
    const dayMs = 86_400_000
    if (peakMs >= RUNWAY_MIN_ELAPSED_MS / 4 && peakSpend > 0) {
      runway.peakDaysLeft = series.at(-1)!.value / (peakSpend / (peakMs / dayMs))
    }
    if (offPeakMs >= RUNWAY_MIN_ELAPSED_MS / 4 && offPeakSpend > 0) {
      runway.offPeakDaysLeft = series.at(-1)!.value / (offPeakSpend / (offPeakMs / dayMs))
    }
    if (runway.peakDaysLeft !== undefined || runway.offPeakDaysLeft !== undefined) {
      runway.currentPeriod = isPeakHour(new Date(at)) ? 'peak' : 'off-peak'
    }
  }
  return runway
}

/** One runway row per currency present on the latest balance (or in history). */
export function estimateRunways(
  history: readonly BalanceHistoryPoint[],
  value: Pick<BalanceSuccess, 'balanceInfos' | 'fetchedAt'>,
  options: RunwayOptions = {},
): BalanceRunway[] {
  const at = options.at ?? Date.parse(value.fetchedAt)
  return currenciesOf(value.balanceInfos, history)
    .map(currency => estimateRunway(history, currency, { ...options, ...(Number.isFinite(at) ? { at } : {}) }))
}
