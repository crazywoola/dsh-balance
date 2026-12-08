import { findBalanceProvider } from './providers.ts'
import { beijingDateKey, isBeyondHolidayCalendar, isPeakHour, nextPeriodChange, PEAK_EFFECTIVE_FROM } from './pricing.ts'
import type { BillingPrice, BillingUsage, UsageFailure, UsageRequestRecord } from './billing.ts'
import { calculateRequestCost, resolveBillingPrice } from './billing.ts'
import { compareTime } from './time-order.ts'
import { medianTokens, medianTokenShape } from './token-shape.ts'
import { backtestAdvice } from './backtest.ts'
import type { AdviceBacktest } from './backtest.ts'
import { detectCacheBreaks } from './cache-breaks.ts'
import { detectCompactions } from './compactions.ts'
import type { CompactionEvent } from './compactions.ts'
import type { CacheBreak } from './cache-breaks.ts'
import { evaluateBudget, evaluateDailyBudget, isCnyNative } from './budget.ts'
import type { AdviceBudget, AdviceDailyBudget, DailyBudget, DailySpend, SessionBudget } from './budget.ts'
import { addUsdToolFee, medianSampleToolFeeUsd, sessionSearchFeeSummary, type SearchFeeSummary } from './search-fees.ts'
import { isTokenerOffPeak, TOKENER_OFFPEAK_VALID_THROUGH } from './tokener-pricing.ts'

export const ADVICE_ROUTE = '/dsh-balance/api/advice'
/** Number of recent priced requests used to form the next-turn token shape. */
export const ADVICE_SAMPLE_LIMIT = 8
/** Assumed summary length written by a `/compact` request (output tokens), capped at a quarter of the history. */
export const COMPACT_SUMMARY_TOKENS = 4000

/** Official models offered as alternatives when that provider is configured. Tokener is session/current only. */
const ADVICE_CATALOG_MODELS: Readonly<Record<string, readonly string[]>> = {
  deepseek: ['deepseek-flash', 'deepseek-v4-pro'],
  stepfun: ['step-5', 'step-5-preview', 'step-3.7-flash', 'step-3.5-flash', 'step-3.5-flash-2603', 'step-1o-turbo-vision'],
  tokener: [],
}

export { medianTokens, medianTokenShape }
export type { AdviceBacktest, AdviceBudget, AdviceDailyBudget }
export type { CacheBreak, CacheBreakCause } from './cache-breaks.ts'
export type { CompactionEvent, CompactionStatus } from './compactions.ts'

export type AdvicePeriod = 'peak' | 'off-peak' | 'standard'
export type AdviceCaveat =
  | 'estimate-not-a-bill'
  | 'shape-may-differ'
  | 'stepfun-grandfathering'
  | 'tokener-snapshot'
  | 'no-priced-sample'
  | 'unpriced-omitted'
  | 'holiday-calendar-stale'
  | 'compact-assumptions'
  | 'search-provider-assumed'
  | 'search-fees-omitted-on-compact-fresh'

export type AdviceStep = 'now' | 'after-change' | 'fresh' | 'compact'

export interface AdviceEstimate {
  kind: 'now' | 'after-change' | 'fresh' | 'compact' | 'alternative'
  provider: string
  model: string
  at: string
  period: AdvicePeriod
  pricingVersion: string
  costUsd: number | null
  costCny?: number
  combinedCny: number | null
  /** Median per-turn Search/Fetch fee included in this estimate (now / after-change / alternatives), when any. Tool fees have no peak multiplier. */
  toolFeeUsd?: number
}

export interface AdviceCoverage {
  requests: number
  pricedRequests: number
  freeRequests: number
  unpricedRequests: number
  status: 'empty' | 'priced' | 'free' | 'partial' | 'unpriced'
  catalog: { provider: string; pricingVersion: string }[]
}

