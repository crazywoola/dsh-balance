import { describe, expect, it } from 'vitest'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import {
  aggregateBilling,
  extractSessionUsage,
} from '../src/billing.ts'
import { buildAdvice } from '../src/advice.ts'
import { sessionSpend } from '../src/budget.ts'
import {
  HARNESS_SEARCH_FREE_UNTIL,
  SEARCH_FETCH_USD_PER_CALL,
  SERVER_SIDE_SEARCH_FREE_FROM,
  classifyWebProviderId,
  extractSearchFees,
  inspectWebToolResult,
  medianSampleToolFeeUsd,
  priceWebToolCall,
  resolveWebProviderKind,
  webToolKind,
} from '../src/search-fees.ts'

const FEE = SEARCH_FETCH_USD_PER_CALL

function event(type: string, data: unknown, seq: number, at: string, extra: Record<string, unknown> = {}): SessionEvent {
  return { type, data, seq, time: Date.parse(at), ...extra } as SessionEvent
}

function header(seq: number, at: string, provider = 'deepseek', model = 'deepseek-flash', config: Record<string, unknown> = {}): SessionEvent {
  return event('request/header', { header: { config: { provider, model, ...config } }, reason: 'initial' }, seq, at)
}

function stepStart(seq: number, at: string, turn = 1, step = 0): SessionEvent {
  return event('step/start', { turn, step }, seq, at)
}

function assistant(seq: number, at: string, usage: object, turn = 1, step = 0, provider = 'deepseek', model = 'deepseek-flash'): SessionEvent {
  return event('assistant/message', {
    turn, step,
    message: { source: { provider, model } },
    usage,
  }, seq, at)
}

function toolCall(seq: number, at: string, name: string, callId: string, turn = 1, step = 0): SessionEvent {
  return event('tool/call', { turn, step, callId, name, arguments: '{}' }, seq, at)
}

function toolResult(
  seq: number,
  at: string,
  callId: string,
  options: {
    turn?: number
    step?: number
    isError?: boolean
    error?: { name: string; code: string }
    meta?: unknown
    text?: string
    surfaceOp?: unknown
    sourceEventSeqs?: number[]
  } = {},
): SessionEvent {
  const turn = options.turn ?? 1
  const step = options.step ?? 0
  const message = {
    role: 'tool',
    toolCallId: callId,
    source: { kind: 'tool', callId },
    content: [{ type: 'text', text: options.text ?? '' }],
    ...(options.isError ? { isError: true } : {}),
  }
  return event('tool/result', {
    turn, step, message,
    ...(options.error === undefined ? {} : { error: options.error }),
    ...(options.meta === undefined ? {} : { meta: options.meta }),
  }, seq, at, {
    ...(options.surfaceOp === undefined ? {} : { surfaceOp: options.surfaceOp }),
    ...(options.sourceEventSeqs === undefined ? {} : { sourceEventSeqs: options.sourceEventSeqs }),
  })
}

const usage = { inputTokens: 1_000_000, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }

describe('web tool identification', () => {
  it('accepts web_search / web_fetch and clear aliases, and ignores file search', () => {
    expect(webToolKind('web_search')).toBe('search')
    expect(webToolKind('WebSearch')).toBe('search')
    expect(webToolKind('web-fetch')).toBe('fetch')
    expect(webToolKind('grep')).toBeUndefined()
    expect(webToolKind('glob')).toBeUndefined()
  })
})

describe('provider classification and defaults', () => {
  it('recognizes official ids and Auto, and defaults by model route', () => {
    expect(classifyWebProviderId('deepseek-official')).toBe('server-side')
    expect(classifyWebProviderId('DeepSeek server-side search')).toBe('server-side')
    expect(classifyWebProviderId('deepseek-search-api')).toBe('search-api')
    expect(classifyWebProviderId('DeepSeek Search API')).toBe('search-api')
    expect(classifyWebProviderId('deepseek-fetch-api')).toBe('fetch-api')
    expect(classifyWebProviderId('auto')).toBe('auto')
    expect(classifyWebProviderId('http')).toBe('other')
    expect(resolveWebProviderKind('search', {}, 'deepseek')).toEqual({ providerKind: 'server-side', assumedDefault: true })
    expect(resolveWebProviderKind('search', {}, 'deepseek-account')).toEqual({ providerKind: 'server-side', assumedDefault: true })
    expect(resolveWebProviderKind('search', {}, 'stepfun')).toEqual({ providerKind: 'search-api', assumedDefault: true })
    expect(resolveWebProviderKind('search', { search: 'deepseek-search-api' }, 'deepseek'))
      .toEqual({ providerKind: 'search-api', assumedDefault: false })
    expect(resolveWebProviderKind('fetch', { search: 'auto' }, 'deepseek'))
      .toEqual({ providerKind: 'server-side', assumedDefault: false })
  })
})

