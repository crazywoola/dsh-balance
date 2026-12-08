import { createElement } from 'react'
import { act, create } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AdviceCard, adviceMissingHintKey, budgetAlertOf, formatCostParts, SearchFeesNote } from '../src/client/AdviceCard.tsx'
import { overrideTemplate, PricingCoverage, PricingGaps } from '../src/client/BillingTab.tsx'
import { UsagePage } from '../src/client/UsagePage.tsx'
import type { UsagePageProps } from '../src/client/UsagePage.tsx'
import type { AdviceApiResponse, AdviceSuccess } from '../src/advice.ts'
import { readFileSync } from 'node:fs'
import { en, zh } from '../src/client/locales.ts'
import { zhTW } from '../src/client/locales-zh-tw.ts'

const t: UsagePageProps['t'] = (key, values) => Object.entries(values ?? {}).reduce(
  (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), (en as Record<string, string>)[key] ?? key,
)

describe('advice card layout', () => {
  beforeEach(() => { vi.stubGlobal('window', globalThis) })
  afterEach(() => { vi.unstubAllGlobals() })

  it('splits a cost into separately wrapping amounts', () => {
    const parts = formatCostParts({ costUsd: 0.5, combinedCny: 3.6 }, 'en', 7.2, t)
    expect(parts).toHaveLength(2)
    expect(parts[1]).toContain(t('billing.fixedRate'))
    expect(formatCostParts({ costUsd: null, combinedCny: null }, 'en', null, t)).toEqual([t('advice.noEstimate')])
  })

  it('UsagePage forwards the injected advice loader to the usage overview', () => {
    const loadUsage = vi.fn(() => new Promise<never>(() => {}))
    const loadAdvice = vi.fn(() => new Promise<never>(() => {}))
    let root!: ReturnType<typeof create>
    act(() => { root = create(createElement(UsagePage as never, { t, loadUsage, loadAdvice })) })
    const overview = root.root.findAll(node => typeof node.type === 'function' && node.type.name === 'BillingOverview')[0]
    expect(overview?.props.loadAdvice).toBe(loadAdvice)
    act(() => { root.unmount() })
  })
})

function emptyAdvice(overrides: Partial<AdviceSuccess> = {}): AdviceSuccess {
  return {
    ok: true,
    estimateOnly: true,
    sessionId: 'session-a',
    fetchedAt: '2026-11-30T10:00:00.000Z',
    currentPeriod: 'off-peak',
    nextChangeAt: null,
    sampleSize: 0,
    sampleLimit: 8,
    tokenShape: null,
    alternatives: [],
    cacheBreaks: [], compactions: [],
    coverage: { requests: 0, pricedRequests: 0, freeRequests: 0, unpricedRequests: 0, status: 'empty', catalog: [] },
    caveats: ['estimate-not-a-bill', 'no-priced-sample'],
    ...overrides,
  }
}