export interface AdviceSuccess {
  ok: true
  estimateOnly: true
  sessionId: string
  fetchedAt: string
  currentPeriod: AdvicePeriod
  nextChangeAt: string | null
  sampleSize: number
  sampleLimit: number
  tokenShape: BillingUsage | null
  current?: { provider: string; model: string }
  now?: AdviceEstimate
  afterChange?: AdviceEstimate
  fresh?: AdviceEstimate
  /** `/compact` now: summarizer request plus the next turn on the compacted context. */
  compact?: AdviceEstimate
  /** Cheapest next step for the current model among now / after-change / fresh / compact; omitted when fewer than two steps are comparable or all tie. */
  cheapest?: AdviceStep
  /** True when `cheapest` compared CNY token costs and left out an unconverted USD Search/Fetch fee (no `usdToCny`). */
  cheapestExcludesToolFee?: boolean
  alternatives: AdviceEstimate[]
  /** Newest-first turns where the cache-hit share collapsed; empty when none. */
  cacheBreaks: CacheBreak[]
  /** Newest-first compactions seen in the session log with their payback; empty when none. */
  compactions: CompactionEvent[]
  /** How well the median-shape estimate predicted the session's past turns; omitted with too little history. */
  backtest?: AdviceBacktest
  /** Soft session-budget status; omitted when no `sessionBudget` is configured. Advice only. */
  budget?: AdviceBudget
  /** Soft daily-budget status across all sessions; omitted when no `dailyBudget` is configured. Advice only. */
  dailyBudget?: AdviceDailyBudget
  cacheSavings?: { costUsd: number | null; costCny?: number; combinedCny: number | null }
  /** Session Search/Fetch activity; omitted when the session has no such calls, or on older cached advice. */
  searchFees?: SearchFeeSummary
  /** Median per-turn billed Search/Fetch fee from the priced sample; included in now / after-change and alternatives. */
  typicalToolFeeUsd?: number
  /** USD→CNY rate applied to this advice (combined CNY amounts and budget conversion), when one was used. */
  usdToCny?: number
  /** `config`: the plugin's `usdToCny` setting (always wins); `request`: a browser display rate sent with this request. */
  usdToCnySource?: 'config' | 'request'
  coverage: AdviceCoverage
  caveats: AdviceCaveat[]
}

export type AdviceApiResponse = AdviceSuccess | UsageFailure

export interface AdviceInput {
  sessionId: string
  records: readonly UsageRequestRecord[]
  current?: { provider: string; model: string }
  /** Extra provider/model pairs to compare when they can be priced. */
  compare?: readonly { provider: string; model: string }[]
  /** Official providers treated as configured in this Harness. */
  configuredProviders?: readonly string[]
  pricingOverrides?: readonly BillingPrice[]
  usdToCny?: number
  /** Whether `usdToCny` came from plugin config or a per-request browser display rate. Defaults to `config`. */
  usdToCnySource?: 'config' | 'request'
  /** Soft per-session budget to report against. */
  sessionBudget?: SessionBudget
  /** Soft daily budget across sessions. */
  dailyBudget?: DailyBudget
  /** Today's records across all sessions, loaded only when `dailyBudget` is configured. */
  dailySpend?: DailySpend
  at?: Date
  sampleLimit?: number
}

/**
 * One comparable cost per current-model step, or undefined when the steps are
 * in different native currencies and no fixed rate combines them.
 * Preference: `combinedCny` when every step has it; else `costCny` when every
 * step is CNY-native; else `costUsd` when every step is USD-native.
 */
function comparableCosts(all: readonly AdviceEstimate[]): { basis: CheapestBasis; costs: number[] } | undefined {
  if (all.every(entry => entry.combinedCny !== null)) return { basis: 'combined-cny', costs: all.map(entry => entry.combinedCny!) }
  if (all.every(entry => isCnyNative(entry))) return { basis: 'cny', costs: all.map(entry => entry.costCny!) }
  if (all.every(entry => !isCnyNative(entry) && entry.costUsd !== null)) return { basis: 'usd', costs: all.map(entry => entry.costUsd!) }
  return undefined
}

/** Currency the cheapest-step comparison used. `cny` leaves out unconverted USD Search/Fetch fees. */
export type CheapestBasis = 'combined-cny' | 'cny' | 'usd'

