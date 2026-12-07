import { describe, expect, it } from 'vitest'
import type { AdviceSuccess } from '../src/advice.ts'
import {
  ADVISE_TOOL_DESCRIPTION,
  ADVISE_TOOL_NAME,
  createAdviseTool,
  currentModelFromAgent,
  presentAdviseCall,
  presentAdviseResult,
  renderAdviseToolText,
  sessionIdFromExec,
  toAdviseToolPayload,
} from '../src/advise-tool.ts'

function advice(overrides: Partial<AdviceSuccess> = {}): AdviceSuccess {
  return {
    ok: true,
    estimateOnly: true,
    sessionId: 'live-session',
    fetchedAt: '2026-12-07T02:00:00.000Z',
    currentPeriod: 'off-peak',
    nextChangeAt: '2026-12-07T08:30:00.000Z',
    sampleSize: 1,
    sampleLimit: 8,
    tokenShape: { inputTokens: 1000, outputTokens: 200, cacheReadTokens: 800, cacheWriteTokens: 0 },
    current: { provider: 'deepseek', model: 'deepseek-flash' },
    cheapest: 'now',
    now: {
      kind: 'now', provider: 'deepseek', model: 'deepseek-flash', at: '2026-12-07T02:00:00.000Z',
      period: 'off-peak', pricingVersion: 'deepseek-flash-2026-09-10', costUsd: 0.1, combinedCny: null,
    },
    afterChange: {
      kind: 'after-change', provider: 'deepseek', model: 'deepseek-flash', at: '2026-12-07T08:30:00.000Z',
      period: 'peak', pricingVersion: 'deepseek-flash-2026-09-10', costUsd: 0.2, combinedCny: null,
    },
    fresh: {
      kind: 'fresh', provider: 'deepseek', model: 'deepseek-flash', at: '2026-12-07T02:00:00.000Z',
      period: 'off-peak', pricingVersion: 'deepseek-flash-2026-09-10', costUsd: 0.3, combinedCny: null,
    },
    compact: {
      kind: 'compact', provider: 'deepseek', model: 'deepseek-flash', at: '2026-12-07T02:00:00.000Z',
      period: 'off-peak', pricingVersion: 'deepseek-flash-2026-09-10', costUsd: 0.15, combinedCny: null,
    },
    alternatives: [{
      kind: 'alternative', provider: 'deepseek', model: 'deepseek-v4-pro', at: '2026-12-07T02:00:00.000Z',
      period: 'off-peak', pricingVersion: 'pro', costUsd: 0.5, combinedCny: null,
    }],
    cacheBreaks: [],
    compactions: [],
    budget: {
      currency: 'USD', limit: 1, spent: 0.2, remaining: 0.8, usedShare: 0.2, level: 'ok', spentPartial: false, stepsWithinBudget: ['now', 'compact', 'fresh'],
    },
    coverage: { requests: 1, pricedRequests: 1, freeRequests: 0, unpricedRequests: 0, status: 'priced', catalog: [{ provider: 'deepseek', pricingVersion: 'deepseek-flash-2026-09-10' }] },
    caveats: ['estimate-not-a-bill', 'shape-may-differ'],
    ...overrides,
  }
}

