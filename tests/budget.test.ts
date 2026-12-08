import { describe, expect, it } from 'vitest'
import { buildAdvice } from '../src/advice.ts'
import { evaluateBudget, evaluateDailyBudget, normalizeDailyBudget, normalizeSessionBudget, recordsOnLocalDay, sessionSpend } from '../src/budget.ts'
import type { UsageRequestRecord } from '../src/billing.ts'
import { compareTime } from '../src/time-order.ts'

function record(seq: number, overrides: Partial<UsageRequestRecord> = {}): UsageRequestRecord {
  return {
    sessionId: 's', seq, turn: seq, step: 0, time: `2026-12-01T0${seq}:00:00.000Z`,
    provider: 'deepseek', model: 'deepseek-flash',
    inputTokens: 100_000, outputTokens: 10_000, cacheReadTokens: 400_000, cacheWriteTokens: 0,
    costUsd: 0.1, billingStatus: 'priced', ...overrides,
  }
}

const est = (costUsd: number | null, extra: { costCny?: number; combinedCny?: number | null } = {}) => ({
  kind: 'now' as const, provider: 'deepseek', model: 'm', at: '', period: 'standard' as const, pricingVersion: 'v',
  costUsd, combinedCny: extra.combinedCny ?? null, ...(extra.costCny === undefined ? {} : { costCny: extra.costCny }),
})

describe('session budget', () => {
  it('validates config and defaults to USD', () => {
    expect(normalizeSessionBudget(undefined)).toBeUndefined()
    expect(normalizeSessionBudget({ amount: 2 })).toEqual({ currency: 'USD', amount: 2 })
    expect(normalizeSessionBudget({ currency: ' cny ', amount: 5 })).toEqual({ currency: 'CNY', amount: 5 })
    expect(() => normalizeSessionBudget({ currency: 'EUR', amount: 1 })).toThrow(/USD 或 CNY/)
    expect(() => normalizeSessionBudget({ amount: 0 })).toThrow()
  })

  it('sums priced spend and flags currency that cannot be converted', () => {
    const rows = [record(1), record(2, { costUsd: null, costCny: 0.5 }), record(3, { billingStatus: 'unpriced', costUsd: 9 })]
    expect(sessionSpend(rows, 'USD')).toEqual({ spent: 0.1, partial: true })
    expect(sessionSpend(rows, 'CNY')).toEqual({ spent: 0.5, partial: true })
    expect(sessionSpend(rows, 'CNY', 7)).toEqual({ spent: 1.2, partial: false })
    // A USD budget with a fixed rate must include CNY spend, not only flag it as partial.
    expect(sessionSpend(rows, 'USD', 7)).toEqual({ spent: Math.round((0.1 + 0.5 / 7) * 1_000_000_000_000) / 1_000_000_000_000, partial: false })
  })

  it('goes ok → near → over and suggests the cheapest step', () => {
    const steps = [['now', est(0.05)], ['after-change', est(0.02)], ['fresh', est(0.3)], ['compact', undefined]] as Parameters<typeof evaluateBudget>[2]
    const ok = evaluateBudget({ currency: 'USD', amount: 1 }, [record(1)], steps)
    expect(ok).toMatchObject({ level: 'ok', spent: 0.1, remaining: 0.9, usedShare: 0.1, stepsWithinBudget: ['after-change', 'now', 'fresh'] })
    expect(ok.suggested).toBeUndefined()

    const near = evaluateBudget({ currency: 'USD', amount: 1 }, [record(1, { costUsd: 0.85 })], steps)
    expect(near).toMatchObject({ level: 'near', stepsWithinBudget: ['after-change', 'now'], suggested: 'after-change', suggestedCost: 0.02 })

    const crossing = evaluateBudget({ currency: 'USD', amount: 1 }, [record(1, { costUsd: 0.7 })], [['now', est(0.4)], ['after-change', est(0.2)]])
    expect(crossing.level).toBe('near')
    expect(crossing.stepsWithinBudget).toEqual(['after-change'])

    const over = evaluateBudget({ currency: 'USD', amount: 1 }, [record(1, { costUsd: 1.2 })], steps)
    expect(over).toMatchObject({ level: 'over', remaining: -0.2, stepsWithinBudget: [], suggested: 'after-change' })
  })

  it('compares steps in the budget currency only when convertible', () => {
    const cny = evaluateBudget({ currency: 'CNY', amount: 10 }, [record(1, { costUsd: null, costCny: 9 })], [['now', est(null, { costCny: 0.5 })], ['fresh', est(0.2)]])
    expect(cny.stepsWithinBudget).toEqual(['now'])
    expect(cny.level).toBe('near')
  })

  it('is reported by buildAdvice only when configured', () => {
    const records = [1, 2, 3].map(seq => record(seq))
    const at = new Date('2026-12-01T12:00:00Z')
    expect(buildAdvice({ sessionId: 's', records, at }).budget).toBeUndefined()
    const advice = buildAdvice({ sessionId: 's', records, at, sessionBudget: { currency: 'USD', amount: 0.31 } })
    expect(advice.budget?.spent).toBeCloseTo(0.3)
    expect(advice.budget?.level).toBe('near')
    expect(advice.budget?.suggested).toBeDefined()
  })
})

