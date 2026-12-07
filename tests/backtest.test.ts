import { createElement } from 'react'
import { act, create } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UsageRequestRecord } from '../src/billing.ts'
import { backtestAdvice, backtestBand } from '../src/backtest.ts'
import { buildAdvice, recentPricedRequests } from '../src/advice.ts'
import { turnMarkers } from '../src/turn-markers.ts'
import { AdviceCard } from '../src/client/AdviceCard.tsx'
import { RequestRows } from '../src/client/BillingTab.tsx'
import { en, zh } from '../src/client/locales.ts'
import { zhTW } from '../src/client/locales-zh-tw.ts'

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

const t = (key: string, values: Record<string, unknown> = {}) => Object.entries(values).reduce(
  (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), (en as Record<string, string>)[key] ?? key,
)

describe('advice back-test', () => {
  it('needs enough history before reporting', () => {
    expect(backtestAdvice([record(1, 500, 9000), record(2, 500, 9000), record(3, 500, 9000)])).toBeUndefined()
  })

  it('is exact on a steady session', () => {
    const records = Array.from({ length: 10 }, (_, index) => record(index + 1, 500, 9000))
    expect(backtestAdvice(records)).toMatchObject({ samples: 7, medianAbsError: 0, bias: 0, withinBand: 1, band: 'good' })
  })

  it('reports an error band and the direction of the bias', () => {
    // Output grows every turn, so the median of earlier turns runs low.
    const records = Array.from({ length: 10 }, (_, index) => record(index + 1, 500, 9000, { outputTokens: 1000 * (index + 1) }))
    const result = backtestAdvice(records)!
    expect(result.bias).toBeLessThan(0)
    expect(result.medianAbsError).toBeGreaterThan(0)
    expect(result.samples).toBe(7)
  })

  it('only predicts a turn from earlier requests of the same model', () => {
    const records = [
      ...Array.from({ length: 4 }, (_, index) => record(index + 1, 500, 9000, { model: 'deepseek-v4-pro' })),
      ...[5, 6, 7].map(seq => record(seq, 500, 9000)),
    ]
    // Only pro seq 4 has three same-model predecessors; flash 5-7 do not.
    expect(backtestAdvice(records)).toBeUndefined()
    expect(backtestAdvice([...records, record(8, 500, 9000), record(9, 500, 9000)])?.samples).toBe(3)
  })

  it('works in StepFun CNY and skips unpriced requests', () => {
    const records = [
      ...Array.from({ length: 6 }, (_, index) => record(index + 1, 800, 2000, { provider: 'stepfun', model: 'step-3.5-flash' })),
      record(7, 800, 2000, { provider: 'stepfun', model: 'step-3.5-flash', billingStatus: 'unpriced' }),
    ]
    expect(backtestAdvice(records)).toMatchObject({ samples: 3, medianAbsError: 0 })
  })

  it('classifies bands', () => {
    expect([backtestBand(0.1), backtestBand(0.3), backtestBand(0.9)]).toEqual(['good', 'fair', 'poor'])
  })

  it('is part of the advice response only when history allows', () => {
    const base = { sessionId: 's', at: new Date('2026-12-03T05:00:00Z') }
    expect(buildAdvice({ ...base, records: [record(1, 500, 9000)] }).backtest).toBeUndefined()
    const records = Array.from({ length: 8 }, (_, index) => record(index + 1, 500, 9000))
    expect(buildAdvice({ ...base, records }).backtest?.band).toBe('good')
  })
})

describe('sample ordering across UTC offsets', () => {
  it('picks the newest requests by instant, not by ISO text', () => {
    // 10:00+08:00 is 02:00Z (older) but sorts after 09:00Z as text.
    const older = record(1, 100, 0, { time: '2026-12-03T10:00:00+08:00' })
    const newer = record(2, 200, 0, { time: '2026-12-03T09:00:00Z' })
    expect(recentPricedRequests([newer, older], 1).map(item => item.seq)).toEqual([2])
    expect(recentPricedRequests([older, newer], 2).map(item => item.seq)).toEqual([1, 2])
  })
})

describe('turn markers', () => {
  it('marks prefix changes, model switches and compactions; ignores quiet turns', () => {
    const records = [
      record(1, 500, 9500), record(2, 500, 9500), record(3, 10_000, 0),
      record(4, 500, 9500), record(5, 10_000, 0, { model: 'deepseek-v4-pro' }),
      record(6, 500, 9500, { model: 'deepseek-v4-pro' }), record(7, 600, 1200, { model: 'deepseek-v4-pro' }),
    ]
    const markers = turnMarkers(records)
    expect(markers.get(3)).toBe('cache-break')
    expect(markers.get(5)).toBe('model-switch')
    expect(markers.get(7)).toBe('compaction')
    expect(markers.has(1)).toBe(false)
    expect(markers.has(2)).toBe(false)
  })

  it('is empty for a steady session', () => {
    expect(turnMarkers([record(1, 500, 9500), record(2, 500, 9800)]).size).toBe(0)
  })
})

describe('markers and back-test rendering', () => {
  beforeEach(() => { vi.stubGlobal('window', globalThis) })
  afterEach(() => { vi.unstubAllGlobals() })

  it('shows a marker badge only on marked request rows', () => {
    const records = [record(1, 500, 9500), record(2, 10_000, 0)]
    let root!: ReturnType<typeof create>
    act(() => { root = create(createElement(RequestRows, { requests: records, markers: turnMarkers(records), t: t as never })) })
    const badges = root.root.findAll(node => node.props['data-turn-marker'] !== undefined && typeof node.type === 'string')
    expect(badges).toHaveLength(1)
    expect(badges[0]!.props['data-turn-marker']).toBe('cache-break')
    expect(JSON.stringify(root.toJSON())).toContain('Cache break')
    act(() => { root.unmount() })
  })

  it('shows the back-test line on the advisor card', async () => {
    const advice = buildAdvice({ sessionId: 's', at: new Date('2026-12-03T05:00:00Z'), records: Array.from({ length: 8 }, (_, index) => record(index + 1, 500, 9000)) })
    let root!: ReturnType<typeof create>
    await act(async () => { root = create(createElement(AdviceCard, { sessionId: 's', t: t as never, loadAdvice: async () => advice })) })
    const text = JSON.stringify(root.toJSON())
    expect(text).toContain('Back-test')
    expect(text).toContain('reliable')
    expect(text).toContain('no clear over- or under-estimate')
    act(() => { root.unmount() })
  })

  it('keeps zh, zh-TW and en copy in sync for the new keys', () => {
    const keys = Object.keys(en).filter(key => key.startsWith('advice.backtest') || key.startsWith('billing.marker'))
    expect(keys.length).toBe(17)
    for (const key of keys) {
      expect(zh, key).toHaveProperty([key])
      expect(zhTW, key).toHaveProperty([key])
    }
  })
})