export interface CheapestResult {
  step: AdviceStep
  basis: CheapestBasis
  /** True when the comparison used CNY token costs and left out an unconverted USD Search/Fetch fee. */
  excludesToolFee: boolean
}

/**
 * Cheapest of the current-model steps with the basis used; earlier steps win
 * ties, and an all-equal or incomparable set has no winner.
 */
export function cheapestStepResult(steps: readonly [AdviceStep, AdviceEstimate | undefined][]): CheapestResult | undefined {
  const present = steps.filter((entry): entry is [AdviceStep, AdviceEstimate] => entry[1] !== undefined)
  if (present.length < 2) return undefined
  const comparable = comparableCosts(present.map(entry => entry[1]))
  if (comparable === undefined) return undefined
  const costs = present.map(([step], index) => [step, comparable.costs[index]!] as const)
  const values = costs.map(([, cost]) => cost)
  const min = Math.min(...values)
  if (values.every(value => value === min)) return undefined
  const step = costs.find(([, cost]) => cost === min)?.[0]
  if (step === undefined) return undefined
  const excludesToolFee = comparable.basis === 'cny' && present.some(([, item]) => (item.costUsd ?? 0) > 0)
  return { step, basis: comparable.basis, excludesToolFee }
}

/** Cheapest of the current-model steps; earlier steps win ties, and an all-equal set has no winner. */
export function cheapestStep(steps: readonly [AdviceStep, AdviceEstimate | undefined][]): AdviceStep | undefined {
  return cheapestStepResult(steps)?.step
}

function roundMoney(value: number): number {
  return Math.round(value * 1_000_000_000_000) / 1_000_000_000_000
}

function combinedCny(costUsd: number | null, costCny: number | undefined, usdToCny: number | undefined): number | null {
  if (usdToCny === undefined) return null
  return roundMoney((costCny ?? 0) + (costUsd ?? 0) * usdToCny)
}

function hasTokenerOffPeak(price: BillingPrice | undefined): boolean {
  return price !== undefined && price.currency !== 'CNY' && price.offPeakRates !== undefined
}

function periodFor(provider: string, model: string, at: Date, overrides: readonly BillingPrice[] = []): AdvicePeriod {
  const providerId = findBalanceProvider(provider)?.id
  if (providerId === 'deepseek') {
    if (at.getTime() < PEAK_EFFECTIVE_FROM) return 'standard'
    return isPeakHour(at) ? 'peak' : 'off-peak'
  }
  if (providerId === 'tokener') {
    const price = resolveBillingPrice(provider, model, at.getTime(), overrides)
    if (!hasTokenerOffPeak(price)) return 'standard'
    return isTokenerOffPeak(at) ? 'off-peak' : 'peak'
  }
  return 'standard'
}

function nextChangeFor(provider: string, model: string, at: Date, overrides: readonly BillingPrice[] = []): Date | undefined {
  const period = periodFor(provider, model, at, overrides)
  if (period === 'standard') return undefined
  const providerId = findBalanceProvider(provider)?.id
  if (providerId === 'tokener') {
    const next = nextPeriodChange(at)
    if (beijingDateKey(next) > TOKENER_OFFPEAK_VALID_THROUGH) {
      if (period !== 'off-peak') return undefined
      // Official pages: after validThrough, peak prices apply. 16:00Z is 00:00 the next Beijing day.
      return new Date(`${TOKENER_OFFPEAK_VALID_THROUGH}T16:00:00Z`)
    }
    return next
  }
  return nextPeriodChange(at)
}

/** Most recent priced requests, oldest first, capped at `limit`. */
export function recentPricedRequests(records: readonly UsageRequestRecord[], limit: number): UsageRequestRecord[] {
  return records
    .filter(record => record.billingStatus === 'priced')
    .sort((left, right) => compareTime(left.time, right.time) || left.seq - right.seq)
    .slice(-Math.max(limit, 0))
}