describe('cutoff and provider pricing', () => {
  const billed = { status: 'billed' as const }

  it('treats Harness calls as free before 2026-11-01 Beijing time', () => {
    expect(priceWebToolCall({
      kind: 'search', time: HARNESS_SEARCH_FREE_UNTIL - 1, providerKind: 'search-api', outcome: billed,
    })).toMatchObject({ status: 'free', reason: 'free-before-nov1', costUsd: 0 })
  })

  it('bills even server-side calls from 2026-11-01 until 2026-11-18 12:00 Beijing time', () => {
    expect(priceWebToolCall({
      kind: 'search', time: HARNESS_SEARCH_FREE_UNTIL, providerKind: 'server-side', outcome: billed,
    })).toMatchObject({ status: 'billed', reason: 'billed-server-side-window', costUsd: FEE })
    expect(priceWebToolCall({
      kind: 'fetch', time: SERVER_SIDE_SEARCH_FREE_FROM - 1, providerKind: 'server-side', outcome: billed,
    })).toMatchObject({ status: 'billed', reason: 'billed-server-side-window', costUsd: FEE })
  })

  it('leaves server-side calls free after 2026-11-18 12:00 Beijing time, and still bills the Search API', () => {
    expect(priceWebToolCall({
      kind: 'search', time: SERVER_SIDE_SEARCH_FREE_FROM, providerKind: 'server-side', outcome: billed,
    })).toMatchObject({ status: 'free', reason: 'free-server-side', costUsd: 0 })
    expect(priceWebToolCall({
      kind: 'search', time: SERVER_SIDE_SEARCH_FREE_FROM, providerKind: 'search-api', outcome: billed,
    })).toMatchObject({ status: 'billed', reason: 'billed-search-api', costUsd: FEE })
    expect(priceWebToolCall({
      kind: 'fetch', time: SERVER_SIDE_SEARCH_FREE_FROM, providerKind: 'fetch-api', outcome: billed,
    })).toMatchObject({ status: 'billed', reason: 'billed-fetch-api', costUsd: FEE })
  })

  it('does not bill other providers such as http or Exa', () => {
    expect(priceWebToolCall({
      kind: 'fetch', time: SERVER_SIDE_SEARCH_FREE_FROM, providerKind: 'other', outcome: billed,
    })).toMatchObject({ status: 'free', reason: 'free-other-provider', costUsd: 0 })
  })
})

describe('result inspection', () => {
  const at = '2026-12-01T00:00:00Z'

  it('does not bill errors, empty searches, or non-200 / empty fetches', () => {
    const error = inspectWebToolResult('search', toolResult(1, at, 'c1', { isError: true }))
    expect(error).toMatchObject({ status: 'free', reason: 'free-error' })
    const empty = inspectWebToolResult('search', toolResult(2, at, 'c2', { meta: { card: 'web', kind: 'search', sources: [], truncated: false } }))
    expect(empty).toMatchObject({ status: 'free', reason: 'free-empty-result' })
    const notFound = inspectWebToolResult('fetch', toolResult(3, at, 'c3', { meta: { card: 'web', kind: 'fetch', url: 'https://x', statusCode: 404, truncated: false } }))
    expect(notFound).toMatchObject({ status: 'free', reason: 'free-fetch-not-ok' })
    const emptyBody = inspectWebToolResult('fetch', toolResult(4, at, 'c4', { meta: { card: 'web', kind: 'fetch', url: 'https://x', statusCode: 200, truncated: false, hasContent: false } }))
    expect(emptyBody).toMatchObject({ status: 'free', reason: 'free-empty-result' })
  })

  it('bills a search with sources and a 200 fetch that has page content', () => {
    const search = inspectWebToolResult('search', toolResult(1, at, 'c1', {
      meta: { card: 'web', kind: 'search', sources: [{ url: 'https://example.com' }], truncated: false },
    }))
    expect(search).toEqual({ status: 'billed' })
    const fetch = inspectWebToolResult('fetch', toolResult(2, at, 'c2', {
      meta: { card: 'web', kind: 'fetch', url: 'https://example.com', statusCode: 200, truncated: false },
      text: '# Title\nPage body',
    }))
    expect(fetch).toEqual({ status: 'billed' })
  })

  it('leaves the call unpriced when success cannot be confirmed without meta', () => {
    const unclear = inspectWebToolResult('search', toolResult(1, at, 'c1', { text: 'Here are some links I found.' }))
    expect(unclear).toEqual({ status: 'unknown' })
    const fetchUnclear = inspectWebToolResult('fetch', toolResult(2, at, 'c2', { text: 'maybe a page' }))
    expect(fetchUnclear).toEqual({ status: 'unknown' })
  })
})

