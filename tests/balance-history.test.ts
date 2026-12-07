import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  estimateRunway,
  historySeries,
  periodSplitMs,
  pruneBalanceHistory,
  recordBalanceHistory,
  RUNWAY_MIN_ELAPSED_MS,
  sparklineCoords,
} from '../src/balance-history.ts'
import {
  loadBalanceHistoryFile,
  parseBalanceHistoryFile,
  resolveBalanceHistoryPath,
  saveBalanceHistoryFile,
} from '../src/balance-history-store.ts'
import type { BalanceHistoryPoint } from '../src/types.ts'

const hour = 3_600_000

function point(at: number, amount: string, currency = 'CNY'): BalanceHistoryPoint {
  return { fetchedAt: new Date(at).toISOString(), isAvailable: true, balances: [{ currency, totalBalance: amount }] }
}

describe('resolveBalanceHistoryPath', () => {
  it('uses $DSH_HOME and ignores a blank value', () => {
    expect(resolveBalanceHistoryPath({})).toBeUndefined()
    expect(resolveBalanceHistoryPath({ DSH_HOME: '  ' })).toBeUndefined()
    expect(resolveBalanceHistoryPath({ DSH_HOME: '/tmp/dsh-home' })).toBe(join('/tmp/dsh-home', 'dsh-balance', 'balance-history.json'))
  })
})

describe('historySeries and sparklineCoords', () => {
  it('matches currency case-insensitively and spaces X by wall-clock time', () => {
    const start = Date.parse('2026-12-01T00:00:00Z')
    const history = [
      point(start + 10 * hour, '8', 'cny'),
      point(start, '10', 'CNY'),
      point(start + 2 * hour, '9', 'Cny'),
      point(start, '99', 'USD'),
    ]
    const series = historySeries(history, 'cny')
    expect(series.map(item => item.value)).toEqual([10, 9, 8])
    expect(series.every(item => item.currency.toUpperCase() === 'CNY')).toBe(true)

    const coords = sparklineCoords(series)
    expect(coords).toHaveLength(3)
    expect(coords[0]!.x).toBe(0)
    expect(coords[1]!.x).toBeCloseTo(20, 8)
    expect(coords[2]!.x).toBe(100)
    // Evenly spaced-by-index would have put the middle point at x=50.
    expect(coords[1]!.x).toBeLessThan(30)
  })
})

describe('pruneBalanceHistory', () => {
  it('drops snapshots older than 90 days and de-duplicates fetchedAt', () => {
    const now = Date.parse('2026-12-07T00:00:00Z')
    const kept = pruneBalanceHistory([
      point(now - 91 * 24 * hour, '40'),
      point(now - 2 * hour, '30'),
      { ...point(now - 2 * hour, '29'), balances: [{ currency: 'CNY', totalBalance: '29' }] },
      point(now, '20'),
    ], now)
    expect(kept.map(item => item.balances[0]?.totalBalance)).toEqual(['29', '20'])
  })
})