/**
 * Token usage of the `/compact` summarizer request: it reads the whole history
 * (cached part stays a cache hit) and writes a bounded summary.
 */
export function compactSummarizerUsage(shape: BillingUsage, summaryTokens = COMPACT_SUMMARY_TOKENS): BillingUsage {
  const history = shape.inputTokens + shape.cacheReadTokens
  return {
    inputTokens: shape.inputTokens,
    outputTokens: Math.min(summaryTokens, Math.floor(history / 4)),
    cacheReadTokens: shape.cacheReadTokens,
    cacheWriteTokens: 0,
  }
}

/**
 * Token usage of the first turn after compaction: the system prefix (smallest
 * cache hit seen in the session) still hits; the summary and the new input miss.
 */
export function postCompactUsage(shape: BillingUsage, prefixTokens: number, summaryTokens: number): BillingUsage {
  return {
    inputTokens: shape.inputTokens + summaryTokens,
    outputTokens: shape.outputTokens,
    cacheReadTokens: Math.min(prefixTokens, shape.cacheReadTokens),
    cacheWriteTokens: shape.cacheWriteTokens,
  }
}

function addEstimates(left: AdviceEstimate, right: AdviceEstimate): AdviceEstimate {
  const usd = left.costUsd === null && right.costUsd === null ? null : roundMoney((left.costUsd ?? 0) + (right.costUsd ?? 0))
  const cny = left.costCny === undefined && right.costCny === undefined ? undefined : roundMoney((left.costCny ?? 0) + (right.costCny ?? 0))
  const combined = left.combinedCny === null || right.combinedCny === null ? null : roundMoney(left.combinedCny + right.combinedCny)
  return { ...left, kind: 'compact', costUsd: usd, ...(cny === undefined ? {} : { costCny: cny }), combinedCny: combined }
}

/** Treat previously cached input as a cache miss, keeping output and cache-write buckets. */
export function freshSessionUsage(usage: BillingUsage): BillingUsage {
  return {
    inputTokens: usage.inputTokens + usage.cacheReadTokens,
    outputTokens: usage.outputTokens,
    cacheReadTokens: 0,
    cacheWriteTokens: usage.cacheWriteTokens,
  }
}

function providerModel(record: { provider: string | null; model: string | null }): { provider: string; model: string } | undefined {
  if (record.provider === null || record.model === null) return undefined
  const provider = findBalanceProvider(record.provider)?.id ?? record.provider
  return { provider, model: record.model }
}

function resolveCurrent(records: readonly UsageRequestRecord[], current: { provider: string; model: string } | undefined): { provider: string; model: string } | undefined {
  if (current !== undefined) {
    const provider = findBalanceProvider(current.provider)?.id ?? current.provider
    if (current.model.trim().length > 0) return { provider, model: current.model }
  }
  const priced = recentPricedRequests(records, Number.POSITIVE_INFINITY)
  for (let index = priced.length - 1; index >= 0; index -= 1) {
    const value = providerModel(priced[index]!)
    if (value !== undefined) return value
  }
  for (let index = records.length - 1; index >= 0; index -= 1) {
    const value = providerModel(records[index]!)
    if (value !== undefined) return value
  }
  return undefined
}

function money(cost: number, price: BillingPrice, usdToCny: number | undefined): Pick<AdviceEstimate, 'costUsd' | 'costCny' | 'combinedCny'> {
  if (price.currency === 'CNY') return { costUsd: null, costCny: cost, combinedCny: combinedCny(null, cost, usdToCny) }
  return { costUsd: cost, combinedCny: combinedCny(cost, undefined, usdToCny) }
}

