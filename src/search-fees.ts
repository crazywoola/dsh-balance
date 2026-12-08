/**
 * DeepSeek Search/Fetch per-call fees extracted from session tool events.
 *
 * Official rates (verified 2026-12-07): USD 0.75 / CNY 5 per 1,000 successful
 * requests. This plugin records the official USD rate only, so a configured
 * `usdToCny` can convert the same fee without double-counting the CNY list price.
 *
 * Cutoffs are Beijing time:
 * - Before 2026-11-01 00:00: Harness Search/Fetch tool calls were free.
 * - From that instant until 2026-11-18 12:00: even server-side Harness calls
 *   were billed when successful.
 * - After 2026-11-18 12:00: server-side search and web fetch triggered when
 *   calling the model are free (results bill as model tokens only). Direct
 *   Search/Fetch API calls remain billed.
 *
 * When the log does not record a web provider, DeepSeek-routed models default
 * to server-side search after the 2026-11-18 cutoff, and every other model
 * defaults to the Search/Fetch API. That default is flagged so the UI can show
 * a short caveat.
 */
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { findBalanceProvider } from './providers.ts'

/** Official Search/Fetch API list price: USD per 1,000 successful requests. */
export const SEARCH_FETCH_USD_PER_THOUSAND = 0.75
/** Official Search/Fetch API list price: CNY per 1,000 successful requests (documented, not mixed into USD totals). */
export const SEARCH_FETCH_CNY_PER_THOUSAND = 5
/** Official USD fee for one successful billed Search or Fetch call. */
export const SEARCH_FETCH_USD_PER_CALL = 0.00075

/** Harness Search/Fetch tool calls were free before 2026-11-01 00:00 Beijing time. */
export const HARNESS_SEARCH_FREE_UNTIL = Date.parse('2026-10-31T16:00:00Z')
/** Server-side Harness Search/Fetch stopped being billed at 2026-11-18 12:00 Beijing time. */
export const SERVER_SIDE_SEARCH_FREE_FROM = Date.parse('2026-11-18T04:00:00Z')

export type WebToolKind = 'search' | 'fetch'
export type SearchFeeStatus = 'billed' | 'free' | 'unknown'
export type WebProviderKind = 'server-side' | 'search-api' | 'fetch-api' | 'other' | 'auto'

export type SearchFeeReason =
  | 'billed-search-api'
  | 'billed-fetch-api'
  | 'billed-server-side-window'
  | 'free-before-nov1'
  | 'free-server-side'
  | 'free-empty-result'
  | 'free-error'
  | 'free-fetch-not-ok'
  | 'free-other-provider'
  | 'unknown-outcome'

export interface SearchFeeCall {
  kind: WebToolKind
  status: SearchFeeStatus
  reason: SearchFeeReason
  costUsd: number
  seq: number
  resultSeq: number
  callId?: string
  turn: number
  step: number
  time: number
  /** True when the web provider was assumed from the model route, not read from the log. */
  assumedDefault?: boolean
  providerKind: WebProviderKind
}

export interface SearchFeeSummary {
  billedCalls: number
  freeCalls: number
  unknownCalls: number
  totalCalls: number
  costUsd: number
  assumedDefault?: boolean
  calls?: SearchFeeCall[]
}

export function roundMoney(value: number): number {
  return Math.round(value * 1_000_000_000_000) / 1_000_000_000_000
}

export function summarizeSearchFees(calls: readonly SearchFeeCall[]): SearchFeeSummary {
  const summary: SearchFeeSummary = {
    billedCalls: 0,
    freeCalls: 0,
    unknownCalls: 0,
    totalCalls: calls.length,
    costUsd: 0,
    calls: [...calls],
  }
  for (const call of calls) {
    if (call.status === 'billed') {
      summary.billedCalls += 1
      summary.costUsd = roundMoney(summary.costUsd + call.costUsd)
    } else if (call.status === 'free') summary.freeCalls += 1
    else summary.unknownCalls += 1
    if (call.assumedDefault) summary.assumedDefault = true
  }
  return summary
}