describe('estimateRunway', () => {
  it('needs a drop and at least an hour of elapsed observations', () => {
    const start = Date.parse('2026-12-07T00:00:00Z')
    expect(estimateRunway([point(start, '10')], 'CNY').status).toBe('insufficient')
    expect(estimateRunway([point(start, '10'), point(start + 10 * 60_000, '9')], 'CNY').status).toBe('insufficient')
    expect(estimateRunway([point(start, '10'), point(start + 2 * hour, '10')], 'CNY').status).toBe('no-spend')
    expect(estimateRunway([point(start, '10'), point(start + 2 * hour, '20')], 'CNY').status).toBe('topped-up')
  })

  it('skips top-up intervals and estimates days left from later spend', () => {
    const start = Date.parse('2026-12-07T00:00:00Z')
    // 10 → 20 (top-up, ignored) → 8 over 8 hours: spend 12 in 8h = 36/day, 8 left ≈ 0.222 days.
    const runway = estimateRunway([
      point(start, '10'),
      point(start + 2 * hour, '20'),
      point(start + 10 * hour, '8'),
    ], 'cny')
    expect(runway.status).toBe('ok')
    expect(runway.currency).toBe('CNY')
    expect(runway.burnPerDay).toBeCloseTo(36, 8)
    expect(runway.daysLeft).toBeCloseTo(8 / 36, 8)
    expect(runway.windowStart).toBe(new Date(start + 2 * hour).toISOString())
    expect(runway.windowEnd).toBe(new Date(start + 10 * hour).toISOString())
  })

  it('splits DeepSeek peak and off-peak burn when the window covers both', () => {
    // Monday 2026-12-07 08:00–16:00 Beijing = 00:00–08:00 UTC.
    // Peak windows 09:00–12:00 and 14:00–16:00 (end of sample) = 5h peak, 3h off-peak.
    const start = Date.parse('2026-12-07T00:00:00Z')
    const end = start + 8 * hour
    const split = periodSplitMs(start, end)
    expect(split.peakMs).toBe(5 * hour)
    expect(split.offPeakMs).toBe(3 * hour)

    // Spend 13 over the 8 hours. Weighted split uses 2× peak hours: peak share 10/13, off-peak 3/13.
    const runway = estimateRunway([point(start, '113'), point(end, '100')], 'CNY', { peakAware: true, at: end })
    expect(runway.status).toBe('ok')
    expect(runway.daysLeft).toBeCloseTo(100 / (13 / (8 / 24)), 8)
    expect(runway.currentPeriod).toBe('peak') // 16:00 Beijing is still in the 14–18 window
    const peakSpend = 13 * (10 / 13)
    const offSpend = 13 * (3 / 13)
    expect(runway.peakDaysLeft).toBeCloseTo(100 / (peakSpend / (5 / 24)), 5)
    expect(runway.offPeakDaysLeft).toBeCloseTo(100 / (offSpend / (3 / 24)), 5)
    expect(runway.peakDaysLeft!).toBeLessThan(runway.offPeakDaysLeft!)
  })
})

describe('balance history file', () => {
  it('round-trips valid snapshots and ignores a corrupt file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dsh-balance-history-'))
    const file = join(dir, 'balance-history.json')
    const history = new Map<string, BalanceHistoryPoint[]>()
    recordBalanceHistory(history, 'deepseek', {
      fetchedAt: '2026-12-07T00:00:00.000Z',
      isAvailable: true,
      balanceInfos: [{ currency: 'CNY', totalBalance: '12.5' }],
    })
    saveBalanceHistoryFile(file, history)
    const loaded = loadBalanceHistoryFile(file)
    expect(loaded.get('deepseek')).toEqual(history.get('deepseek'))
    expect(JSON.parse(readFileSync(file, 'utf8')).version).toBe(1)

    writeFileSync(file, '{not json')
    expect(loadBalanceHistoryFile(file).size).toBe(0)
    expect(parseBalanceHistoryFile('{"version":2,"providers":{}}').size).toBe(0)
  })
})

describe('recordBalanceHistory', () => {
  it('keeps a running, oldest-first series per provider', () => {
    const history = new Map<string, BalanceHistoryPoint[]>()
    const start = Date.parse('2026-12-07T00:00:00Z')
    expect(recordBalanceHistory(history, 'deepseek', {
      fetchedAt: new Date(start).toISOString(),
      isAvailable: true,
      balanceInfos: [{ currency: 'CNY', totalBalance: '10' }],
    })).toHaveLength(1)
    const second = recordBalanceHistory(history, 'deepseek', {
      fetchedAt: new Date(start + RUNWAY_MIN_ELAPSED_MS).toISOString(),
      isAvailable: true,
      balanceInfos: [{ currency: 'CNY', totalBalance: '8' }],
    })
    expect(second).toHaveLength(2)
    expect(second[1]?.balances[0]?.totalBalance).toBe('8')
    recordBalanceHistory(history, 'stepfun', {
      fetchedAt: new Date(start).toISOString(),
      isAvailable: null,
      balanceInfos: [{ currency: 'CNY', totalBalance: '1' }],
    })
    expect(history.get('deepseek')).toHaveLength(2)
    expect(history.get('stepfun')).toHaveLength(1)
  })
})