describe('advice empty and unavailable guidance', () => {
  beforeEach(() => { vi.stubGlobal('window', globalThis) })
  afterEach(() => { vi.unstubAllGlobals() })

  it('maps missing-estimate coverage to the matching hint key', () => {
    expect(adviceMissingHintKey(emptyAdvice())).toBe('advice.emptyHint')
    expect(adviceMissingHintKey(emptyAdvice({
      coverage: { requests: 3, pricedRequests: 0, freeRequests: 0, unpricedRequests: 3, status: 'unpriced', catalog: [] },
    }))).toBe('advice.unpricedHint')
    expect(adviceMissingHintKey(emptyAdvice({
      sampleSize: 2,
      coverage: { requests: 2, pricedRequests: 2, freeRequests: 0, unpricedRequests: 0, status: 'priced', catalog: [] },
    }))).toBe('advice.unpricedHint')
    expect(adviceMissingHintKey(emptyAdvice({
      coverage: { requests: 2, pricedRequests: 0, freeRequests: 2, unpricedRequests: 0, status: 'free', catalog: [] },
    }))).toBe('advice.freeHint')
  })

  it('explains a failed load and retries with forceRefresh', async () => {
    const loadAdvice = vi.fn()
      .mockResolvedValueOnce({ ok: false, code: 'UPSTREAM_UNAVAILABLE', message: '' })
      .mockResolvedValueOnce(emptyAdvice())
    let root!: ReturnType<typeof create>
    await act(async () => {
      root = create(createElement(AdviceCard, { sessionId: 'session-a', loadAdvice, t }))
    })
    const first = JSON.stringify(root.toJSON())
    expect(first).toContain(t('advice.unavailable'))
    expect(first).toContain(t('advice.unavailableHint'))
    expect(first).toContain(t('advice.refresh'))
    const button = root.root.findByType('button')
    await act(async () => { button.props.onClick() })
    expect(loadAdvice).toHaveBeenCalledTimes(2)
    expect(loadAdvice.mock.calls[0]?.[0]).toMatchObject({ sessionId: 'session-a' })
    expect(loadAdvice.mock.calls[0]?.[0]).not.toHaveProperty('forceRefresh')
    expect(loadAdvice.mock.calls[1]?.[0]).toMatchObject({ sessionId: 'session-a', forceRefresh: true })
    const retried = JSON.stringify(root.toJSON())
    expect(retried).toContain(t('advice.emptyHint'))
    expect(retried).not.toContain(t('advice.unavailable'))
    act(() => { root.unmount() })
  })

  it('explains a missing priced sample and offers refresh on the card and dock', async () => {
    const loadAdvice = vi.fn().mockResolvedValue(emptyAdvice())
    let card!: ReturnType<typeof create>
    let dock!: ReturnType<typeof create>
    await act(async () => {
      card = create(createElement(AdviceCard, { sessionId: 'session-a', loadAdvice, t }))
      dock = create(createElement(AdviceCard, { sessionId: 'session-a', loadAdvice, t, compact: true }))
    })
    for (const root of [card, dock]) {
      const body = JSON.stringify(root.toJSON())
      expect(body).toContain(t('advice.noEstimate'))
      expect(body).toContain(t('advice.emptyHint'))
      expect(body).toContain(t('advice.refresh'))
    }
    const unpriced = emptyAdvice({
      coverage: { requests: 3, pricedRequests: 0, freeRequests: 0, unpricedRequests: 3, status: 'unpriced', catalog: [] },
      caveats: ['estimate-not-a-bill', 'no-priced-sample', 'unpriced-omitted'],
    })
    loadAdvice.mockResolvedValue(unpriced)
    const button = card.root.findByType('button')
    await act(async () => { button.props.onClick() })
    expect(JSON.stringify(card.toJSON())).toContain(t('advice.unpricedHint'))
    act(() => { card.unmount(); dock.unmount() })
  })

  it('explains a free-only session with a dedicated hint on the card and dock', async () => {
    const loadAdvice = vi.fn().mockResolvedValue(emptyAdvice({
      coverage: { requests: 2, pricedRequests: 0, freeRequests: 2, unpricedRequests: 0, status: 'free', catalog: [] },
    }))
    let card!: ReturnType<typeof create>
    let dock!: ReturnType<typeof create>
    await act(async () => {
      card = create(createElement(AdviceCard, { sessionId: 'session-a', loadAdvice, t }))
      dock = create(createElement(AdviceCard, { sessionId: 'session-a', loadAdvice, t, compact: true }))
    })
    for (const root of [card, dock]) {
      const body = JSON.stringify(root.toJSON())
      expect(body).toContain(t('advice.noEstimate'))
      expect(body).toContain(t('advice.freeHint'))
      expect(body).not.toContain(t('advice.emptyHint'))
      expect(body).toContain(t('advice.refresh'))
    }
    act(() => { card.unmount(); dock.unmount() })
  })

  it('renders each dock amount as its own non-breaking span', async () => {
    const est = (usd: number) => ({ costUsd: usd, combinedCny: usd * 7.2 }) as never
    const loadAdvice = vi.fn().mockResolvedValue(emptyAdvice({
      now: est(0.5), afterChange: est(0.3), fresh: est(0.9),
      coverage: { requests: 1, pricedRequests: 1, freeRequests: 0, unpricedRequests: 0, status: 'priced', catalog: [] },
    }))
    let dock!: ReturnType<typeof create>
    await act(async () => {
      dock = create(createElement(AdviceCard, { sessionId: 'session-a', loadAdvice, t, compact: true, usdToCny: 7.2 }))
    })
    const items = dock.root.findAll(node => node.type === 'span' && node.props.className === 'dsh-advice-item')
    expect(items).toHaveLength(3)
    const amounts = dock.root.findAll(node => node.type === 'span' && node.props.className === 'dsh-advice-amount')
    expect(amounts).toHaveLength(6)
    expect(JSON.stringify(dock.toJSON())).toContain(t('billing.fixedRate'))
    act(() => { dock.unmount() })
  })
})

