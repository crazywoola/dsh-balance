import { describe, expect, it } from 'vitest'
import { buildAdvice } from '../src/advice.ts'
import { evaluateBudget, normalizeSessionBudget, sessionSpend } from '../src/budget.ts'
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