describe('extractSearchFees', () => {
  const after = '2026-12-01T04:00:00Z'
  const window = '2026-11-10T04:00:00Z'
  const before = '2026-10-30T04:00:00Z'

  it('skips inherited fork prefix events and does not double-count a replaced result', () => {
    const events = [
      header(0, after, 'stepfun', 'step-5'),
      stepStart(1, after),
      toolCall(2, after, 'web_search', 'inherited'),
      toolResult(3, after, 'inherited', { meta: { card: 'web', kind: 'search', sources: [{ url: 'https://a' }], truncated: false } }),
      toolCall(4, after, 'web_search', 'live'),
      toolResult(5, after, 'live', { meta: { card: 'web', kind: 'search', sources: [{ url: 'https://b' }], truncated: false } }),
      toolResult(6, after, 'live', {
        meta: { card: 'web', kind: 'search', sources: [{ url: 'https://b' }, { url: 'https://c' }], truncated: false },
        surfaceOp: { op: 'replace', startSeq: 5, endSeq: 5 },
      }),
    ]
    const fees = extractSearchFees(events, 4)
    expect(fees).toHaveLength(1)
    expect(fees[0]).toMatchObject({ callId: 'live', resultSeq: 6, status: 'billed', costUsd: FEE })
  })

  it('keeps billed Search/Fetch fees after a compaction checkpoint shadows the tool result', () => {
    const base = [
      header(0, after, 'stepfun', 'step-5'),
      stepStart(1, after),
      assistant(2, after, usage, 1, 0, 'stepfun', 'step-5'),
      toolCall(3, after, 'web_search', 's1'),
      toolResult(4, after, 's1', { meta: { card: 'web', kind: 'search', sources: [{ url: 'https://a' }], truncated: false } }),
    ]
    // A successful compaction appends a user/message checkpoint that replaces the
    // older surface range; the raw tool result stays in the log and was billed.
    const compacted = [
      ...base,
      event('user/message', { role: 'user', content: [{ type: 'text', text: 'summary' }] }, 5, after, {
        surfaceOp: { op: 'replace', startSeq: 2, endSeq: 4 },
        sourceEventSeqs: [2, 4],
      }),
    ]
    expect(extractSearchFees(compacted)).toHaveLength(1)
    const before = extractSessionUsage('s', 0, base, { timeZone: 'UTC' })
    const records = extractSessionUsage('s', 0, compacted, { timeZone: 'UTC' })
    expect(records[0]?.searchFees).toMatchObject({ billedCalls: 1, costUsd: FEE })
    expect(records[0]?.costUsd).toBe(before[0]?.costUsd)
    expect(records[0]?.costUsd).toBe(FEE)
    const { summary } = aggregateBilling([{ sessionId: 's', title: 'S', inheritedEventCount: 0, events: compacted }], { timeZone: 'UTC' })
    expect(summary.totals.costUsd).toBe(FEE)
    expect(summary.totals.searchFees).toMatchObject({ billedCalls: 1, costUsd: FEE })
  })

  it('does not drop a billed call when a non-search tool result replacement shadows it', () => {
    const events = [
      header(0, after, 'stepfun', 'step-5'),
      stepStart(1, after),
      assistant(2, after, usage, 1, 0, 'stepfun', 'step-5'),
      toolCall(3, after, 'web_search', 's1'),
      toolResult(4, after, 's1', { meta: { card: 'web', kind: 'search', sources: [{ url: 'https://a' }], truncated: false } }),
      event('tool/result', { turn: 1, step: 0, message: { role: 'tool', toolCallId: 'other', source: { kind: 'tool', callId: 'other' }, content: [] } }, 5, after, {
        surfaceOp: { op: 'replace', startSeq: 4, endSeq: 4 },
      }),
    ]
    expect(extractSearchFees(events).map(fee => fee.callId)).toEqual(['s1'])
  })

  it('uses cited sourceEventSeqs when a tool/result rewrite has out-of-order span boundaries', () => {
    const events = [
      header(0, after, 'stepfun', 'step-5'),
      stepStart(1, after),
      toolCall(2, after, 'web_search', 's1'),
      toolResult(3, after, 's1', { meta: { card: 'web', kind: 'search', sources: [{ url: 'https://a' }], truncated: false } }),
      toolResult(4, after, 's1', {
        meta: { card: 'web', kind: 'search', sources: [{ url: 'https://a' }], truncated: false },
        surfaceOp: { op: 'replace', startSeq: 9, endSeq: 3 },
      }),
    ]
    // Cited sources are absent here, so the numeric span (3..9) covers seq 3.
    expect(extractSearchFees(events).map(fee => fee.resultSeq)).toEqual([4])
    const cited = [
      ...events.slice(0, 4),
      toolResult(4, after, 's1', {
        meta: { card: 'web', kind: 'search', sources: [{ url: 'https://a' }], truncated: false },
        surfaceOp: { op: 'replace', startSeq: 9, endSeq: 8 },
        sourceEventSeqs: [3],
      }),
    ]
    expect(extractSearchFees(cited).map(fee => fee.resultSeq)).toEqual([4])
  })

  it('defaults DeepSeek models to free server-side after the cutoff and other models to the billed API', () => {
    const deepseek = extractSearchFees([
      header(0, after),
      stepStart(1, after),
      toolCall(2, after, 'web_search', 's1'),
      toolResult(3, after, 's1', { meta: { card: 'web', kind: 'search', sources: [{ url: 'https://a' }], truncated: false } }),
    ])
    expect(deepseek[0]).toMatchObject({ status: 'free', reason: 'free-server-side', assumedDefault: true, costUsd: 0 })

    const stepfun = extractSearchFees([
      header(0, after, 'stepfun', 'step-5'),
      stepStart(1, after),
      toolCall(2, after, 'web_search', 's1'),
      toolResult(3, after, 's1', { meta: { card: 'web', kind: 'search', sources: [{ url: 'https://a' }], truncated: false } }),
    ])
    expect(stepfun[0]).toMatchObject({ status: 'billed', reason: 'billed-search-api', assumedDefault: true, costUsd: FEE })
  })

  it('honours a logged Search API setting even on a DeepSeek model after the cutoff', () => {
    const fees = extractSearchFees([
      header(0, after, 'deepseek', 'deepseek-flash', { searchProvider: 'deepseek-search-api' }),
      stepStart(1, after),
      toolCall(2, after, 'web_search', 's1'),
      toolResult(3, after, 's1', { meta: { card: 'web', kind: 'search', sources: [{ url: 'https://a' }], truncated: false } }),
    ])
    expect(fees[0]).toMatchObject({ status: 'billed', reason: 'billed-search-api', costUsd: FEE })
    expect(fees[0]?.assumedDefault).toBeUndefined()
  })

  it('covers the three cutoff windows for server-side Harness calls', () => {
    const run = (at: string) => extractSearchFees([
      header(0, at),
      stepStart(1, at),
      toolCall(2, at, 'web_fetch', 'f1'),
      toolResult(3, at, 'f1', { meta: { card: 'web', kind: 'fetch', url: 'https://a', statusCode: 200, truncated: false }, text: 'body' }),
    ])[0]
    expect(run(before)).toMatchObject({ status: 'free', reason: 'free-before-nov1' })
    expect(run(window)).toMatchObject({ status: 'billed', reason: 'billed-server-side-window', costUsd: FEE })
    expect(run(after)).toMatchObject({ status: 'free', reason: 'free-server-side' })
  })

  it('ignores grep/glob file-search results that use card search', () => {
    const fees = extractSearchFees([
      header(0, after, 'stepfun', 'step-5'),
      stepStart(1, after),
      toolCall(2, after, 'grep', 'g1'),
      toolResult(3, after, 'g1', { meta: { card: 'search', kind: 'search', sources: [{ url: 'file.ts' }] } }),
    ])
    expect(fees).toEqual([])
  })
})