describe('cheapest badge', () => {
  it('marks only the cheapest step in the card', () => {
    const est = (usd: number) => ({ kind: 'now', provider: 'deepseek', model: 'm', at: '', period: 'standard', pricingVersion: 'v', costUsd: usd, combinedCny: null }) as never
    const advice = emptyAdvice({ sampleSize: 1, now: est(2), fresh: est(1), cheapest: 'fresh' })
    const load = vi.fn(() => Promise.resolve(advice))
    vi.stubGlobal('window', globalThis)
    let root!: ReturnType<typeof create>
    return act(async () => { root = create(createElement(AdviceCard as never, { t, sessionId: 's', loadAdvice: load })) }).then(() => {
      expect(JSON.stringify(root.toJSON()).split(t('advice.cheapest')).length - 1).toBe(1)
      act(() => { root.unmount() })
      vi.unstubAllGlobals()
    })
  })
})

describe('advice card cache breaks', () => {
  beforeEach(() => { vi.stubGlobal('window', globalThis) })
  afterEach(() => { vi.unstubAllGlobals() })

  it('lists compactions with payback, merges the matching context shrink, and keeps unrelated breaks', async () => {
    const shrink = { sessionId: 's', seq: 2, turn: 2, step: 0, time: '2026-12-03T02:01:00.000Z', provider: 'deepseek', model: 'deepseek-flash', cause: 'context-shrink' as const, latest: false, avoidable: false, previousHitRatio: 0.95, hitRatio: 0 }
    const other = { ...shrink, seq: 5, cause: 'prefix-change' as const, avoidable: true }
    const value = emptyAdvice({
      sampleSize: 1,
      now: { kind: 'now', provider: 'deepseek', model: 'deepseek-flash', at: '2026-12-03T04:00:00.000Z', period: 'off-peak', pricingVersion: 'v', costUsd: 0.1, combinedCny: null },
      cacheBreaks: [other, shrink],
      compactions: [{ sessionId: 's', seq: 2, turn: 2, time: shrink.time, provider: 'deepseek', model: 'deepseek-flash', promptBefore: 100000, promptAfter: 20000, status: 'recovering', turnsSince: 1, paybackTurns: 3, premiumUsd: 0.02, savingsPerTurnUsd: 0.01 }],
    })
    let root!: ReturnType<typeof create>
    await act(async () => { root = create(createElement(AdviceCard, { sessionId: 's', t, loadAdvice: () => Promise.resolve(value) })) })
    const text = JSON.stringify(root.toJSON())
    expect(text).toContain('Compaction payback')
    expect(text).toContain('"data-compaction-status":"recovering"')
    expect(text).toContain('pays back in about 3 turns (1 so far)')
    expect(text).toContain('(prefix changed)')
    expect(text).not.toContain('possibly after a compaction')
  })

  it('lists recent cache breaks with cause and extra cost, and hides the section when empty', async () => {
    const withBreak = emptyAdvice({
      sampleSize: 1,
      now: { kind: 'now', provider: 'deepseek', model: 'deepseek-flash', at: '2026-12-03T04:00:00.000Z', period: 'off-peak', pricingVersion: 'v', costUsd: 0.1, combinedCny: null },
      cacheBreaks: [{ sessionId: 's', seq: 2, turn: 2, step: 0, time: '2026-12-03T02:01:00.000Z', provider: 'deepseek', model: 'deepseek-flash', cause: 'model-switch', latest: false, avoidable: false, previousHitRatio: 0.95, hitRatio: 0, extraCostUsd: 0.0123 }],
    })
    const render = async (value: AdviceSuccess) => {
      let root!: ReturnType<typeof create>
      await act(async () => { root = create(createElement(AdviceCard, { sessionId: 's', t, loadAdvice: () => Promise.resolve(value) })) })
      const text = JSON.stringify(root.toJSON())
      act(() => { root.unmount() })
      return text
    }
    const shown = await render(withBreak)
    expect(shown).toContain('Cache breaks')
    expect(shown).toContain('95% → 0%')
    expect(shown).toContain('model switched')
    expect(shown).toContain('Extra cost about')
    expect(await render(emptyAdvice())).not.toContain('Cache breaks')
  })
})