function estimate(
  kind: AdviceEstimate['kind'],
  provider: string,
  model: string,
  usage: BillingUsage,
  at: Date,
  overrides: readonly BillingPrice[],
  usdToCny: number | undefined,
): AdviceEstimate | undefined {
  const price = resolveBillingPrice(provider, model, at.getTime(), overrides)
  if (price === undefined) return undefined
  const providerId = findBalanceProvider(provider)?.id ?? provider
  if (providerId === 'tokener' && usage.cacheWriteTokens > 0) return undefined
  // Match usage billing: Tokener models with an unpublished cache-read rate stay unpriced.
  if (providerId === 'tokener' && price.currency !== 'CNY' && price.unpublishedCacheRead && usage.cacheReadTokens > 0) return undefined
  const cost = calculateRequestCost(usage, price, at.getTime())
  return {
    kind,
    provider: providerId,
    model,
    at: at.toISOString(),
    period: periodFor(providerId, model, at, overrides),
    pricingVersion: price.pricingVersion,
    ...money(cost, price, usdToCny),
  }
}

function sameTarget(left: { provider: string; model: string }, right: { provider: string; model: string }): boolean {
  const leftId = findBalanceProvider(left.provider)?.id ?? left.provider
  const rightId = findBalanceProvider(right.provider)?.id ?? right.provider
  return leftId === rightId && left.model === right.model
}

function priceIdentity(estimate: AdviceEstimate): string {
  return JSON.stringify([
    estimate.provider,
    estimate.pricingVersion,
    estimate.costUsd,
    estimate.costCny ?? null,
  ])
}

function coverageStatus(priced: number, unpriced: number, requests: number): AdviceCoverage['status'] {
  if (requests === 0) return 'empty'
  if (unpriced === 0) return priced === 0 ? 'free' : 'priced'
  if (priced === 0) return 'unpriced'
  return 'partial'
}

function savings(now: AdviceEstimate, fresh: AdviceEstimate): NonNullable<AdviceSuccess['cacheSavings']> {
  const usd = now.costUsd !== null && fresh.costUsd !== null ? roundMoney(fresh.costUsd - now.costUsd) : null
  const cny = now.costCny !== undefined && fresh.costCny !== undefined ? roundMoney(fresh.costCny - now.costCny) : undefined
  const combined = now.combinedCny !== null && fresh.combinedCny !== null ? roundMoney(fresh.combinedCny - now.combinedCny) : null
  return { costUsd: usd, ...(cny === undefined ? {} : { costCny: cny }), combinedCny: combined }
}