describe('compareTime with unparseable timestamps', () => {
  it('keeps a transitive order: invalid first, then by instant', () => {
    const times = ['2026-12-01T02:00:00+08:00', 'garbage', '2026-12-01T00:00:00Z', 'also bad', '2026-11-30T20:00:00Z']
    const sorted = [...times].sort(compareTime)
    expect(sorted.slice(0, 2).sort()).toEqual(['also bad', 'garbage'])
    expect(sorted.slice(2)).toEqual(['2026-12-01T02:00:00+08:00', '2026-11-30T20:00:00Z', '2026-12-01T00:00:00Z'])
    expect(compareTime('garbage', 'also bad')).toBe(0)
  })
})

describe('daily budget across sessions', () => {
  it('validates config and defaults to USD and Asia/Shanghai', () => {
    expect(normalizeDailyBudget(undefined)).toBeUndefined()
    expect(normalizeDailyBudget({ amount: 3 })).toEqual({ currency: 'USD', amount: 3, timeZone: 'Asia/Shanghai' })
    expect(normalizeDailyBudget({ currency: 'cny', amount: 20, timeZone: 'UTC' })).toEqual({ currency: 'CNY', amount: 20, timeZone: 'UTC' })
    expect(() => normalizeDailyBudget({ currency: 'EUR', amount: 1 })).toThrow(/dailyBudget\.currency/)
    expect(() => normalizeDailyBudget({ amount: -1 })).toThrow(/dailyBudget\.amount/)
    expect(() => normalizeDailyBudget({ amount: 1, timeZone: 'Mars/Base' })).toThrow(/dailyBudget\.timeZone/)
  })

  it('counts "today" by the configured timezone, not UTC', () => {
    // 2026-12-07 17:30 UTC is already 2026-12-08 01:30 in Beijing.
    const late = record(1, { time: '2026-12-07T17:30:00.000Z', sessionId: 'a' })
    const earlier = record(2, { time: '2026-12-07T10:00:00.000Z', sessionId: 'b' })
    const at = new Date('2026-12-08T02:00:00Z') // 10:00 Beijing
    const shanghai = recordsOnLocalDay([late, earlier], at, 'Asia/Shanghai')
    expect(shanghai.date).toBe('2026-12-08')
    expect(shanghai.records.map(item => item.sessionId)).toEqual(['a'])
    const utc = recordsOnLocalDay([late, earlier], at, 'UTC')
    expect(utc.date).toBe('2026-12-08')
    expect(utc.records).toEqual([])
  })

  it('sums today across sessions and converts mixed currency only with usdToCny', () => {
    const steps = [['now', est(0.05)], ['after-change', est(0.02)]] as Parameters<typeof evaluateBudget>[2]
    const today = {
      date: '2026-12-08',
      sessions: 3,
      skippedSessions: 0,
      records: [
        record(1, { sessionId: 'a', costUsd: 0.4 }),
        record(2, { sessionId: 'b', costUsd: null, costCny: 3.5, billingStatus: 'priced' }),
      ],
    }
    const budget = { currency: 'USD' as const, amount: 1, timeZone: 'Asia/Shanghai' }
    const withoutRate = evaluateDailyBudget(budget, today, steps)
    expect(withoutRate).toMatchObject({ spent: 0.4, spentPartial: true, date: '2026-12-08', timeZone: 'Asia/Shanghai', sessions: 3 })
    const withRate = evaluateDailyBudget(budget, today, steps, 7)
    expect(withRate.spent).toBeCloseTo(0.4 + 3.5 / 7)
    expect(withRate.spentPartial).toBe(false)
    expect(withRate.level).toBe('near')
  })

  it('is reported by buildAdvice only when a daily budget and today\'s spend are supplied', () => {
    const records = [record(1)]
    const at = new Date('2026-12-01T05:00:00Z')
    expect(buildAdvice({ sessionId: 's', records, at }).dailyBudget).toBeUndefined()
    const advice = buildAdvice({
      sessionId: 's',
      records,
      at,
      dailyBudget: { currency: 'USD', amount: 0.5, timeZone: 'Asia/Shanghai' },
      dailySpend: { records: [record(1), record(2, { sessionId: 'other' })], date: '2026-12-01', sessions: 2, skippedSessions: 1 },
    })
    expect(advice.dailyBudget).toMatchObject({ limit: 0.5, spent: 0.2, sessions: 2, skippedSessions: 1, date: '2026-12-01' })
    expect(advice.budget).toBeUndefined()
  })
})