describe('pricing gaps list', () => {
  const summary = (pricingGaps?: { provider: string; model: string; reason: 'unknown-model'; requests: number; inputTokens: number; outputTokens: number }[]) => ({ pricingGaps }) as never
  const render = (value: never) => {
    let root!: ReturnType<typeof create>
    act(() => { root = create(createElement(PricingGaps, { summary: value, t })) })
    const text = JSON.stringify(root.toJSON())
    act(() => { root.unmount() })
    return text
  }

  it('names each unpriced model, the reason and the override hint', () => {
    const text = render(summary([{ provider: 'deepseek', model: 'deepseek-x', reason: 'unknown-model', requests: 1200, inputTokens: 5, outputTokens: 6 }]))
    expect(text).toContain('Pricing gaps')
    expect(text).toContain('deepseek-x')
    expect(text).toContain('Unknown model pricing')
    expect(text).toContain('1,200 requests')
    expect(text).toContain('pricingOverrides')
  })

  it('renders nothing without gaps, including older cached summaries', () => {
    expect(render(summary([]))).toBe('null')
    expect(render(summary(undefined))).toBe('null')
  })

  it('shows the canonical provider name and the original aliased id', () => {
    const text = render({
      pricingGaps: [{ provider: 'tokener', model: 'kimi-k3', reason: 'unknown-model', requests: 66, inputTokens: 1, outputTokens: 1, sourceProviders: ['tokner'] }],
    } as never)
    expect(text).toContain('Tokener (tokner)')
    expect(text).toContain('kimi-k3')
    expect(text).toContain('recognized from tokner')
  })
})

describe('pricing gap override template', () => {
  it('builds a YAML entry per distinct model, using CNY for StepFun', () => {
    const text = overrideTemplate([
      { provider: 'deepseek', model: 'deepseek-x' },
      { provider: 'deepseek', model: 'deepseek-x' },
      { provider: 'stepfun', model: 'step-9' },
    ])
    expect(text.match(/- provider:/g)).toHaveLength(2)
    expect(text).toContain('pricingOverrides:')
    expect(text).toContain('cacheMissUsdPerMillion: 0 # fill in')
    expect(text).toContain('outputCnyPerMillion: 0 # fill in')
    expect(text).toContain('model: "deepseek-x"')
  })

  it('offers the template inside the gaps list', () => {
    let root!: ReturnType<typeof create>
    act(() => { root = create(createElement(PricingGaps, { summary: { pricingGaps: [{ provider: 'deepseek', model: 'deepseek-x', reason: 'unknown-model', requests: 1, inputTokens: 1, outputTokens: 1 }] } as never, t })) })
    const text = JSON.stringify(root.toJSON())
    act(() => { root.unmount() })
    expect(text).toContain('pricingOverrides template')
    expect(text).toContain('Copy')
  })
})