/** Build a next-turn estimate from already-folded session records. Reuses billing prices as-is. */
export function buildAdvice(input: AdviceInput): AdviceSuccess {
  const at = input.at ?? new Date()
  const sampleLimit = input.sampleLimit ?? ADVICE_SAMPLE_LIMIT
  const overrides = input.pricingOverrides ?? []
  const usdToCny = input.usdToCny
  const sample = recentPricedRequests(input.records, sampleLimit)
  const tokenShape = medianTokenShape(sample)
  const current = resolveCurrent(input.records, input.current)
  const configured = new Set(
    (input.configuredProviders ?? []).map(id => findBalanceProvider(id)?.id ?? id),
  )
  for (const record of input.records) {
    const provider = record.provider === null ? undefined : findBalanceProvider(record.provider)?.id
    if (provider !== undefined) configured.add(provider)
  }
  if (current !== undefined) configured.add(findBalanceProvider(current.provider)?.id ?? current.provider)

  const now = current !== undefined && tokenShape !== undefined
    ? estimate('now', current.provider, current.model, tokenShape, at, overrides, usdToCny)
    : undefined
  const nextChange = current === undefined ? undefined : nextChangeFor(current.provider, current.model, at, overrides)
  const afterChange = current !== undefined && tokenShape !== undefined && nextChange !== undefined
    ? estimate('after-change', current.provider, current.model, tokenShape, nextChange, overrides, usdToCny)
    : undefined
  const fresh = current !== undefined && tokenShape !== undefined
    ? estimate('fresh', current.provider, current.model, freshSessionUsage(tokenShape), at, overrides, usdToCny)
    : undefined

  let compact: AdviceEstimate | undefined
  if (current !== undefined && tokenShape !== undefined && tokenShape.inputTokens + tokenShape.cacheReadTokens > 0) {
    const prefixes = input.records.filter(record => record.billingStatus === 'priced' && record.cacheReadTokens > 0).map(record => record.cacheReadTokens)
    const prefix = prefixes.length === 0 ? 0 : Math.min(...prefixes)
    const summarizer = compactSummarizerUsage(tokenShape)
    const summarizerCost = estimate('compact', current.provider, current.model, summarizer, at, overrides, usdToCny)
    const after = estimate('compact', current.provider, current.model, postCompactUsage(tokenShape, prefix, summarizer.outputTokens), at, overrides, usdToCny)
    if (summarizerCost !== undefined && after !== undefined) compact = addEstimates(summarizerCost, after)
  }

  const candidates: { provider: string; model: string }[] = []
  const push = (value: { provider: string; model: string }) => {
    const provider = findBalanceProvider(value.provider)?.id ?? value.provider
    const model = value.model
    if (model.trim().length === 0) return
    if (current !== undefined && sameTarget({ provider, model }, current)) return
    if (candidates.some(item => sameTarget(item, { provider, model }))) return
    candidates.push({ provider, model })
  }
  for (const record of input.records) {
    const value = providerModel(record)
    if (value !== undefined) push(value)
  }
  for (const value of input.compare ?? []) push(value)
  for (const provider of configured) {
    for (const model of ADVICE_CATALOG_MODELS[provider] ?? []) push({ provider, model })
  }

  const alternatives: AdviceEstimate[] = []
  const seen = new Set<string>()
  if (tokenShape !== undefined) {
    for (const candidate of candidates) {
      const value = estimate('alternative', candidate.provider, candidate.model, tokenShape, at, overrides, usdToCny)
      if (value === undefined) continue
      const identity = priceIdentity(value)
      if (now !== undefined && priceIdentity({ ...value, provider: now.provider }) === priceIdentity(now) && value.provider === now.provider) continue
      if (seen.has(identity)) continue
      seen.add(identity)
      alternatives.push(value)
    }
  }

  const typicalToolFeeUsd = medianSampleToolFeeUsd(sample)
  const searchFees = sessionSearchFeeSummary(input.records)
  const withToolFee = (estimate: AdviceEstimate | undefined): AdviceEstimate | undefined => {
    if (estimate === undefined || typicalToolFeeUsd === undefined || typicalToolFeeUsd <= 0) return estimate
    return { ...addUsdToolFee(estimate, typicalToolFeeUsd, usdToCny), toolFeeUsd: typicalToolFeeUsd }
  }
  // Tool fees have no peak multiplier. compact / fresh omit them: those steps do not
  // imply another Search or Fetch call, and inventing one would overstate the cost.
  // Alternatives are the next continue-turn on another model (same token shape as now),
  // so they carry the same typical per-turn tool fee and compare like for like with now.
  const nowPriced = withToolFee(now)
  const afterPriced = withToolFee(afterChange)
  const alternativesPriced = alternatives.map(item => withToolFee(item)!)

  const pricedRequests = input.records.filter(record => record.billingStatus === 'priced').length
  const freeRequests = input.records.filter(record => record.billingStatus === 'free').length
  const unpricedRequests = input.records.filter(record => record.billingStatus === 'unpriced').length
  const estimates = [nowPriced, afterPriced, fresh, compact, ...alternativesPriced]
  const usedStep5Standard = estimates.some(item =>
    item?.provider === 'stepfun' && (item.model === 'step-5-preview' || item.model === 'step-5') && item.pricingVersion !== 'stepfun-reference-2026-09-30')
  const usedTokener = estimates.some(item => item?.provider === 'tokener')
  const omittedCurrent = current !== undefined && tokenShape !== undefined && now === undefined
  const omittedAlternatives = tokenShape !== undefined && candidates.some(candidate =>
    estimate('alternative', candidate.provider, candidate.model, tokenShape, at, overrides, usdToCny) === undefined)
  const omittedUnpriced = omittedCurrent || omittedAlternatives

  const caveats: AdviceCaveat[] = ['estimate-not-a-bill']
  if (sample.length > 0) caveats.push('shape-may-differ')
  else caveats.push('no-priced-sample')
  if (usedStep5Standard) caveats.push('stepfun-grandfathering')
  if (usedTokener) caveats.push('tokener-snapshot')
  if (omittedUnpriced) caveats.push('unpriced-omitted')
  if (compact !== undefined) caveats.push('compact-assumptions')
  if (isBeyondHolidayCalendar(at)) caveats.push('holiday-calendar-stale')
  if (searchFees?.assumedDefault && current !== undefined && (findBalanceProvider(current.provider)?.id ?? current.provider) === 'deepseek') caveats.push('search-provider-assumed')
  if (searchFees !== undefined && searchFees.totalCalls > 0) caveats.push('search-fees-omitted-on-compact-fresh')

  const backtest = backtestAdvice(input.records, overrides, sampleLimit)
  const budget = input.sessionBudget === undefined ? undefined
    : evaluateBudget(input.sessionBudget, input.records, [['now', nowPriced], ['after-change', afterPriced], ['fresh', fresh], ['compact', compact]], usdToCny)
  const dailyBudget = input.dailyBudget === undefined || input.dailySpend === undefined ? undefined
    : evaluateDailyBudget(input.dailyBudget, input.dailySpend, [['now', nowPriced], ['after-change', afterPriced], ['fresh', fresh], ['compact', compact]], usdToCny)
  const cheapestResult = cheapestStepResult([['now', nowPriced], ['after-change', afterPriced], ['fresh', fresh], ['compact', compact]])
  const cheapest = cheapestResult?.step

  // Catalog versions are collected from estimates actually shown, not unused tables.
  const catalogEntries = [...new Map(
    [nowPriced, afterPriced, fresh, compact, ...alternativesPriced]
      .filter((item): item is AdviceEstimate => item !== undefined)
      .map(item => [`${item.provider}:${item.pricingVersion}`, { provider: item.provider, pricingVersion: item.pricingVersion }]),
  ).values()]

  return {
    ok: true,
    estimateOnly: true,
    sessionId: input.sessionId,
    fetchedAt: at.toISOString(),
    currentPeriod: current === undefined ? (at.getTime() >= PEAK_EFFECTIVE_FROM && isPeakHour(at) ? 'peak' : at.getTime() >= PEAK_EFFECTIVE_FROM ? 'off-peak' : 'standard') : periodFor(current.provider, current.model, at, overrides),
    nextChangeAt: nextChange?.toISOString() ?? null,
    sampleSize: sample.length,
    sampleLimit,
    tokenShape: tokenShape ?? null,
    ...(current === undefined ? {} : { current }),
    ...(nowPriced === undefined ? {} : { now: nowPriced }),
    ...(afterPriced === undefined ? {} : { afterChange: afterPriced }),
    ...(fresh === undefined ? {} : { fresh }),
    ...(compact === undefined ? {} : { compact }),
    ...(cheapest === undefined ? {} : { cheapest }),
    ...(cheapestResult?.excludesToolFee === true ? { cheapestExcludesToolFee: true } : {}),
    alternatives: alternativesPriced,
    cacheBreaks: detectCacheBreaks(input.records, overrides),
    compactions: detectCompactions(input.records, overrides),
    ...(backtest === undefined ? {} : { backtest }),
    ...(budget === undefined ? {} : { budget }),
    ...(dailyBudget === undefined ? {} : { dailyBudget }),
    ...(now !== undefined && fresh !== undefined ? { cacheSavings: savings(now, fresh) } : {}),
    ...(searchFees === undefined ? {} : { searchFees }),
    ...(typicalToolFeeUsd === undefined ? {} : { typicalToolFeeUsd }),
    ...(usdToCny === undefined ? {} : { usdToCny, usdToCnySource: input.usdToCnySource ?? 'config' }),
    coverage: {
      requests: input.records.length,
      pricedRequests,
      freeRequests,
      unpricedRequests,
      status: coverageStatus(pricedRequests, unpricedRequests, input.records.length),
      catalog: catalogEntries,
    },
    caveats,
  }
}