export function mergeSearchFeeSummaries(parts: readonly (SearchFeeSummary | undefined)[]): SearchFeeSummary | undefined {
  const calls: SearchFeeCall[] = []
  for (const part of parts) {
    if (part === undefined || part.totalCalls === 0) continue
    if (part.calls !== undefined) calls.push(...part.calls)
    else {
      // Aggregates from older cached summaries may omit per-call rows.
      for (let i = 0; i < part.billedCalls; i += 1) {
        calls.push(placeholderCall('search', 'billed', 'billed-search-api', SEARCH_FETCH_USD_PER_CALL, part.assumedDefault))
      }
      for (let i = 0; i < part.freeCalls; i += 1) {
        calls.push(placeholderCall('search', 'free', 'free-server-side', 0, part.assumedDefault))
      }
      for (let i = 0; i < part.unknownCalls; i += 1) {
        calls.push(placeholderCall('search', 'unknown', 'unknown-outcome', 0, part.assumedDefault))
      }
    }
  }
  return calls.length === 0 ? undefined : summarizeSearchFees(calls)
}

function placeholderCall(
  kind: WebToolKind,
  status: SearchFeeStatus,
  reason: SearchFeeReason,
  costUsd: number,
  assumedDefault?: boolean,
): SearchFeeCall {
  return {
    kind, status, reason, costUsd, seq: 0, resultSeq: 0, turn: 0, step: 0, time: 0,
    providerKind: 'search-api',
    ...(assumedDefault ? { assumedDefault: true } : {}),
  }
}

const SEARCH_NAMES = new Set(['web_search', 'web-search', 'websearch'])
const FETCH_NAMES = new Set(['web_fetch', 'web-fetch', 'webfetch'])

/** Identify a model-facing web_search / web_fetch tool; file-search tools are ignored. */
export function webToolKind(name: string | undefined): WebToolKind | undefined {
  if (name === undefined) return undefined
  const key = name.trim().toLowerCase()
  if (SEARCH_NAMES.has(key)) return 'search'
  if (FETCH_NAMES.has(key)) return 'fetch'
  return undefined
}

export function classifyWebProviderId(id: string | undefined): WebProviderKind | undefined {
  if (id === undefined) return undefined
  const key = id.trim().toLowerCase().replace(/[\s_]+/g, '-')
  if (key.length === 0) return undefined
  if (key === 'auto' || key === 'automatic' || key === 'default') return 'auto'
  if (
    key === 'deepseek-official'
    || key === 'server-side'
    || key === 'deepseek-server-side'
    || key === 'deepseek-server-side-search'
    || key === 'deepseek-serverside-search'
  ) return 'server-side'
  if (
    key === 'deepseek-search-api'
    || key === 'search-api'
    || key === 'deepseek-search'
  ) return 'search-api'
  if (
    key === 'deepseek-fetch-api'
    || key === 'fetch-api'
    || key === 'deepseek-fetch'
  ) return 'fetch-api'
  return 'other'
}

export interface LoggedWebProviders {
  search?: string
  fetch?: string
}

/** Read a recorded search/fetch provider id from request metadata or tool meta, if present. */
export function readLoggedWebProviders(value: unknown, into: LoggedWebProviders = {}): LoggedWebProviders {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return into
  const row = value as Record<string, unknown>
  const search = firstString(
    row.searchProvider,
    row.webSearchProvider,
    row.web_search_provider,
    row.search_provider,
  )
  const fetch = firstString(
    row.fetchProvider,
    row.webFetchProvider,
    row.web_fetch_provider,
    row.fetch_provider,
  )
  if (search !== undefined) into.search = search
  if (fetch !== undefined) into.fetch = fetch
  // A lone `provider` on a web result card can name the backend that ran the call.
  if (row.card === 'web' || webToolKind(typeof row.kind === 'string' ? row.kind : undefined) !== undefined) {
    const provider = firstString(row.provider, row.providerId, row.provider_id)
    if (provider !== undefined) {
      if (into.search === undefined && (row.kind === 'search' || row.kind === undefined)) into.search = provider
      if (into.fetch === undefined && row.kind === 'fetch') into.fetch = provider
    }
  }
  for (const nested of [row.config, row.header, row.web, row.settings, row.data]) {
    if (nested !== undefined) readLoggedWebProviders(nested, into)
  }
  return into
}