describe('pricing coverage panel', () => {
  const render = (pricingCoverage: unknown) => {
    let root!: ReturnType<typeof create>
    act(() => { root = create(createElement(PricingCoverage, { summary: { pricingCoverage } as never, t })) })
    const text = JSON.stringify(root.toJSON())
    act(() => { root.unmount() })
    return text
  }

  it('shows verification date, counts, overrides (flagging unused ones) and the StepFun note', () => {
    const text = render([
      { provider: 'stepfun', catalogVerified: '2026-12-02', pricedModels: 2, unpricedModels: 1, overrides: [{ model: 'step-a', used: true }, { model: 'step-b', used: false }], grandfathering: true },
    ])
    expect(text).toContain('Pricing coverage')
    expect(text).toContain('catalog checked 2026-12-02')
    expect(text).toContain('2 models priced, 1 unpriced')
    expect(text).toContain('step-a, step-b (unused in this range)')
    expect(text).toContain('grandfathering')
  })

  it('renders nothing for empty or absent coverage', () => {
    expect(render([])).toBe('null')
    expect(render(undefined)).toBe('null')
  })
})

describe('session views render each panel once', () => {
  it('does not render PricingGaps twice in a row (drill-down regression)', () => {
    const lines = readFileSync(new URL('../src/client/BillingTab.tsx', import.meta.url), 'utf8').split('\n').map(line => line.trim())
    lines.forEach((line, index) => {
      if (line.startsWith('<PricingGaps')) expect(lines[index + 1]).not.toBe(line)
    })
    expect(lines.filter(line => line.startsWith('<PricingGaps'))).toHaveLength(3)
  })
})

describe('session budget hint', () => {
  beforeEach(() => { vi.stubGlobal('window', globalThis) })
  afterEach(() => { vi.unstubAllGlobals() })

  const budget = { currency: 'USD' as const, limit: 1, spent: 0.86, remaining: 0.14, usedShare: 0.86, level: 'near' as const, spentPartial: false, stepsWithinBudget: ['after-change' as const], suggested: 'after-change' as const, suggestedCost: 0.006 }

  it('shows the budget line on the card and the dock, and exposes the dock alert', async () => {
    const advice = emptyAdvice({ budget })
    const loadAdvice = vi.fn().mockResolvedValue(advice)
    let card!: ReturnType<typeof create>
    await act(async () => { card = create(createElement(AdviceCard, { sessionId: 'session-a', loadAdvice, t })) })
    const body = JSON.stringify(card.toJSON())
    expect(body).toContain('$0.86')
    expect(body).toContain('86%')
    expect(body).toContain(t('advice.budget.level.near'))
    expect(body).toContain('Cheapest next step')
    act(() => { card.unmount() })
    expect(budgetAlertOf(advice)).toEqual({ level: 'near', scope: 'session' })
    expect(budgetAlertOf(emptyAdvice({ budget: { ...budget, level: 'ok' } }))).toBeUndefined()
    expect(budgetAlertOf(emptyAdvice())).toBeUndefined()
    expect(budgetAlertOf({ ok: false, code: 'UPSTREAM_UNAVAILABLE', message: '' })).toBeUndefined()
  })
})


