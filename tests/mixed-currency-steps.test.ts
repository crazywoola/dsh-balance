import { describe, expect, it } from 'vitest'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { extractSessionUsage } from '../src/billing.ts'
import { buildAdvice, cheapestStep } from '../src/advice.ts'
import type { AdviceEstimate } from '../src/advice.ts'
import { estimateAmountIn, evaluateBudget, evaluateDailyBudget } from '../src/budget.ts'
import { SEARCH_FETCH_USD_PER_CALL } from '../src/search-fees.ts'

const FEE = SEARCH_FETCH_USD_PER_CALL
const at = '2026-12-01T04:00:00Z'

function event(type: string, data: unknown, seq: number): SessionEvent {
  return { type, data, seq, time: Date.parse(at) } as SessionEvent
}

/** stepfun/step-5 session with one billed web_search per turn, after 2026-11-18. */
function stepfunSearchRecords() {
  const provider = 'stepfun'
  const model = 'step-5'
  const events: SessionEvent[] = [event('request/header', { header: { config: { provider, model } }, reason: 'initial' }, 0)]
  let seq = 1
  for (let turn = 1; turn <= 3; turn += 1) {
    events.push(event('step/start', { turn, step: 0 }, seq++))
    events.push(event('assistant/message', {
      turn, step: 0,
      message: { source: { provider, model } },
      usage: { inputTokens: 20_000, outputTokens: 2_000, cacheReadTokens: 100_000, cacheWriteTokens: 0 },
    }, seq++))
    events.push(event('tool/call', { turn, step: 0, callId: `c${turn}`, name: 'web_search', arguments: '{}' }, seq++))
    events.push(event('tool/result', {
      turn, step: 0,
      message: { role: 'tool', toolCallId: `c${turn}`, source: { kind: 'tool', callId: `c${turn}` }, content: [{ type: 'text', text: '' }] },
      meta: { card: 'web', kind: 'search', sources: [{ url: 'https://a' }], truncated: false },
    }, seq++))
  }
  return extractSessionUsage('s', 0, events, { timeZone: 'UTC' })
}

const estimate = (costUsd: number | null, extra: Partial<AdviceEstimate> = {}): AdviceEstimate => ({
  kind: 'now', provider: 'stepfun', model: 'step-5', at, period: 'standard', pricingVersion: 'v',
  costUsd, combinedCny: null, ...extra,
})

describe('estimateAmountIn', () => {
  const cnyWithFee = { costUsd: FEE, costCny: 0.53, combinedCny: null }
  const cnyOnly = { costUsd: null, costCny: 1.128, combinedCny: null }
  const usdOnly = { costUsd: 0.02, combinedCny: null }

  it('CNY budget uses costCny of a CNY-native step even when it carries a USD tool fee', () => {
    expect(estimateAmountIn('CNY', cnyWithFee)).toBe(0.53)
    expect(estimateAmountIn('CNY', cnyOnly)).toBe(1.128)
    expect(estimateAmountIn('CNY', { ...cnyWithFee, combinedCny: 0.53525 })).toBe(0.53525)
    expect(estimateAmountIn('CNY', usdOnly)).toBeNull()
    expect(estimateAmountIn('CNY', usdOnly, 7)).toBeCloseTo(0.14)
  })

  it('USD budget converts a CNY-native step only with usdToCny, fee included', () => {
    expect(estimateAmountIn('USD', cnyWithFee)).toBeNull()
    expect(estimateAmountIn('USD', cnyOnly)).toBeNull()
    expect(estimateAmountIn('USD', cnyWithFee, 7)).toBeCloseTo(FEE + 0.53 / 7)
    expect(estimateAmountIn('USD', cnyOnly, 7)).toBeCloseTo(1.128 / 7)
    expect(estimateAmountIn('USD', usdOnly)).toBe(0.02)
  })
})

describe('cheapest step with a USD tool fee on CNY-native estimates', () => {
  it('compares CNY token costs when every step is CNY-native', () => {
    const now = estimate(FEE, { costCny: 0.53 })
    const compact = estimate(null, { kind: 'compact', costCny: 1.128 })
    expect(cheapestStep([['now', now], ['compact', compact]])).toBe('now')
  })

  it('has no winner when steps are in different native currencies and no rate combines them', () => {
    const cny = estimate(null, { costCny: 0.5 })
    const usd = estimate(0.02)
    expect(cheapestStep([['now', cny], ['fresh', usd]])).toBeUndefined()
  })

  it('restores cheapest = now for a StepFun session with billed web_search and no usdToCny', () => {
    const records = stepfunSearchRecords()
    const advice = buildAdvice({ sessionId: 's', records, at: new Date(at) })
    expect(advice.now).toMatchObject({ costUsd: FEE, toolFeeUsd: FEE })
    expect(advice.now?.costCny).toBeGreaterThan(0)
    expect(advice.now!.costCny!).toBeLessThan(advice.compact!.costCny!)
    expect(advice.cheapest).toBe('now')
    expect(advice.cheapestExcludesToolFee).toBe(true)

    const withRate = buildAdvice({ sessionId: 's', records, at: new Date(at), usdToCny: 7 })
    expect(withRate.cheapest).toBe('now')
    expect(withRate.cheapestExcludesToolFee).toBeUndefined()
  })
})

