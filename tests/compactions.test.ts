import { describe, expect, it } from 'vitest'
import type { UsageRequestRecord } from '../src/billing.ts'
import { detectCompactions } from '../src/compactions.ts'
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

const long = (seq: number) => record(seq, 500, 99_500)

describe('compaction payback', () => {
  it('ignores growing contexts and modest shrinks', () => {
    expect(detectCompactions([long(1), long(2), record(3, 500, 79_500)])).toEqual([])
  })

  it('reports a pending compaction when no turn follows', () => {
    const [found] = detectCompactions([long(1), record(2, 20_000, 0)])
    expect(found).toMatchObject({ seq: 2, status: 'pending', turnsSince: 0, promptBefore: 100_000, promptAfter: 20_000 })
    expect(found?.premiumUsd).toBeUndefined()
  })

  it('computes premium, savings and payback turns once a follow-up exists', () => {
    const [found] = detectCompactions([long(1), record(2, 20_000, 0), record(3, 500, 20_000)])
    expect(found?.premiumUsd).toBeGreaterThan(0)
    expect(found?.savingsPerTurnUsd).toBeGreaterThan(0)
    expect(found?.paybackTurns).toBeGreaterThanOrEqual(1)
    expect(found?.status).toBe(found!.turnsSince >= found!.paybackTurns! ? 'paid-back' : 'recovering')
    expect(found?.premiumCny).toBeUndefined()
  })

  it('marks paid-back after enough cheaper turns and recovering before', () => {
    const follow = (count: number) => Array.from({ length: count }, (_, k) => record(3 + k, 500, 20_000 + k * 500))
    const early = detectCompactions([long(1), record(2, 20_000, 0), ...follow(4)])
    expect(early[0]).toMatchObject({ status: 'recovering', turnsSince: 4, paybackTurns: 13 })
    const done = detectCompactions([long(1), record(2, 20_000, 0), ...follow(14)])
    expect(done[0]).toMatchObject({ status: 'paid-back', turnsSince: 14, paybackTurns: 13 })
    // Tiny savings: the compacted turn is barely cheaper than before.
    const slow = detectCompactions([record(1, 500, 2_500), record(2, 1_100, 0), record(3, 1_100, 0)])
    expect(slow[0]?.status).toBe('no-payback')
  })

  it('reports no payback when later turns are not cheaper', () => {
    const [found] = detectCompactions([record(1, 100, 4_900), record(2, 1_500, 0), record(3, 4_000, 0)])
    expect(found?.status).toBe('no-payback')
  })

  it('skips model switches, unpriced records and small prompts; newest first, capped', () => {
    expect(detectCompactions([long(1), record(2, 20_000, 0, { model: 'deepseek-v4-pro' })])).toEqual([])
    expect(detectCompactions([long(1), record(2, 20_000, 0, { billingStatus: 'unpriced' })])).toEqual([])
    expect(detectCompactions([record(1, 1000, 500), record(2, 300, 0)])).toEqual([])
    const many = [1, 4, 7].flatMap(seq => [long(seq), record(seq + 1, 20_000, 0), record(seq + 2, 500, 20_000)])
    expect(detectCompactions(many, [], 2).map(item => item.seq)).toEqual([8, 5])
  })

  it('reports StepFun amounts in CNY', () => {
    const base = { provider: 'stepfun', model: 'step-5' }
    const [found] = detectCompactions([record(1, 500, 99_500, base), record(2, 20_000, 0, base), record(3, 500, 20_000, base)])
    expect(found?.premiumCny).toBeGreaterThan(0)
    expect(found?.premiumUsd).toBeUndefined()
  })

  it('is part of the advice response', () => {
    const at = new Date('2026-12-03T05:00:00Z')
    expect(buildAdvice({ sessionId: 's', records: [long(1), record(2, 20_000, 0)], at }).compactions).toHaveLength(1)
    expect(buildAdvice({ sessionId: 's', records: [], at }).compactions).toEqual([])
  })
})