describe('daily budget hint and over-budget copy', () => {
  beforeEach(() => { vi.stubGlobal('window', globalThis) })
  afterEach(() => { vi.unstubAllGlobals() })

  const sessionOver = { currency: 'USD' as const, limit: 1, spent: 1.12, remaining: -0.12, usedShare: 1.12, level: 'over' as const, spentPartial: false, stepsWithinBudget: [] }
  const daily = { currency: 'USD' as const, limit: 5, spent: 4.2, remaining: 0.8, usedShare: 0.84, level: 'near' as const, spentPartial: false, stepsWithinBudget: ['now' as const], timeZone: 'Asia/Shanghai', date: '2026-12-08', sessions: 3, skippedSessions: 0 }

  async function render(advice: AdviceApiResponse): Promise<string> {
    const loadAdvice = vi.fn().mockResolvedValue(advice)
    let card!: ReturnType<typeof create>
    await act(async () => { card = create(createElement(AdviceCard, { sessionId: 'session-a', loadAdvice, t })) })
    const body = JSON.stringify(card.toJSON())
    act(() => { card.unmount() })
    return body
  }

  it('says how far over the limit a budget is instead of "$0.00 left"', async () => {
    const body = await render(emptyAdvice({ budget: sessionOver }))
    expect(body).toContain('over by $0.12')
    expect(body).not.toContain('$0.00 left')
  })

  it('shows the daily budget across sessions with its date and timezone', async () => {
    const body = await render(emptyAdvice({ dailyBudget: daily }))
    expect(body).toContain('Daily budget (all sessions, 2026-12-08 Asia/Shanghai)')
    expect(body).toContain('$4.20')
    expect(body).toContain('$0.80 left')
    expect(body).not.toContain('could not be read')
    const skipped = await render(emptyAdvice({ dailyBudget: { ...daily, skippedSessions: 2 } }))
    expect(skipped).toContain('2 session(s) could not be read')
  })

  it('flags the more severe of the session and daily budgets on the dock', () => {
    expect(budgetAlertOf(emptyAdvice({ dailyBudget: daily }))).toEqual({ level: 'near', scope: 'daily' })
    expect(budgetAlertOf(emptyAdvice({ budget: sessionOver, dailyBudget: daily }))).toEqual({ level: 'over', scope: 'session' })
    expect(budgetAlertOf(emptyAdvice({ budget: { ...sessionOver, level: 'near', remaining: 0.1 }, dailyBudget: { ...daily, level: 'near' } }))).toEqual({ level: 'near', scope: 'daily' })
    expect(budgetAlertOf(emptyAdvice({ dailyBudget: { ...daily, level: 'ok' } }))).toBeUndefined()
  })
})

function bind(dict: Record<string, string>) {
  return (key: string, values?: Record<string, string | number>) => Object.entries(values ?? {}).reduce(
    (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), dict[key] ?? key,
  )
}

function pricedAdvice(overrides: Partial<AdviceSuccess> = {}): AdviceSuccess {
  const estimate = {
    kind: 'now' as const, provider: 'deepseek', model: 'deepseek-flash', at: '2026-12-07T02:00:00.000Z',
    period: 'off-peak' as const, pricingVersion: 'v', costUsd: 0.1, combinedCny: null,
  }
  return emptyAdvice({
    sampleSize: 1,
    tokenShape: { inputTokens: 10, outputTokens: 20, cacheReadTokens: 0, cacheWriteTokens: 0 },
    cheapest: 'now',
    now: estimate,
    afterChange: { ...estimate, kind: 'after-change', period: 'peak', costUsd: 0.2 },
    fresh: { ...estimate, kind: 'fresh', costUsd: 0.3 },
    compact: { ...estimate, kind: 'compact', costUsd: 0.15 },
    coverage: { requests: 1, pricedRequests: 1, freeRequests: 0, unpricedRequests: 0, status: 'priced', catalog: [] },
    caveats: ['estimate-not-a-bill'],
    ...overrides,
  })
}

describe('advisor tool hint', () => {
  beforeEach(() => { vi.stubGlobal('window', globalThis) })
  afterEach(() => { vi.unstubAllGlobals() })

  it.each([
    ['en', en],
    ['zh', zh],
    ['zh-TW', zhTW],
  ] as const)('renders the dsh_balance_advise hint in %s on the card and compact dock', async (_locale, dict) => {
    const translate = bind(dict as Record<string, string>)
    const loadAdvice = vi.fn().mockResolvedValue(pricedAdvice())
    let card!: ReturnType<typeof create>
    let dock!: ReturnType<typeof create>
    await act(async () => {
      card = create(createElement(AdviceCard, { sessionId: 'session-a', loadAdvice, t: translate as never }))
      dock = create(createElement(AdviceCard, { sessionId: 'session-a', loadAdvice, t: translate as never, compact: true }))
    })
    expect(JSON.stringify(card.toJSON())).toContain(dict['advice.toolHint'])
    expect(JSON.stringify(dock.toJSON())).toContain(dict['advice.toolHint'])
    expect(JSON.stringify(card.toJSON())).toContain('dsh_balance_advise')
    card.unmount()
    dock.unmount()
  })
})