describe('budgets with a USD tool fee on CNY-native estimates', () => {
  const records = stepfunSearchRecords()

  it('CNY session and daily budgets keep continue instead of suggesting /compact', () => {
    // Limit below spent so the level is not ok and a suggestion is reported.
    const advice = buildAdvice({
      sessionId: 's', records, at: new Date(at),
      sessionBudget: { currency: 'CNY', amount: 0.5 },
      dailyBudget: { currency: 'CNY', amount: 0.5, timeZone: 'Asia/Shanghai' },
      dailySpend: { records, date: '2026-12-01', sessions: 1, skippedSessions: 0 },
    })
    for (const budget of [advice.budget!, advice.dailyBudget!]) {
      expect(budget.level).toBe('over')
      expect(budget.suggested).toBe('now')
      expect(budget.suggestedCost).toBe(advice.now!.costCny)
      expect(budget.stepsUnknown).toBeUndefined()
      expect(budget.toolFeeExcluded).toBe(true)
    }
  })

  it('USD budget without usdToCny does not judge CNY-native steps by their USD search fee', () => {
    const advice = buildAdvice({
      sessionId: 's', records, at: new Date(at),
      dailyBudget: { currency: 'USD', amount: 0.01, timeZone: 'Asia/Shanghai' },
      dailySpend: { records, date: '2026-12-01', sessions: 1, skippedSessions: 0 },
    })
    expect(advice.dailyBudget?.stepsWithinBudget).toEqual([])
    expect(advice.dailyBudget?.stepsUnknown).toEqual(['now', 'fresh', 'compact'])
    expect(advice.dailyBudget?.suggested).toBeUndefined()
  })

  it('USD budget with usdToCny converts CNY-native steps including the USD fee', () => {
    const advice = buildAdvice({
      sessionId: 's', records, at: new Date(at), usdToCny: 7,
      sessionBudget: { currency: 'USD', amount: 0.05 },
    })
    const expected = Math.round((FEE + advice.now!.costCny! / 7) * 1_000_000_000_000) / 1_000_000_000_000
    expect(advice.budget?.suggested).toBe('now')
    expect(advice.budget?.suggestedCost).toBeCloseTo(expected, 12)
    expect(advice.budget?.suggestedCost).not.toBe(FEE)
    expect(advice.budget?.stepsUnknown).toBeUndefined()
  })

  it('lists a CNY-only estimate as unknown for a USD budget without a rate, and converts it with one', () => {
    const steps = [['now', estimate(null, { costCny: 0.5 })], ['fresh', estimate(0.02)]] as Parameters<typeof evaluateBudget>[2]
    const noRate = evaluateBudget({ currency: 'USD', amount: 1 }, [], steps)
    expect(noRate.stepsWithinBudget).toEqual(['fresh'])
    expect(noRate.stepsUnknown).toEqual(['now'])
    const withRate = evaluateBudget({ currency: 'USD', amount: 1 }, [], steps, 7)
    expect(withRate.stepsWithinBudget).toEqual(['fresh', 'now'])
    expect(withRate.stepsUnknown).toBeUndefined()
  })

  it('daily budget uses the same step conversion', () => {
    const steps = [['now', estimate(FEE, { costCny: 0.53 })], ['compact', estimate(null, { costCny: 1.128 })]] as Parameters<typeof evaluateBudget>[2]
    const today = { records: [], date: '2026-12-01', sessions: 1, skippedSessions: 0 }
    const daily = evaluateDailyBudget({ currency: 'USD', amount: 1, timeZone: 'Asia/Shanghai' }, today, steps)
    expect(daily.stepsWithinBudget).toEqual([])
    expect(daily.stepsUnknown).toEqual(['now', 'compact'])
  })
})

describe('alternative models and the typical tool fee', () => {
  it('adds the same typical per-turn Search/Fetch fee to alternatives as to continue now', () => {
    const records = stepfunSearchRecords()
    const advice = buildAdvice({ sessionId: 's', records, at: new Date(at), compare: [{ provider: 'deepseek', model: 'deepseek-v4-pro' }] })
    expect(advice.typicalToolFeeUsd).toBe(FEE)
    expect(advice.alternatives.length).toBeGreaterThan(0)
    for (const item of advice.alternatives) expect(item.toolFeeUsd).toBe(FEE)
    const pro = advice.alternatives.find(item => item.model === 'deepseek-v4-pro')!
    expect(pro.costUsd).toBeGreaterThan(FEE)
    const cnyAlt = advice.alternatives.find(item => item.costCny !== undefined)!
    expect(cnyAlt.costUsd).toBe(FEE)
  })
})