describe('advise tool helpers', () => {
  it('builds a compact payload without prompt text, alternatives, or session events', () => {
    const payload = toAdviseToolPayload(advice())
    const body = JSON.stringify(payload)
    expect(payload).toMatchObject({
      ok: true,
      estimateOnly: true,
      sessionId: 'live-session',
      cheapest: 'now',
      now: { costUsd: 0.1 },
      afterChange: { costUsd: 0.2 },
      fresh: { costUsd: 0.3 },
      compact: { costUsd: 0.15 },
      budget: { currency: 'USD', limit: 1, spent: 0.2, level: 'ok' },
      coverage: { status: 'priced', pricedRequests: 1, requests: 1 },
    })
    expect(payload).not.toHaveProperty('alternatives')
    expect(payload).not.toHaveProperty('cacheBreaks')
    expect(payload).not.toHaveProperty('compactions')
    expect(payload).not.toHaveProperty('requests')
    expect(payload).not.toHaveProperty('events')
    expect(body).not.toMatch(/prompt/i)
    expect(body).not.toContain('SECRET')
  })

  it('renders the cheapest step, four estimates, coverage, budget, and caveats', () => {
    const text = renderAdviseToolText(toAdviseToolPayload(advice()))
    expect(text).toContain('Cheapest step: now')
    expect(text).toContain('Continue now (cheapest)')
    expect(text).toContain('Wait for off-peak / next change')
    expect(text).toContain('Fresh session')
    expect(text).toContain('/compact now')
    expect(text).toContain('USD 0.1')
    expect(text).toContain('USD 0.2')
    expect(text).toContain('Coverage: priced (1 priced / 1 requests)')
    expect(text).toContain('Budget USD 0.2 / 1 (ok)')
    expect(text).toContain('estimate-not-a-bill')
    expect(text).toContain('does not compact or switch models')
    expect(text).not.toContain('SECRET')
    expect(text).not.toMatch(/please compact|you should switch/i)
  })

  it('does not invent a price when an estimate is missing or unpriced', () => {
    const base = advice({
      now: {
        kind: 'now', provider: 'deepseek', model: 'deepseek-flash', at: '2026-12-07T02:00:00.000Z',
        period: 'off-peak', pricingVersion: 'x', costUsd: null, combinedCny: null,
      },
    })
    const rest: AdviceSuccess = { ...base }
    delete rest.afterChange
    const payload = toAdviseToolPayload(rest)
    const text = renderAdviseToolText(payload)
    expect(text).toContain('Continue now (cheapest): deepseek/deepseek-flash · off-peak · unpriced')
    expect(text).toContain('Wait for off-peak / next change: n/a')
    expect(text).not.toContain('$0')
  })

  it('presents a short readable call and result card instead of a raw JSON dump', () => {
    const call = presentAdviseCall()
    expect(call).toMatchObject({ card: 'generic', kind: 'read', title: 'Next-turn cost estimate' })
    expect(call.content?.[0]?.text).toContain('Read-only')
    expect(JSON.stringify(call)).not.toContain('costUsd')

    const text = renderAdviseToolText(toAdviseToolPayload(advice()))
    const result = presentAdviseResult({}, { content: [{ type: 'text', text }], isError: false })
    expect(result.title).toBe('Next-turn cost estimate')
    expect(result.content?.[0]?.text).toBe(text)
    expect(presentAdviseResult({}, { content: [{ type: 'text', text: 'no agent' }], isError: true }).title).toBe('Next-turn estimate failed')
  })

  it('reads the session id and current model only from the agent, not from arguments', () => {
    expect(() => sessionIdFromExec({ signal: new AbortController().signal })).toThrow(/session agent turn/)
    expect(sessionIdFromExec({
      signal: new AbortController().signal,
      agent: { session: { id: 'live-session' } },
    })).toBe('live-session')
    expect(currentModelFromAgent({ session: { id: 's' } })).toBeUndefined()
    expect(currentModelFromAgent({
      session: { id: 's' },
      model: { current: () => ({ provider: 'deepseek', model: 'deepseek-flash' }) },
    })).toEqual({ provider: 'deepseek', model: 'deepseek-flash' })
  })

  it('describes a read-only current-session tool and marks it concurrency-safe', () => {
    const tool = createAdviseTool({
      usageReader: {} as never,
      listSnapshots: async () => [],
      listConfiguredProviders: async () => [],
      pricingOverrides: [],
    })
    expect(tool.name).toBe(ADVISE_TOOL_NAME)
    expect(tool.description).toContain(ADVISE_TOOL_DESCRIPTION.slice(0, 40))
    expect(tool.description).toMatch(/read-only/i)
    expect(tool.description).toMatch(/current session/i)
    expect(tool.description).toMatch(/never changes models/i)
    expect(tool.isConcurrencySafe({})).toBe(true)
    expect(tool.parameters).toMatchObject({ type: 'object', additionalProperties: true })
    expect(Object.keys(tool.parameters.properties)).toHaveLength(0)
  })
})