describe('Search and Fetch advisor line', () => {
  it.each([
    ['en', en],
    ['zh', zh],
    ['zh-TW', zhTW],
  ] as const)('renders the cost line and the free-as-tokens note in %s', (_locale, dict) => {
    const translate = (key: string, values?: Record<string, string | number>) => Object.entries(values ?? {}).reduce(
      (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), (dict as Record<string, string>)[key] ?? key,
    )
    const billed = create(createElement(SearchFeesNote, {
      fees: { billedCalls: 1, freeCalls: 2, unknownCalls: 0, totalCalls: 3, costUsd: 0.00075 },
      t: translate as never,
      locale: dict['locale.tag'],
    }))
    const billedPrefix = (dict['advice.searchFetch'] ?? 'Search').split('{')[0]?.trim() || 'Search'
    expect(JSON.stringify(billed.toJSON())).toContain(billedPrefix)
    expect(JSON.stringify(billed.toJSON())).not.toContain(dict['advice.searchFetchFreeNote'])
    billed.unmount()
    const free = create(createElement(SearchFeesNote, {
      fees: { billedCalls: 0, freeCalls: 2, unknownCalls: 0, totalCalls: 2, costUsd: 0 },
      t: translate as never,
      locale: dict['locale.tag'],
    }))
    expect(JSON.stringify(free.toJSON())).toContain(dict['advice.searchFetchFreeNote'])
    free.unmount()
    const hidden = create(createElement(SearchFeesNote, {
      t: translate as never,
      locale: dict['locale.tag'],
    }))
    expect(hidden.toJSON()).toBeNull()
    hidden.unmount()
  })
})

describe('budget steps that cannot be judged in the budget currency', () => {
  beforeEach(() => { vi.stubGlobal('window', globalThis) })
  afterEach(() => { vi.unstubAllGlobals() })

  async function render(advice: AdviceApiResponse, compact = false, translate = t): Promise<string> {
    const loadAdvice = vi.fn().mockResolvedValue(advice)
    let card!: ReturnType<typeof create>
    await act(async () => { card = create(createElement(AdviceCard, { sessionId: 'session-a', loadAdvice, t: translate, compact })) })
    const body = JSON.stringify(card.toJSON())
    act(() => { card.unmount() })
    return body
  }

  const unknownDaily = { currency: 'USD' as const, limit: 0.01, spent: 0.002, remaining: 0.008, usedShare: 0.2, level: 'ok' as const, spentPartial: true, stepsWithinBudget: [], stepsUnknown: ['now' as const, 'compact' as const], timeZone: 'Asia/Shanghai', date: '2026-12-08', sessions: 1, skippedSessions: 0 }

  it.each([
    ['en', en],
    ['zh', zh],
    ['zh-TW', zhTW],
  ] as const)('names the steps that could not be judged on the card and dock in %s', async (_locale, dict) => {
    const translate = bind(dict as Record<string, string>)
    const expected = translate('advice.budget.unknownSteps', { steps: `${translate('advice.step.now')} · ${translate('advice.step.compact')}` })
    expect(expected).not.toContain('{steps}')
    expect(await render(pricedAdvice({ dailyBudget: unknownDaily }), false, translate as never)).toContain(expected)
    expect(await render(pricedAdvice({ dailyBudget: unknownDaily }), true, translate as never)).toContain(expected)
  })

  it('does not claim that no step fits when some steps could not be judged', async () => {
    const body = await render(pricedAdvice({ budget: { currency: 'CNY', limit: 1, spent: 1.2, remaining: -0.2, usedShare: 1.2, level: 'over', spentPartial: false, stepsWithinBudget: [], stepsUnknown: ['now'] } }))
    expect(body).toContain(t('advice.budget.noneJudged'))
    expect(body).not.toContain(t('advice.budget.none'))
    const none = await render(pricedAdvice({ budget: { currency: 'CNY', limit: 1, spent: 1.2, remaining: -0.2, usedShare: 1.2, level: 'over', spentPartial: false, stepsWithinBudget: [] } }))
    expect(none).toContain(t('advice.budget.none'))
  })

  it('notes when a CNY comparison leaves out an unconverted USD Search/Fetch fee', async () => {
    const budget = { currency: 'CNY' as const, limit: 0.5, spent: 0.75, remaining: -0.25, usedShare: 1.5, level: 'over' as const, spentPartial: true, stepsWithinBudget: [], suggested: 'now' as const, suggestedCost: 0.53, toolFeeExcluded: true }
    expect(await render(pricedAdvice({ budget }))).toContain(t('advice.budget.toolFeeExcluded'))
    expect(await render(pricedAdvice({ budget }), true)).toContain(t('advice.budget.toolFeeExcluded'))
    const cheapest = pricedAdvice()
    expect(await render({ ...cheapest, cheapestExcludesToolFee: true })).toContain(t('advice.cheapestExcludesToolFee'))
    expect(await render({ ...cheapest, cheapestExcludesToolFee: true }, true)).toContain(t('advice.cheapestExcludesToolFee'))
    expect(await render(cheapest)).not.toContain(t('advice.cheapestExcludesToolFee'))
  })
})