function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === 'string' && value.trim().length > 0) return value.trim()
  }
  return undefined
}

export function isDeepSeekRoute(provider: string | null | undefined): boolean {
  return provider !== undefined && provider !== null && findBalanceProvider(provider)?.id === 'deepseek'
}

/**
 * Resolve the billing backend for one web tool call.
 * An explicit logged id wins. Otherwise Auto / unset follows the DSH 0.2.2-rc.5
 * route default: DeepSeek models use server-side search; others use the Search API.
 */
export function resolveWebProviderKind(
  kind: WebToolKind,
  logged: LoggedWebProviders,
  modelProvider: string | null | undefined,
): { providerKind: WebProviderKind; assumedDefault: boolean } {
  const raw = kind === 'fetch' ? (logged.fetch ?? logged.search) : (logged.search ?? logged.fetch)
  const classified = classifyWebProviderId(raw)
  if (classified !== undefined && classified !== 'auto') {
    return { providerKind: classified, assumedDefault: false }
  }
  const assumedDefault = classified === undefined
  if (isDeepSeekRoute(modelProvider)) return { providerKind: 'server-side', assumedDefault }
  return { providerKind: kind === 'fetch' ? 'fetch-api' : 'search-api', assumedDefault }
}

export function priceWebToolCall(input: {
  kind: WebToolKind
  time: number
  providerKind: WebProviderKind
  assumedDefault?: boolean
  outcome: { status: SearchFeeStatus; reason?: SearchFeeReason }
}): Pick<SearchFeeCall, 'status' | 'reason' | 'costUsd'> {
  const { kind, time, providerKind, outcome } = input
  if (outcome.status === 'unknown') return { status: 'unknown', reason: 'unknown-outcome', costUsd: 0 }
  if (outcome.status === 'free') {
    return { status: 'free', reason: outcome.reason ?? 'free-empty-result', costUsd: 0 }
  }
  if (time < HARNESS_SEARCH_FREE_UNTIL) return { status: 'free', reason: 'free-before-nov1', costUsd: 0 }
  if (providerKind === 'other') return { status: 'free', reason: 'free-other-provider', costUsd: 0 }

  const usesApi = providerKind === 'search-api' || providerKind === 'fetch-api'
  const serverSide = providerKind === 'server-side'
  if (serverSide && time >= SERVER_SIDE_SEARCH_FREE_FROM) {
    return { status: 'free', reason: 'free-server-side', costUsd: 0 }
  }
  if (usesApi || serverSide) {
    const reason: SearchFeeReason = serverSide
      ? 'billed-server-side-window'
      : kind === 'fetch' ? 'billed-fetch-api' : 'billed-search-api'
    return { status: 'billed', reason, costUsd: SEARCH_FETCH_USD_PER_CALL }
  }
  return { status: 'free', reason: 'free-other-provider', costUsd: 0 }
}

interface WebOutcome {
  status: SearchFeeStatus
  reason?: SearchFeeReason
}

/**
 * Decide whether a tool result is a successful billed-quality call.
 * Never invents a fee when success is unclear (`unknown`).
 */
export function inspectWebToolResult(kind: WebToolKind, event: SessionEvent): WebOutcome {
  if (event.type !== 'tool/result') return { status: 'unknown' }
  const data = event.data as {
    error?: unknown
    meta?: unknown
    message?: { isError?: boolean; content?: unknown }
  }
  if (data.error !== undefined || data.message?.isError === true) return { status: 'free', reason: 'free-error' }

  const meta = asRecord(data.meta)
  if (kind === 'search') {
    if (meta !== undefined && (meta.card === 'search' && meta.kind !== 'search' && meta.kind !== 'web')) {
      // File-search (grep/glob) cards are not web_search results; the tool name already filters these.
    }
    const sources = webSearchSources(meta)
    if (sources !== undefined) {
      return sources.length > 0 ? { status: 'billed' } : { status: 'free', reason: 'free-empty-result' }
    }
    return inferSearchFromContent(data.message?.content)
  }

  const fetch = webFetchView(meta)
  if (fetch !== undefined) {
    if (fetch.statusCode !== undefined && fetch.statusCode !== 200) return { status: 'free', reason: 'free-fetch-not-ok' }
    if (fetch.statusCode === 200 && fetch.hasContent === false) return { status: 'free', reason: 'free-empty-result' }
    if (fetch.statusCode === 200 && fetch.hasContent === true) return { status: 'billed' }
    if (fetch.statusCode === 200 && fetch.hasContent === undefined) {
      return inferFetchFromContent(data.message?.content, 200)
    }
  }
  return inferFetchFromContent(data.message?.content, fetch?.statusCode)
}