describe('aggregation into usage, budget and advice', () => {
  const at = '2026-12-01T04:00:00Z'
  const offPeak = '2026-12-01T12:00:00Z'

  function mixedSession(provider = 'stepfun', model = 'step-5'): SessionEvent[] {
    return [
      header(0, at, provider, model),
      stepStart(1, at, 1, 0),
      assistant(2, at, usage, 1, 0, provider, model),
      toolCall(3, at, 'web_search', 'ok', 1, 0),
      toolResult(4, at, 'ok', { meta: { card: 'web', kind: 'search', sources: [{ url: 'https://a' }], truncated: false } }),
      toolCall(5, at, 'web_search', 'empty', 1, 0),
      toolResult(6, at, 'empty', { meta: { card: 'web', kind: 'search', sources: [], truncated: false } }),
      toolCall(7, at, 'web_fetch', 'miss', 1, 0),
      toolResult(8, at, 'miss', { meta: { card: 'web', kind: 'fetch', url: 'https://missing', statusCode: 404, truncated: false } }),
    ]
  }

  it('adds billed Search/Fetch fees to request costUsd, totals, and a USD session budget', () => {
    const events = mixedSession()
    const records = extractSessionUsage('s', 0, events, { timeZone: 'UTC' })
    expect(records).toHaveLength(1)
    expect(records[0]?.searchFees).toMatchObject({ billedCalls: 1, freeCalls: 2, totalCalls: 3, costUsd: FEE })
    expect(records[0]?.costUsd).toBe(FEE)
    expect(records[0]?.costCny).toBeGreaterThan(0)
    expect(records[0]?.billingStatus).toBe('priced')

    const { summary } = aggregateBilling([{ sessionId: 's', title: 'S', inheritedEventCount: 0, events }], { timeZone: 'UTC' })
    expect(summary.totals.searchFees).toMatchObject({ billedCalls: 1, freeCalls: 2, totalCalls: 3, costUsd: FEE })
    expect(summary.totals.costUsd).toBe(FEE)
    expect(sessionSpend(records, 'USD').spent).toBeGreaterThanOrEqual(FEE)
  })

  it('includes a typical tool fee in now / wait estimates but not compact or fresh', () => {
    const provider = 'deepseek'
    const model = 'deepseek-flash'
    const events = [
      header(0, offPeak, provider, model, { searchProvider: 'deepseek-search-api' }),
      stepStart(1, offPeak, 1, 0),
      assistant(2, offPeak, { inputTokens: 100_000, outputTokens: 10_000, cacheReadTokens: 400_000, cacheWriteTokens: 0 }, 1, 0, provider, model),
      toolCall(3, offPeak, 'web_search', 'ok', 1, 0),
      toolResult(4, offPeak, 'ok', { meta: { card: 'web', kind: 'search', sources: [{ url: 'https://a' }], truncated: false } }),
    ]
    const records = extractSessionUsage('s', 0, events, { timeZone: 'UTC' })
    expect(medianSampleToolFeeUsd(records)).toBe(FEE)
    const advice = buildAdvice({ sessionId: 's', records, at: new Date(offPeak) })
    expect(advice.searchFees?.billedCalls).toBe(1)
    expect(advice.typicalToolFeeUsd).toBe(FEE)
    expect(advice.now?.toolFeeUsd).toBe(FEE)
    expect(advice.afterChange?.toolFeeUsd).toBe(FEE)
    expect(advice.fresh?.toolFeeUsd).toBeUndefined()
    expect(advice.compact?.toolFeeUsd).toBeUndefined()
    const tokenOnly = buildAdvice({
      sessionId: 's',
      records: records.map(record => {
        const rest = { ...record }
        delete rest.searchFees
        return { ...rest, costUsd: (record.costUsd ?? 0) - FEE }
      }),
      at: new Date(offPeak),
    })
    expect(advice.now?.costUsd).toBeCloseTo((tokenOnly.now?.costUsd ?? 0) + FEE)
    expect(advice.fresh?.costUsd).toBeCloseTo(tokenOnly.fresh?.costUsd ?? 0)
    expect(advice.caveats).toContain('search-fees-omitted-on-compact-fresh')
  })

  it('adds a default-provider caveat for DeepSeek sessions whose web tools were priced by the route default', () => {
    const events = [
      header(0, offPeak),
      stepStart(1, offPeak),
      assistant(2, offPeak, { inputTokens: 1000, outputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0 }),
      toolCall(3, offPeak, 'web_search', 'ok'),
      toolResult(4, offPeak, 'ok', { meta: { card: 'web', kind: 'search', sources: [{ url: 'https://a' }], truncated: false } }),
    ]
    const records = extractSessionUsage('s', 0, events, { timeZone: 'UTC' })
    const advice = buildAdvice({ sessionId: 's', records, at: new Date(offPeak) })
    expect(records[0]?.searchFees?.assumedDefault).toBe(true)
    expect(advice.caveats).toContain('search-provider-assumed')
  })
})