describe('setting usdToCny from the budget note', () => {
  beforeEach(() => { vi.stubGlobal('window', globalThis) })
  afterEach(() => { vi.unstubAllGlobals() })

  const unknownBudget = { currency: 'CNY' as const, limit: 1, spent: 0.2, remaining: 0.8, usedShare: 0.2, level: 'ok' as const, spentPartial: true, stepsWithinBudget: [], stepsUnknown: ['now' as const] }

  async function mount(loadAdvice: ReturnType<typeof vi.fn>, compact = false) {
    let card!: ReturnType<typeof create>
    await act(async () => { card = create(createElement(AdviceCard, { sessionId: 'session-a', loadAdvice: loadAdvice as never, t, compact })) })
    return card
  }

  it('offers an inline rate input on the card and dock when a budget could not judge a step', async () => {
    for (const compact of [false, true]) {
      const card = await mount(vi.fn().mockResolvedValue(pricedAdvice({ budget: unknownBudget })), compact)
      const inputs = card.root.findAllByProps({ className: 'dsh-advice-budget-rate' })
      expect(inputs).toHaveLength(1)
      expect(JSON.stringify(card.toJSON())).toContain(t('advice.budget.rateLabel'))
      act(() => { card.unmount() })
    }
  })

  it('sends the browser display rate with the advice request and reloads when it changes', async () => {
    const loadAdvice = vi.fn().mockResolvedValue(pricedAdvice({ budget: unknownBudget, usdToCny: 7.2, usdToCnySource: 'request' }))
    const card = await mount(loadAdvice)
    expect(loadAdvice.mock.calls[0]![0]).not.toHaveProperty('usdToCny')
    const input = card.root.findByProps({ className: 'dsh-advice-budget-rate' }).findByType('input')
    await act(async () => { input.props.onChange({ target: { value: '7.2' } }) })
    expect(loadAdvice.mock.calls.at(-1)![0]).toMatchObject({ usdToCny: 7.2 })
    expect(JSON.stringify(card.toJSON())).toContain(t('advice.budget.rateApplied', { rate: '7.2' }))
    act(() => { card.unmount() })
  })

  it('hides the inline rate input when the plugin config fixes usdToCny', async () => {
    const card = await mount(vi.fn().mockResolvedValue(pricedAdvice({ budget: unknownBudget, usdToCny: 7, usdToCnySource: 'config' })))
    expect(card.root.findAllByProps({ className: 'dsh-advice-budget-rate' })).toHaveLength(0)
    act(() => { card.unmount() })
  })

  it('does not offer the input when every budget could be judged and no browser rate is set', async () => {
    const card = await mount(vi.fn().mockResolvedValue(pricedAdvice({ budget: { currency: 'USD', limit: 1, spent: 0.1, remaining: 0.9, usedShare: 0.1, level: 'ok', spentPartial: false, stepsWithinBudget: [] } })))
    expect(card.root.findAllByProps({ className: 'dsh-advice-budget-rate' })).toHaveLength(0)
    act(() => { card.unmount() })
  })
})