function webSearchSources(meta: Record<string, unknown> | undefined): unknown[] | undefined {
  if (meta === undefined) return undefined
  if (meta.card === 'web' && meta.kind === 'search' && Array.isArray(meta.sources)) return meta.sources
  if (Array.isArray(meta.sources)) return meta.sources
  if (Array.isArray(meta.results)) return meta.results
  return undefined
}

function webFetchView(meta: Record<string, unknown> | undefined): { statusCode?: number; hasContent?: boolean } | undefined {
  if (meta === undefined) return undefined
  const statusCode = typeof meta.statusCode === 'number' ? meta.statusCode
    : typeof meta.status === 'number' ? meta.status
      : undefined
  const hasContent = typeof meta.hasContent === 'boolean' ? meta.hasContent
    : typeof meta.empty === 'boolean' ? !meta.empty
      : undefined
  if (meta.card === 'web' && meta.kind === 'fetch' || statusCode !== undefined || hasContent !== undefined) {
    return {
      ...(statusCode === undefined ? {} : { statusCode }),
      ...(hasContent === undefined ? {} : { hasContent }),
    }
  }
  return undefined
}

function inferSearchFromContent(content: unknown): WebOutcome {
  const text = contentText(content)
  const parsed = tryParseJson(text)
  if (parsed !== undefined) {
    const sources = webSearchSources(asRecord(parsed)) ?? (Array.isArray(parsed) ? parsed : undefined)
    if (sources !== undefined) {
      return sources.length > 0 ? { status: 'billed' } : { status: 'free', reason: 'free-empty-result' }
    }
  }
  if (text.length === 0 || /no (search )?results|no sources|empty search|未找到|没有结果/i.test(text)) {
    return { status: 'free', reason: 'free-empty-result' }
  }
  return { status: 'unknown' }
}

function inferFetchFromContent(content: unknown, statusCode?: number): WebOutcome {
  if (statusCode !== undefined && statusCode !== 200) return { status: 'free', reason: 'free-fetch-not-ok' }
  const text = contentText(content)
  if (/\b404\b/.test(text) && /not found/i.test(text)) {
    return { status: 'free', reason: 'free-fetch-not-ok' }
  }
  if (statusCode === 200 && text.trim().length > 0) return { status: 'billed' }
  if (statusCode === 200 && text.trim().length === 0) return { status: 'free', reason: 'free-empty-result' }
  if (text.length === 0) return { status: 'unknown' }
  // A non-empty body without a status code is not enough to invent a fee.
  return { status: 'unknown' }
}

function contentText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.map(block => {
    if (typeof block === 'string') return block
    const row = asRecord(block)
    if (row !== undefined && typeof row.text === 'string') return row.text
    return ''
  }).join('\n')
}

