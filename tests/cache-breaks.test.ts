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
    expect(found).toMatchObject({ seq: 2, cause: 'prefix-change', avoidable: true, previousHitRatio: 0.95, hitRatio: 0, model: 'deepseek-v4-flash' })
    expect(found?.extraCostUsd).toBeGreaterThan(0)
    expect(found?.extraCostCny).toBeUndefined()
  })

  it('calls a model switch and a much shorter context by cause', () => {
    const switched = detectCacheBreaks([record(1, 500, 9500), record(2, 10_000, 0, { model: 'deepseek-v4-pro' })])
    expect(switched[0]?.cause).toBe('model-switch')
    expect(switched[0]).toMatchObject({ avoidable: false })
    expect(switched[0]?.extraCostUsd).toBeUndefined()
    const shrunk = detectCacheBreaks([record(1, 500, 19_500), record(2, 5000, 0)])
    expect(shrunk[0]?.cause).toBe('context-shrink')
    expect(shrunk[0]).toMatchObject({ avoidable: false })
    expect(shrunk[0]?.extraCostUsd).toBeUndefined()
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

  it('orders by instant, not by ISO text, when records carry different UTC offsets', () => {
    // 10:00+08:00 (02:00Z) comes before 03:00Z even though "10:00..." sorts after "03:00...".
    const first = record(1, 500, 9500, { time: '2026-12-03T10:00:00+08:00' })
    const second = record(2, 10_000, 0, { time: '2026-12-03T03:00:00Z' })
    const [found] = detectCacheBreaks([second, first])
    expect(found).toMatchObject({ seq: 2, latest: true })
  })

  it('marks only a break on the most recent priced request as latest', () => {
    const broke = [record(1, 500, 9500), record(2, 10_000, 0)]
    expect(detectCacheBreaks(broke)[0]?.latest).toBe(true)
    const recovered = detectCacheBreaks([...broke, record(3, 500, 10_000)])
    expect(recovered[0]).toMatchObject({ seq: 2, latest: false })
  })

  it('is included in the advice response', () => {
    const advice = buildAdvice({ sessionId: 's', records: [record(1, 500, 9500), record(2, 10_000, 0)], at: new Date('2026-12-03T05:00:00Z') })
    expect(advice.cacheBreaks).toHaveLength(1)
    expect(buildAdvice({ sessionId: 's', records: [], at: new Date('2026-12-03T05:00:00Z') }).cacheBreaks).toEqual([])
  })
})
