import { describe, expect, it } from 'vitest'
import type { UsageRequestRecord } from '../src/billing.ts'
import { detectCacheBreaks } from '../src/cache-breaks.ts'
import { buildAdvice } from '../src/advice.ts'

function record(seq: number, input: number, cacheRead: number, extra: Partial<UsageRequestRecord> = {}): UsageRequestRecord {
  return {
    sessionId: 's', seq, turn: seq, step: 0,
    time: new Date(Date.parse('2026-12-03T02:00:00Z') + seq * 60_000).toISOString(),
    provider: 'deepseek', model: 'deepseek-v4-flash',
    inputTokens: input, outputTokens: 100, cacheReadTokens: cacheRead, cacheWriteTokens: 0,
    costUsd: 0.001, billingStatus: 'priced',
    ...extra,
  }
}

describe('cache-break detector', () => {
  it('ignores steady cache hits and growing contexts', () => {
    expect(detectCacheBreaks([record(1, 500, 9000), record(2, 700, 9500), record(3, 400, 10_200)])).toEqual([])
  })

  it('flags a collapsed hit ratio as a prefix change with an extra-cost estimate', () => {
    const [found] = detectCacheBreaks([record(1, 500, 9500), record(2, 10_000, 0)])
    expect(found).toMatchObject({ seq: 2, cause: 'prefix-change', previousHitRatio: 0.95, hitRatio: 0, model: 'deepseek-v4-flash' })
    expect(found?.extraCostUsd).toBeGreaterThan(0)
    expect(found?.extraCostCny).toBeUndefined()
  })

  it('calls a model switch and a much shorter context by cause', () => {
    const switched = detectCacheBreaks([record(1, 500, 9500), record(2, 10_000, 0, { model: 'deepseek-v4-pro' })])
    expect(switched[0]?.cause).toBe('model-switch')
    const shrunk = detectCacheBreaks([record(1, 500, 19_500), record(2, 5000, 0)])
    expect(shrunk[0]?.cause).toBe('context-shrink')
  })

  it('reports StepFun extra cost in CNY', () => {
    const base = { provider: 'stepfun', model: 'step-5' }
    const [found] = detectCacheBreaks([record(1, 500, 9500, base), record(2, 10_000, 0, base)])
    expect(found?.extraCostCny).toBeGreaterThan(0)
    expect(found?.extraCostUsd).toBeUndefined()
  })

  it('skips small prompts, unpriced records and low previous hit ratios; newest first, capped', () => {
    expect(detectCacheBreaks([record(1, 100, 900), record(2, 1500, 0)])).toEqual([])
    expect(detectCacheBreaks([record(1, 500, 9500), record(2, 10_000, 0, { billingStatus: 'unpriced' })])).toEqual([])
    expect(detectCacheBreaks([record(1, 8000, 2000), record(2, 10_000, 0)])).toEqual([])
    const many = [1, 3, 5, 7].flatMap(seq => [record(seq, 500, 9500), record(seq + 1, 10_000, 0)])
    const found = detectCacheBreaks(many, [], 2)
    expect(found.map(item => item.seq)).toEqual([8, 6])
  })

  it('is included in the advice response', () => {
    const advice = buildAdvice({ sessionId: 's', records: [record(1, 500, 9500), record(2, 10_000, 0)], at: new Date('2026-12-03T05:00:00Z') })
    expect(advice.cacheBreaks).toHaveLength(1)
    expect(buildAdvice({ sessionId: 's', records: [], at: new Date('2026-12-03T05:00:00Z') }).cacheBreaks).toEqual([])
  })
})