function tryParseJson(text: string): Record<string, unknown> | unknown[] | undefined {
  const trimmed = text.trim()
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return undefined
  try {
    const value = JSON.parse(trimmed) as unknown
    if (typeof value === 'object' && value !== null) return value as Record<string, unknown> | unknown[]
  } catch {
    return undefined
  }
  return undefined
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

function eventRecord(event: SessionEvent): Record<string, unknown> {
  return event as unknown as Record<string, unknown>
}

function surfaceReplacementRange(event: SessionEvent): { startSeq: number; endSeq: number } | undefined {
  const surfaceOp = eventRecord(event).surfaceOp
  if (typeof surfaceOp !== 'object' || surfaceOp === null || Array.isArray(surfaceOp)) return undefined
  const row = surfaceOp as Record<string, unknown>
  if (row.op !== 'replace') return undefined
  if (typeof row.startSeq === 'number' && typeof row.endSeq === 'number') return { startSeq: row.startSeq, endSeq: row.endSeq }
  return undefined
}

/**
 * Surface nodes shadowed by a replacement: the cited `sourceEventSeqs` when the
 * log lists them (authoritative, since a surface span is positional and its
 * boundary seqs may be out of numeric order), otherwise the numeric seq span.
 */
function shadowedSeqs(event: SessionEvent, range: { startSeq: number; endSeq: number }): number[] {
  const cited = eventRecord(event).sourceEventSeqs
  if (Array.isArray(cited) && cited.length > 0 && cited.every(seq => typeof seq === 'number')) return cited as number[]
  const seqs: number[] = []
  for (let seq = Math.min(range.startSeq, range.endSeq); seq <= Math.max(range.startSeq, range.endSeq); seq += 1) seqs.push(seq)
  return seqs
}

function callIdOf(event: SessionEvent): string | undefined {
  if (event.type === 'tool/call') {
    const id = event.data.callId
    return typeof id === 'string' || typeof id === 'number' ? String(id) : undefined
  }
  if (event.type === 'tool/result') {
    const message = asRecord(event.data.message)
    const source = message === undefined ? undefined : asRecord(message.source)
    const id = message?.toolCallId ?? source?.callId ?? source?.toolCallId
    return typeof id === 'string' || typeof id === 'number' ? String(id) : undefined
  }
  return undefined
}

interface StepContext {
  provider: string | null
  time: number
}

/**
 * Walk a session log and return Search/Fetch fee rows for live (non-inherited)
 * tool results. A tool result that was rewritten by a later `tool/result`
 * surface replacement is dropped so it is not billed twice. A compaction or
 * prune checkpoint (`user/message` with `surfaceOp: replace`) only hides the
 * range from the model; the calls already ran and were billed, so their fees
 * are kept. Incomplete or unreadable outcomes stay `unknown` and cost $0.
 */
export function extractSearchFees(
  events: readonly SessionEvent[],
  inheritedEventCount = 0,
): SearchFeeCall[] {
  const logged: LoggedWebProviders = {}
  const steps = new Map<string, StepContext>()
  let latestProvider: string | null = null
  const callsById = new Map<string, { name: string; turn: number; step: number; seq: number; time: number }>()
  const results = new Map<number, SearchFeeCall>()
  // Nodes shadowed by a later tool/result replacement, keyed by that replacement.
  const rewrites: { replacerSeq: number; shadowed: number[] }[] = []

  for (const event of events) {
    const range = surfaceReplacementRange(event)
    if (range !== undefined && event.type === 'tool/result') {
      rewrites.push({ replacerSeq: event.seq, shadowed: shadowedSeqs(event, range) })
    }
    if (event.type === 'request/header' || event.type === 'request/context') {
      readLoggedWebProviders(event.data, logged)
      if (event.type === 'request/header') {
        const config = asRecord(asRecord(event.data.header)?.config)
        if (typeof config?.provider === 'string') latestProvider = config.provider
      }
    } else {
      readLoggedWebProviders(event.data, logged)
    }
    if (event.type === 'step/start' || event.type === 'llm/retry-started') {
      steps.set(`${event.data.turn}:${event.data.step}`, { provider: latestProvider, time: event.time })
    }
    if (event.type === 'tool/call') {
      const name = event.data.name
      const callId = callIdOf(event)
      if (typeof name === 'string' && callId !== undefined) {
        callsById.set(callId, { name, turn: event.data.turn, step: event.data.step, seq: event.seq, time: event.time })
      }
    }
    if (event.type !== 'tool/result' || event.seq < inheritedEventCount) continue
    const callId = callIdOf(event)
    const call = callId === undefined ? undefined : callsById.get(callId)
    const name = call?.name
    const kind = webToolKind(name)
    if (kind === undefined) continue
    const turn = event.data.turn
    const step = event.data.step
    const stepInfo = steps.get(`${turn}:${step}`)
    const modelProvider = stepInfo?.provider ?? latestProvider
    const { providerKind, assumedDefault } = resolveWebProviderKind(kind, logged, modelProvider)
    const outcome = inspectWebToolResult(kind, event)
    const priced = priceWebToolCall({ kind, time: event.time, providerKind, assumedDefault, outcome })
    const row: SearchFeeCall = {
      kind,
      status: priced.status,
      reason: priced.reason,
      costUsd: priced.costUsd,
      seq: call?.seq ?? event.seq,
      resultSeq: event.seq,
      turn,
      step,
      time: event.time,
      providerKind,
      ...(callId === undefined ? {} : { callId }),
      ...(assumedDefault ? { assumedDefault: true } : {}),
    }
    results.set(event.seq, row)
  }

  // Only a replacement that is itself a recorded Search/Fetch result supersedes
  // the result it rewrote; a replacement by another tool's result cannot stand
  // in for the billed call.
  const rewritten = new Set<number>()
  for (const rewrite of rewrites) {
    if (!results.has(rewrite.replacerSeq)) continue
    for (const seq of rewrite.shadowed) if (seq !== rewrite.replacerSeq) rewritten.add(seq)
  }
  return [...results.entries()]
    .filter(([seq]) => !rewritten.has(seq))
    .map(([, row]) => row)
    .sort((left, right) => left.resultSeq - right.resultSeq)
}

/** Attach already-extracted fees to the matching usage records (by turn/step, latest request before the tool result). */
export function attachSearchFeesToRecords<T extends {
  turn: number
  step: number
  seq: number
  costUsd: number | null
  billingStatus: 'priced' | 'free' | 'unpriced'
  searchFees?: SearchFeeSummary
}>(records: T[], calls: readonly SearchFeeCall[]): T[] {
  if (calls.length === 0) return records
  const byRecord = new Map<T, SearchFeeCall[]>()
  for (const call of calls) {
    const sameStep = records.filter(record => record.turn === call.turn && record.step === call.step)
    const earlier = sameStep.filter(record => record.seq < call.resultSeq)
    const target = earlier.at(-1) ?? sameStep[0]
    if (target === undefined) continue
    const list = byRecord.get(target) ?? []
    list.push(call)
    byRecord.set(target, list)
  }
  for (const [record, list] of byRecord) {
    const summary = summarizeSearchFees(list)
    record.searchFees = summary
    if (summary.costUsd > 0) {
      record.costUsd = roundMoney((record.costUsd ?? 0) + summary.costUsd)
      if (record.billingStatus === 'free') record.billingStatus = 'priced'
    }
  }
  return records
}

/**
 * Typical per-turn billed Search/Fetch fee from a priced sample.
 * Median across every sample turn, including turns with $0 tool fees, so a
 * session that only rarely searches does not inflate the next-turn estimate.
 * `undefined` when the sample has no Search/Fetch activity at all.
 */
export function medianSampleToolFeeUsd(sample: readonly { searchFees?: SearchFeeSummary }[]): number | undefined {
  if (!sample.some(record => (record.searchFees?.totalCalls ?? 0) > 0)) return undefined
  const values = sample.map(record => record.searchFees?.costUsd ?? 0).sort((left, right) => left - right)
  const mid = Math.floor(values.length / 2)
  const median = values.length % 2 === 0
    ? roundMoney(((values[mid - 1] ?? 0) + (values[mid] ?? 0)) / 2)
    : values[mid] ?? 0
  return median
}

/** Add a USD tool fee to an estimate. Tool fees have no peak/off-peak multiplier. */
export function addUsdToolFee<T extends { costUsd: number | null; combinedCny: number | null; costCny?: number }>(
  estimate: T,
  feeUsd: number,
  usdToCny?: number,
): T {
  if (feeUsd <= 0) return estimate
  const costUsd = roundMoney((estimate.costUsd ?? 0) + feeUsd)
  const combinedCny = usdToCny === undefined ? estimate.combinedCny
    : roundMoney((estimate.costCny ?? 0) + costUsd * usdToCny)
  return { ...estimate, costUsd, combinedCny }
}

export function sessionSearchFeeSummary(records: readonly { searchFees?: SearchFeeSummary }[]): SearchFeeSummary | undefined {
  return mergeSearchFeeSummaries(records.map(record => record.searchFees))
}
