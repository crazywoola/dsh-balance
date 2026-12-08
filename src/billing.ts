import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { findBalanceProvider } from './providers.ts'
import { compareTime } from './time-order.ts'
import { FLASH_CURRENT_EFFECTIVE_FROM, isPeakHour, PEAK_EFFECTIVE_FROM } from './pricing.ts'
import { attachSearchFeesToRecords, extractSearchFees, mergeSearchFeeSummaries, type SearchFeeSummary } from './search-fees.ts'

export type { SearchFeeCall, SearchFeeReason, SearchFeeStatus, SearchFeeSummary, WebToolKind } from './search-fees.ts'
export { SEARCH_FETCH_CNY_PER_THOUSAND, SEARCH_FETCH_USD_PER_CALL, SEARCH_FETCH_USD_PER_THOUSAND } from './search-fees.ts'
import {
  TOKENER_ARCHIVED_EFFECTIVE_FROM,
  TOKENER_ARCHIVED_PRICES,
  TOKENER_ARCHIVED_PRICING_VERSION,
  TOKENER_RETIRED_PRICES,
  TOKENER_RETIRED_PRICING_VERSION,
  TOKENER_CURRENT_EFFECTIVE_FROM,
  TOKENER_CURRENT_PRICES,
  TOKENER_LEGACY_PRICES,
  TOKENER_LEGACY_PRICING_VERSION,
  TOKENER_PRICING_VERSION,
  TOKENER_REPRICED_MODELS,
  selectTokenerRates,
  type TokenerModelQuote,
} from './tokener-pricing.ts'

export const USAGE_ROUTE = '/dsh-balance/api/usage'
/** Current official DeepSeek Flash schedule, effective 2026-09-10 04:00 UTC. */
export const BILLING_PRICING_VERSION = 'deepseek-flash-2026-09-10'
const DEEPSEEK_V4_PRICING_VERSION = 'deepseek-v4-2026-08-17'
const STEPFUN_PRICING_VERSION_2026_09_30 = 'stepfun-reference-2026-09-30'
/** Catalog re-verified against official StepFun pricing on 2026-11-10. */
const STEPFUN_PRICING_VERSION = 'stepfun-reference-2026-11-10'
/** Standard step-5-preview cache-hit price change, 2026-10-14 00:30 Beijing time. */
const STEPFUN_STEP5_STANDARD_HIT_FROM = Date.parse('2026-10-14T00:30:00+08:00')
const TOKENS_PER_MILLION = 1_000_000

interface BillingPriceIdentity {
  provider: string
  model: string
  effectiveFrom: string
  pricingVersion: string
}

interface PriceRates {
  cacheHitUsdPerMillion: number
  cacheMissUsdPerMillion: number
  outputUsdPerMillion: number
}

interface UsdBillingPrice extends PriceRates {
  currency?: 'USD'
  contextPriceTiers?: TokenerModelQuote['contextPriceTiers']
  offPeakRates?: TokenerModelQuote['offPeakRates']
  unpublishedCacheRead?: true
}

interface CnyBillingPrice {
  currency: 'CNY'
  cacheHitCnyPerMillion: number
  cacheMissCnyPerMillion: number
  outputCnyPerMillion: number
}

export type BillingPrice = BillingPriceIdentity & (UsdBillingPrice | CnyBillingPrice)

const FLASH_MODEL_IDS = ['deepseek-flash', 'deepseek-v4-flash', 'deepseek-v4-flash-vision-exp'] as const

/** Historical V4 Flash rates from 2026-08-17; current official site no longer lists these figures. */
const V4_FLASH_RATES: PriceRates = { cacheHitUsdPerMillion: 0.007, cacheMissUsdPerMillion: 0.22, outputUsdPerMillion: 0.66 }
/** Current official Flash off-peak rates, verified 2026-11-10. Peak is 2x. */
const CURRENT_FLASH_RATES: PriceRates = { cacheHitUsdPerMillion: 0.003, cacheMissUsdPerMillion: 0.15, outputUsdPerMillion: 0.60 }
const V4_PRO_RATES: PriceRates = { cacheHitUsdPerMillion: 0.022, cacheMissUsdPerMillion: 0.66, outputUsdPerMillion: 1.98 }

const LEGACY_PRICES: Record<string, PriceRates> = {
  'deepseek-chat': { cacheHitUsdPerMillion: 0.07, cacheMissUsdPerMillion: 0.27, outputUsdPerMillion: 1.10 },
  'deepseek-reasoner': { cacheHitUsdPerMillion: 0.14, cacheMissUsdPerMillion: 0.55, outputUsdPerMillion: 2.19 },
}

type StepFunRates = { cacheHitCnyPerMillion: number; cacheMissCnyPerMillion: number; outputCnyPerMillion: number }

/** Standard mainland API rates first verified on 2026-09-30.
 * Unchanged flash models were re-checked against official pricing on 2026-11-10.
 * These are reference estimates; account discounts and grandfathered rates are not known.
 */
const STEPFUN_PRICES: Record<string, StepFunRates> = {
  'step-5-preview': { cacheHitCnyPerMillion: 0.35, cacheMissCnyPerMillion: 7, outputCnyPerMillion: 20 },
  'step-3.7-flash': { cacheHitCnyPerMillion: 0.27, cacheMissCnyPerMillion: 1.35, outputCnyPerMillion: 8.1 },
  'step-3.5-flash': { cacheHitCnyPerMillion: 0.14, cacheMissCnyPerMillion: 0.7, outputCnyPerMillion: 2.1 },
  'step-3.5-flash-2603': { cacheHitCnyPerMillion: 0.14, cacheMissCnyPerMillion: 0.7, outputCnyPerMillion: 2.1 },
}

const STEPFUN_CURRENT_PRICES: readonly (StepFunRates & { model: string; effectiveFrom: number; pricingVersion: string })[] = [
  {
    model: 'step-5-preview',
    effectiveFrom: STEPFUN_STEP5_STANDARD_HIT_FROM,
    pricingVersion: STEPFUN_PRICING_VERSION,
    cacheHitCnyPerMillion: 0.70,
    cacheMissCnyPerMillion: 7,
    outputCnyPerMillion: 20,
  },
  {
    // Official text pricing (checked 2026-12-02) lists step-5 at the same standard rates as step-5-preview.
    model: 'step-5',
    effectiveFrom: STEPFUN_STEP5_STANDARD_HIT_FROM,
    pricingVersion: STEPFUN_PRICING_VERSION,
    cacheHitCnyPerMillion: 0.70,
    cacheMissCnyPerMillion: 7,
    outputCnyPerMillion: 20,
  },
  {
    model: 'step-1o-turbo-vision',
    effectiveFrom: 0,
    pricingVersion: STEPFUN_PRICING_VERSION,
    cacheHitCnyPerMillion: 0.5,
    cacheMissCnyPerMillion: 2.5,
    outputCnyPerMillion: 8,
  },
]

export const BILLING_PRICES: readonly BillingPrice[] = [
  ...Object.entries(LEGACY_PRICES).map(([model, rates]) => ({
    provider: 'deepseek',
    model,
    effectiveFrom: new Date(0).toISOString(),
    pricingVersion: 'deepseek-legacy',
    ...rates,
  })),
  ...FLASH_MODEL_IDS.map(model => ({
    provider: 'deepseek',
    model,
    effectiveFrom: new Date(PEAK_EFFECTIVE_FROM).toISOString(),
    pricingVersion: DEEPSEEK_V4_PRICING_VERSION,
    ...V4_FLASH_RATES,
  })),
  ...FLASH_MODEL_IDS.map(model => ({
    provider: 'deepseek',
    model,
    effectiveFrom: new Date(FLASH_CURRENT_EFFECTIVE_FROM).toISOString(),
    pricingVersion: BILLING_PRICING_VERSION,
    ...CURRENT_FLASH_RATES,
  })),
  {
    provider: 'deepseek',
    model: 'deepseek-v4-pro',
    effectiveFrom: new Date(PEAK_EFFECTIVE_FROM).toISOString(),
    pricingVersion: DEEPSEEK_V4_PRICING_VERSION,
    ...V4_PRO_RATES,
  },
  ...Object.entries(STEPFUN_PRICES).map(([model, rates]) => ({
    provider: 'stepfun', model, currency: 'CNY' as const,
    effectiveFrom: new Date(0).toISOString(), pricingVersion: STEPFUN_PRICING_VERSION_2026_09_30, ...rates,
  })),
  ...STEPFUN_CURRENT_PRICES.map(({ model, effectiveFrom, pricingVersion, ...rates }) => ({
    provider: 'stepfun', model, currency: 'CNY' as const,
    effectiveFrom: new Date(effectiveFrom).toISOString(), pricingVersion, ...rates,
  })),
  ...tokenerBillingPrices(),
]

function tokenerUsdPrice(
  model: string,
  quote: TokenerModelQuote,
  effectiveFrom: string,
  pricingVersion: string,
): BillingPrice {
  return {
    provider: 'tokener',
    model,
    effectiveFrom,
    pricingVersion,
    ...quote.rates,
    ...(quote.contextPriceTiers === undefined ? {} : { contextPriceTiers: quote.contextPriceTiers }),
    ...(quote.offPeakRates === undefined ? {} : { offPeakRates: quote.offPeakRates }),
    ...(quote.unpublishedCacheRead === undefined ? {} : { unpublishedCacheRead: true }),
  }
}

/** Historical 2026-11-03 snapshot plus the 2026-11-28 public catalog, with dated rows for repriced models. */
function tokenerBillingPrices(): BillingPrice[] {
  const epoch = new Date(0).toISOString()
  const currentFrom = new Date(TOKENER_CURRENT_EFFECTIVE_FROM).toISOString()
  const rows: BillingPrice[] = []
  for (const [model, [input, cacheRead, output]] of Object.entries(TOKENER_LEGACY_PRICES)) {
    if (model in TOKENER_CURRENT_PRICES && !TOKENER_REPRICED_MODELS.has(model)) continue
    rows.push({
      provider: 'tokener',
      model,
      effectiveFrom: epoch,
      pricingVersion: TOKENER_LEGACY_PRICING_VERSION,
      cacheMissUsdPerMillion: input,
      cacheHitUsdPerMillion: cacheRead,
      outputUsdPerMillion: output,
    })
  }
  for (const [model, quote] of Object.entries(TOKENER_ARCHIVED_PRICES)) {
    if (model in TOKENER_CURRENT_PRICES) continue
    rows.push(tokenerUsdPrice(model, quote, new Date(TOKENER_ARCHIVED_EFFECTIVE_FROM).toISOString(), TOKENER_ARCHIVED_PRICING_VERSION))
  }
  for (const [model, quote] of Object.entries(TOKENER_RETIRED_PRICES)) {
    if (model in TOKENER_CURRENT_PRICES) continue
    rows.push(tokenerUsdPrice(model, quote, epoch, TOKENER_RETIRED_PRICING_VERSION))
  }
  for (const [model, quote] of Object.entries(TOKENER_CURRENT_PRICES)) {
    const effectiveFrom = TOKENER_REPRICED_MODELS.has(model) ? currentFrom : epoch
    rows.push(tokenerUsdPrice(model, quote, effectiveFrom, TOKENER_PRICING_VERSION))
  }
  return rows
}

/** One user-configured price row; a complete USD or CNY triple is required. */
export interface PricingOverrideInput {
  provider: string
  model: string
  effectiveFrom?: string
  cacheHitUsdPerMillion?: number
  cacheMissUsdPerMillion?: number
  outputUsdPerMillion?: number
  cacheHitCnyPerMillion?: number
  cacheMissCnyPerMillion?: number
  outputCnyPerMillion?: number
}

/** Validate configured overrides once at startup; invalid rows refuse to load. */
export function normalizePricingOverrides(value: readonly PricingOverrideInput[] | undefined): BillingPrice[] {
  return (value ?? []).map(override => {
    const providerId = findBalanceProvider(override.provider)?.id
    if (providerId === undefined) throw new Error(`dsh-balance: pricingOverrides 使用了未知提供方 ${override.provider}`)
    if (override.model.trim().length === 0) throw new Error('dsh-balance: pricingOverrides 缺少模型 ID')
    const parsedFrom = override.effectiveFrom === undefined ? 0 : Date.parse(override.effectiveFrom)
    if (!Number.isFinite(parsedFrom)) {
      throw new Error(`dsh-balance: pricingOverrides 的 effectiveFrom 不是有效时间：${override.effectiveFrom}`)
    }
    const effectiveFrom = new Date(parsedFrom).toISOString()
    const usd = [override.cacheHitUsdPerMillion, override.cacheMissUsdPerMillion, override.outputUsdPerMillion]
    const cny = [override.cacheHitCnyPerMillion, override.cacheMissCnyPerMillion, override.outputCnyPerMillion]
    if (usd.every(rate => rate !== undefined) && cny.every(rate => rate === undefined)) {
      return {
        provider: providerId,
        model: override.model,
        effectiveFrom,
        pricingVersion: 'pricing-override',
        cacheHitUsdPerMillion: usd[0]!,
        cacheMissUsdPerMillion: usd[1]!,
        outputUsdPerMillion: usd[2]!,
      }
    }
    if (cny.every(rate => rate !== undefined) && usd.every(rate => rate === undefined)) {
      return {
        provider: providerId,
        model: override.model,
        effectiveFrom,
        pricingVersion: 'pricing-override',
        currency: 'CNY' as const,
        cacheHitCnyPerMillion: cny[0]!,
        cacheMissCnyPerMillion: cny[1]!,
        outputCnyPerMillion: cny[2]!,
      }
    }
    throw new Error(`dsh-balance: pricingOverrides 的 ${override.provider}/${override.model} 需要完整的 USD 或 CNY 三项费率`)
  })
}

/** Effective catalog for one provider: overrides replace same-model entries. */
export function effectivePrices(providerId: string, overrides: readonly BillingPrice[] = []): BillingPrice[] {
  const replaced = new Set(overrides.filter(price => price.provider === providerId).map(price => price.model))
  const latest = new Map<string, BillingPrice>()
  const candidates = [
    ...BILLING_PRICES.filter(price => price.provider === providerId && !replaced.has(price.model)),
    ...overrides.filter(price => price.provider === providerId),
  ]
  for (const price of candidates) {
    const current = latest.get(price.model)
    if (current === undefined || compareTime(current.effectiveFrom, price.effectiveFrom) <= 0) latest.set(price.model, price)
  }
  return [...latest.values()].sort((a, b) => a.model.localeCompare(b.model))
}

export interface BillingUsage {
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
}

export type BillingUnknownReason = 'missing-usage' | 'unknown-provider' | 'unknown-model' | 'missing-request-metadata' | 'unknown-cache-write-price' | 'unknown-cache-read-price'
export type BillingStatus = 'priced' | 'free' | 'unpriced'

export interface UsageRequestRecord {
  sessionId: string
  /** Durable settlement sequence, also distinguishes retries within one step. */
  seq: number
  turn: number
  step: number
  time: string
  provider: string | null
  /** Original session-log provider id when it differs from the canonical `provider`. */
  providerInput?: string
  model: string | null
  usage?: BillingUsage
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  costUsd: number | null
  /** Explicit settlement classification. Zero-cost known prices are free, not unpriced. */
  billingStatus: BillingStatus
  /** Native CNY estimate; kept separate from USD without inventing an exchange rate. */
  costCny?: number
  pricingVersion?: string
  unknownReason?: BillingUnknownReason
  /** Search/Fetch per-call fees for this request; omitted when the turn had no such calls, or on older cached records. */
  searchFees?: SearchFeeSummary
}

export interface UsageTotals {
  requests: number
  pricedRequests: number
  freeRequests: number
  unpricedRequests: number
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  costUsd: number
  costCny: number | null
  nativeCostCny: number
  cnyPricedRequests: number
  /** True only when every priced USD request is included in costCny. */
  hasCompleteCnyTotal: boolean
  /** Search/Fetch call counts and USD fees in this aggregate; omitted when there were no such calls. */
  searchFees?: SearchFeeSummary
}

export interface UsageProviderAggregate extends UsageTotals {
  provider: string
  /** Session-log provider ids recognized as this catalog, when they differ from `provider`. */
  sourceProviders?: string[]
}

export interface UsageModelAggregate extends UsageTotals {
  provider: string
  model: string
}

export interface UsageDayAggregate extends UsageTotals {
  date: string
}

export interface UsageHourAggregate extends UsageTotals {
  /** Sunday = 0, Saturday = 6, in the requested timezone. */
  weekday: number
  hour: number
}

export interface UsageSessionAggregate extends UsageTotals {
  sessionId: string
  title: string
}

/** Models whose requests could not be priced, grouped by reason; drives the "Pricing gaps" list. */
export interface UsagePricingGap {
  provider: string
  model: string
  reason: BillingUnknownReason
  requests: number
  inputTokens: number
  outputTokens: number
  /** Session-log provider ids recognized as this catalog, when they differ from `provider`. */
  sourceProviders?: string[]
}

/** Per-provider pricing provenance shown in the "Pricing coverage" panel. */
export interface UsagePricingCoverage {
  provider: string
  /** Date (YYYY-MM-DD) the built-in catalog was last checked against the official source. */
  catalogVerified: string
  /** Distinct models seen in the usage with at least one priced or free request. */
  pricedModels: number
  /** Distinct models with unpriced requests (see `pricingGaps`). */
  unpricedModels: number
  /** Models for which a configured `pricingOverrides` entry replaces the catalog price. */
  overrides: { model: string; used: boolean }[]
  /** StepFun standard step-5-preview rates may differ for grandfathered accounts. */
  grandfathering: boolean
  /** Session-log provider ids recognized as this catalog, when they differ from `provider`. */
  sourceProviders?: string[]
}

export interface UsageSummary {
  timeZone: string
  usdToCny: number | null
  /** Describes whether CNY totals are native-only or include converted USD. */
  cnyTotalMode: 'unavailable' | 'native-only' | 'converted'
  totals: UsageTotals
  byProvider: UsageProviderAggregate[]
  byModel: UsageModelAggregate[]
  byDay: UsageDayAggregate[]
  byWeekdayHour: UsageHourAggregate[]
  bySession: UsageSessionAggregate[]
  /** Unpriced models with the reason, most requests first; absent in older cached summaries. */
  pricingGaps?: UsagePricingGap[]
  /** Catalog verification date, override and grandfathering notes per provider; absent in older cached summaries. */
  pricingCoverage?: UsagePricingCoverage[]
}

export interface UsageAllSuccess {
  ok: true
  scope: 'all'
  fetchedAt: string
  source: 'live' | 'cache'
  summary: UsageSummary
  /** Unreadable sessions are excluded; partial totals must be labelled in the UI. */
  coverage?: { readSessions: number; skippedSessions: number }
}

export interface UsageSessionSuccess {
  ok: true
  scope: 'session'
  fetchedAt: string
  source: 'live' | 'cache'
  session: UsageSessionAggregate
  summary: UsageSummary
  requests: UsageRequestRecord[]
}

export interface UsageFailure {
  ok: false
  code: 'FORBIDDEN' | 'INVALID_REQUEST' | 'METHOD_NOT_ALLOWED' | 'SESSION_NOT_FOUND' | 'UPSTREAM_UNAVAILABLE'
  message: string
}

export type UsageApiResponse = UsageAllSuccess | UsageSessionSuccess | UsageFailure

export interface UsageQuery {
  scope: 'all' | 'session'
  sessionId?: string
  timeZone: string
  from?: string
  to?: string
  refresh: boolean
  provider?: string
}

interface RequestContext {
  provider: string
  model: string
  time: number
}

interface MutableTotals {
  requests: number
  pricedRequests: number
  freeRequests: number
  unpricedRequests: number
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  costUsd: number
  nativeCostCny: number
  cnyPricedRequests: number
  searchFees?: SearchFeeSummary
}

interface SessionRecords {
  session: UsageSessionAggregate
  records: UsageRequestRecord[]
}

function emptyTotals(): MutableTotals {
  return {
    requests: 0,
    pricedRequests: 0,
    freeRequests: 0,
    unpricedRequests: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    costUsd: 0,
    nativeCostCny: 0,
    cnyPricedRequests: 0,
  }
}

function addTotals(target: MutableTotals, record: UsageRequestRecord): void {
  target.requests += 1
  if (record.searchFees !== undefined && record.searchFees.totalCalls > 0) {
    const merged = mergeSearchFeeSummaries([target.searchFees, withoutCallRows(record.searchFees)])
    if (merged !== undefined) target.searchFees = merged
  }
  if (record.billingStatus === 'unpriced') {
    target.unpricedRequests += 1
    // Token cost stays unpriced, but a known Search/Fetch fee still belongs in the USD total.
    target.costUsd += record.searchFees?.costUsd ?? 0
  }
  else if (record.billingStatus === 'free') target.freeRequests += 1
  else {
    target.pricedRequests += 1
    target.costUsd += record.costUsd ?? 0
    if (record.costCny !== undefined) {
      target.cnyPricedRequests += 1
      target.nativeCostCny += record.costCny
    }
  }
  target.inputTokens += record.inputTokens
  target.outputTokens += record.outputTokens
  target.cacheReadTokens += record.cacheReadTokens
  target.cacheWriteTokens += record.cacheWriteTokens
}

function toTotals(value: MutableTotals, usdToCny: number | null): UsageTotals {
  const costUsd = roundMoney(value.costUsd)
  const nativeCostCny = roundMoney(value.nativeCostCny)
  const { searchFees: rawSearchFees, ...rest } = value
  const searchFees = rawSearchFees !== undefined && rawSearchFees.totalCalls > 0 ? withoutCallRows(rawSearchFees) : undefined
  return {
    ...rest,
    costUsd,
    nativeCostCny,
    costCny: usdToCny === null && value.cnyPricedRequests === 0 ? null : roundMoney(nativeCostCny + costUsd * (usdToCny ?? 0)),
    hasCompleteCnyTotal: usdToCny !== null || costUsd === 0,
    ...(searchFees === undefined ? {} : { searchFees }),
  }
}

function withoutCallRows(summary: SearchFeeSummary): SearchFeeSummary {
  return {
    billedCalls: summary.billedCalls,
    freeCalls: summary.freeCalls,
    unknownCalls: summary.unknownCalls,
    totalCalls: summary.totalCalls,
    costUsd: summary.costUsd,
    ...(summary.assumedDefault ? { assumedDefault: true } : {}),
  }
}

function roundMoney(value: number): number {
  return Math.round(value * 1_000_000_000_000) / 1_000_000_000_000
}

function requiredPositiveInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

function readUsage(value: unknown): BillingUsage | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const row = value as Record<string, unknown>
  const inputTokens = requiredPositiveInteger(row.inputTokens)
  const outputTokens = requiredPositiveInteger(row.outputTokens)
  const cacheReadTokens = row.cacheReadTokens === undefined ? 0 : requiredPositiveInteger(row.cacheReadTokens)
  const cacheWriteTokens = row.cacheWriteTokens === undefined ? 0 : requiredPositiveInteger(row.cacheWriteTokens)
  if (inputTokens === undefined || outputTokens === undefined || cacheReadTokens === undefined || cacheWriteTokens === undefined) return undefined
  return { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens }
}

function readRequestMetadata(event: SessionEvent): RequestContext | undefined {
  if (event.type !== 'request/header') return undefined
  const config = event.data.header.config
  if (typeof config.provider !== 'string' || typeof config.model !== 'string') return undefined
  return { provider: config.provider, model: config.model, time: event.time }
}

function stepKey(turn: number, step: number): string {
  return `${turn}:${step}`
}

function messageMetadata(event: SessionEvent): { provider: string; model: string } | undefined {
  if (event.type !== 'assistant/message') return undefined
  const message = event.data.message as unknown as Record<string, unknown>
  const source = message.source
  if (typeof source !== 'object' || source === null || Array.isArray(source)) return undefined
  const row = source as Record<string, unknown>
  return typeof row.provider === 'string' && typeof row.model === 'string'
    ? { provider: row.provider, model: row.model }
    : undefined
}

function selectEffectivePrice(providerId: string, model: string, time: number, catalog: readonly BillingPrice[]): BillingPrice | undefined {
  // Order by instant: ISO text with different UTC offsets does not sort chronologically.
  return catalog
    .filter(price => price.provider === providerId && price.model === model && Date.parse(price.effectiveFrom) <= time)
    .sort((a, b) => compareTime(b.effectiveFrom, a.effectiveFrom))[0]
}

/** Map DeepSeek aliases onto the catalog model that was official at `time`. */
function catalogDeepSeekModel(model: string, time: number): string {
  if (model !== 'deepseek-chat' && model !== 'deepseek-reasoner') return model
  if (time < PEAK_EFFECTIVE_FROM) return model
  return time >= FLASH_CURRENT_EFFECTIVE_FROM ? 'deepseek-flash' : 'deepseek-v4-flash'
}

/** Resolve the versioned price for one request; configured overrides win. */
export function resolveBillingPrice(provider: string, model: string, time: number, overrides: readonly BillingPrice[] = []): BillingPrice | undefined {
  const providerId = findBalanceProvider(provider)?.id
  if (providerId === undefined) return undefined
  const override = selectEffectivePrice(providerId, model, time, overrides)
  if (override !== undefined) return override
  const catalogModel = providerId === 'deepseek' ? catalogDeepSeekModel(model, time) : model
  return selectEffectivePrice(providerId, catalogModel, time, BILLING_PRICES)
}

/** The latest effective price for one provider/model pair, for display only. */
export function findBillingPrice(provider: string, model: string): BillingPrice | undefined {
  const providerId = findBalanceProvider(provider)?.id ?? provider
  // Mirror resolveBillingPrice: the API names deepseek-chat/reasoner now bill
  // on the current Flash schedule, so the display must not quote legacy rates.
  const canonicalModel = providerId === 'deepseek' && (model === 'deepseek-chat' || model === 'deepseek-reasoner')
    ? 'deepseek-flash'
    : model
  return BILLING_PRICES
    .filter(price => price.provider === providerId && price.model === canonicalModel)
    .sort((a, b) => compareTime(a.effectiveFrom, b.effectiveFrom))
    .at(-1)
}

/** Compute one request charge in the price's native currency. Cache writes are cache misses. */
export function calculateRequestCost(usage: BillingUsage, price: BillingPrice, time: number): number {
  const providerId = findBalanceProvider(price.provider)?.id
  if (providerId === 'tokener' && price.currency !== 'CNY') {
    const rates = selectTokenerRates({
      rates: {
        cacheMissUsdPerMillion: price.cacheMissUsdPerMillion,
        cacheHitUsdPerMillion: price.cacheHitUsdPerMillion,
        outputUsdPerMillion: price.outputUsdPerMillion,
      },
      ...(price.contextPriceTiers === undefined ? {} : { contextPriceTiers: price.contextPriceTiers }),
      ...(price.offPeakRates === undefined ? {} : { offPeakRates: price.offPeakRates }),
    }, usage, new Date(time))
    return roundMoney((
      (usage.inputTokens + usage.cacheWriteTokens) * rates.cacheMissUsdPerMillion
      + usage.cacheReadTokens * rates.cacheHitUsdPerMillion
      + usage.outputTokens * rates.outputUsdPerMillion
    ) / TOKENS_PER_MILLION)
  }
  const multiplier = providerId === 'deepseek' && isPeakHour(new Date(time)) ? 2 : 1
  const missTokens = usage.inputTokens + usage.cacheWriteTokens
  const missRate = price.currency === 'CNY' ? price.cacheMissCnyPerMillion : price.cacheMissUsdPerMillion
  const hitRate = price.currency === 'CNY' ? price.cacheHitCnyPerMillion : price.cacheHitUsdPerMillion
  const outputRate = price.currency === 'CNY' ? price.outputCnyPerMillion : price.outputUsdPerMillion
  return roundMoney((
    missTokens * missRate
    + usage.cacheReadTokens * hitRate
    + usage.outputTokens * outputRate
  ) / TOKENS_PER_MILLION * multiplier)
}

function dateFormatter(timeZone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
}

function dateKey(time: number, formatter: Intl.DateTimeFormat): string {
  const parts = formatter.formatToParts(new Date(time))
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]))
  return `${values.year ?? '0000'}-${values.month ?? '00'}-${values.day ?? '00'}`
}

function inDateRange(time: number, formatter: Intl.DateTimeFormat, from: string | undefined, to: string | undefined): boolean {
  if (from === undefined && to === undefined) return true
  const day = dateKey(time, formatter)
  return (from === undefined || day >= from) && (to === undefined || day <= to)
}

/** Fold a complete session log into request-level billing records. */
export function extractSessionUsage(
  sessionId: string,
  inheritedEventCount: number,
  events: readonly SessionEvent[],
  options: Pick<UsageQuery, 'timeZone' | 'from' | 'to' | 'provider'> & { pricingOverrides?: readonly BillingPrice[] | undefined },
): UsageRequestRecord[] {
  // The inherited prefix is still needed to recover the first live request's header,
  // but its assistant messages must never be charged again in a fork.
  let latestRequest: RequestContext | undefined
  const requests = new Map<string, { metadata: RequestContext | undefined; time: number }>()
  let activeStep: string | undefined
  let replacement: { key: string; index: number } | undefined
  const records: UsageRequestRecord[] = []

  for (const event of events) {
    if (event.type === 'request/header') {
      latestRequest = readRequestMetadata(event)
      // Harness writes changed headers after step/start, including retry changes.
      if (activeStep !== undefined) requests.set(activeStep, { metadata: latestRequest, time: event.time })
    }
    if (event.type === 'step/start' || event.type === 'llm/retry-started') {
      replacement = undefined
      activeStep = stepKey(event.data.turn, event.data.step)
      requests.set(activeStep, { metadata: latestRequest, time: event.time })
      continue
    }
    if (event.type === 'step/end') { activeStep = undefined; replacement = undefined }
    if ((event.type !== 'assistant/message' && event.type !== 'assistant/attempt') || event.seq < inheritedEventCount) continue

    const request = requests.get(stepKey(event.data.turn, event.data.step))
    // The completed message records the actual call, even if selection changed in flight.
    const metadata = messageMetadata(event) ?? request?.metadata ?? latestRequest
    const provider = metadata === undefined ? null : (findBalanceProvider(metadata.provider)?.id ?? metadata.provider)
    const providerInput = metadata !== undefined && provider !== null && metadata.provider !== provider ? metadata.provider : undefined
    const model = metadata?.model ?? null
    const time = request?.time ?? event.time

    // Match Harness: direct usage takes precedence; otherwise the last stream sample wins.
    const sample = event.data.stream?.slice().reverse().find(item => item.type === 'chunk' && item.chunk.type === 'usage')
    const streamUsage = sample?.type === 'chunk' && sample.chunk.type === 'usage' ? sample.chunk.usage : undefined
    const key = stepKey(event.data.turn, event.data.step)
    const previousUsage = replacement?.key === key ? records[replacement.index]?.usage : undefined
    const usage = readUsage(event.type === 'assistant/message' ? event.data.usage ?? streamUsage : streamUsage) ?? previousUsage
    const inputTokens = usage?.inputTokens ?? 0
    const outputTokens = usage?.outputTokens ?? 0
    const cacheReadTokens = usage?.cacheReadTokens ?? 0
    const cacheWriteTokens = usage?.cacheWriteTokens ?? 0
    let costUsd: number | null = null
    let costCny: number | undefined
    let pricingVersion: string | undefined
    let billingStatus: BillingStatus = 'unpriced'
    let unknownReason: BillingUnknownReason | undefined
    if (usage === undefined) unknownReason = 'missing-usage'
    else if (provider === null || model === null) unknownReason = 'missing-request-metadata'
    else {
      const price = resolveBillingPrice(provider, model, time, options.pricingOverrides ?? [])
      if (price === undefined) unknownReason = findBalanceProvider(provider) !== undefined ? 'unknown-model' : 'unknown-provider'
      else if (provider === 'tokener' && usage.cacheWriteTokens > 0) unknownReason = 'unknown-cache-write-price'
      else if (provider === 'tokener' && price.currency !== 'CNY' && price.unpublishedCacheRead && usage.cacheReadTokens > 0) {
        unknownReason = 'unknown-cache-read-price'
      }
      else {
        const cost = calculateRequestCost(usage, price, time)
        if (price.currency === 'CNY') costCny = cost
        else costUsd = cost
        pricingVersion = price.pricingVersion
        billingStatus = cost === 0 ? 'free' : 'priced'
      }
    }

    const record: UsageRequestRecord = {
      sessionId,
      seq: event.seq,
      turn: event.data.turn,
      step: event.data.step,
      time: new Date(time).toISOString(),
      provider,
      ...(providerInput === undefined ? {} : { providerInput }),
      model,
      ...(usage === undefined ? {} : { usage }),
      inputTokens,
      outputTokens,
      cacheReadTokens,
      cacheWriteTokens,
      costUsd,
      billingStatus,
      ...(costCny === undefined ? {} : { costCny }),
      ...(pricingVersion === undefined ? {} : { pricingVersion }),
      ...(unknownReason === undefined ? {} : { unknownReason }),
    }
    // Multiple settlements of one attempt replace its previous sample. A retry
    // boundary clears this slot so a distinct model call is counted separately.
    if (replacement?.key === key) records[replacement.index] = record
    else {
      records.push(record)
      replacement = { key, index: records.length - 1 }
    }
  }

  attachSearchFeesToRecords(records, extractSearchFees(events, inheritedEventCount))

  const dates = dateFormatter(options.timeZone)
  return records.filter(record =>
    (options.provider === undefined || record.provider === (findBalanceProvider(options.provider)?.id ?? options.provider))
    && inDateRange(Date.parse(record.time), dates, options.from, options.to),
  )
}

function rememberSourceProvider<T extends { sourceProviders?: string[] }>(target: T, source: string | undefined): void {
  if (source === undefined || source === target.sourceProviders?.find(item => item === source)) return
  const sources = new Set(target.sourceProviders ?? [])
  sources.add(source)
  target.sourceProviders = [...sources].sort((a, b) => a.localeCompare(b))
}

function aggregateRecords(
  records: readonly UsageRequestRecord[],
  sessionTitles: ReadonlyMap<string, string>,
  timeZone: string,
  usdToCny: number | null,
): { summary: UsageSummary; sessionRecords: SessionRecords[] } {
  const totals = emptyTotals()
  const providers = new Map<string, MutableTotals & { provider: string; sourceProviders?: string[] }>()
  const models = new Map<string, MutableTotals & { provider: string; model: string }>()
  const hours = new Map<string, MutableTotals & { weekday: number; hour: number }>()
  const clock = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: '2-digit', hourCycle: 'h23' })
  const dates = dateFormatter(timeZone)
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const days = new Map<string, MutableTotals & { date: string }>()
  const sessions = new Map<string, MutableTotals & { sessionId: string; title: string }>()
  const gaps = new Map<string, UsagePricingGap>()

  for (const record of records) {
    addTotals(totals, record)
    if (record.billingStatus === 'unpriced') {
      const reason = record.unknownReason ?? 'missing-usage'
      const gapKey = JSON.stringify([record.provider, record.model, reason])
      const gap = gaps.get(gapKey) ?? { provider: record.provider ?? 'unknown', model: record.model ?? 'unknown', reason, requests: 0, inputTokens: 0, outputTokens: 0 }
      gap.requests += 1
      gap.inputTokens += record.inputTokens + record.cacheReadTokens + record.cacheWriteTokens
      gap.outputTokens += record.outputTokens
      rememberSourceProvider(gap, record.providerInput)
      gaps.set(gapKey, gap)
    }
    const provider = record.provider ?? 'unknown'
    const providerTotal = providers.get(provider) ?? { ...emptyTotals(), provider }
    addTotals(providerTotal, record)
    rememberSourceProvider(providerTotal, record.providerInput)
    providers.set(provider, providerTotal)
    const model = record.model ?? 'unknown'
    const modelKey = JSON.stringify([provider, model])
    const modelTotal = models.get(modelKey) ?? { ...emptyTotals(), provider, model }
    addTotals(modelTotal, record)
    models.set(modelKey, modelTotal)

    const parts = clock.formatToParts(new Date(record.time))
    const weekday = weekdays.indexOf(parts.find(part => part.type === 'weekday')!.value)
    const hour = Number(parts.find(part => part.type === 'hour')!.value)
    const hourKey = `${weekday}:${hour}`
    const hourTotal = hours.get(hourKey) ?? { ...emptyTotals(), weekday, hour }
    addTotals(hourTotal, record)
    hours.set(hourKey, hourTotal)

    const day = dateKey(Date.parse(record.time), dates)
    const dayTotal = days.get(day) ?? { ...emptyTotals(), date: day }
    addTotals(dayTotal, record)
    days.set(day, dayTotal)

    const sessionTotal = sessions.get(record.sessionId) ?? {
      ...emptyTotals(),
      sessionId: record.sessionId,
      title: sessionTitles.get(record.sessionId) ?? record.sessionId,
    }
    addTotals(sessionTotal, record)
    sessions.set(record.sessionId, sessionTotal)
  }

  const toAggregate = <T extends MutableTotals>(value: T) => ({ ...value, ...toTotals(value, usdToCny) })

  const summary: UsageSummary = {
    timeZone,
    usdToCny,
    cnyTotalMode: usdToCny !== null ? 'converted' : totals.cnyPricedRequests > 0 ? 'native-only' : 'unavailable',
    totals: toTotals(totals, usdToCny),
    byProvider: [...providers.values()].map(value => ({
      ...toAggregate(value),
      ...(value.sourceProviders === undefined ? {} : { sourceProviders: value.sourceProviders }),
    })),
    byModel: [...models.values()].map(value => ({ ...toAggregate(value), provider: value.provider, model: value.model })),
    byWeekdayHour: [...hours.values()].map(toAggregate).sort((a, b) => a.weekday - b.weekday || a.hour - b.hour),
    byDay: [...days.values()].map(value => ({ ...toAggregate(value), date: value.date })),
    bySession: [...sessions.values()].map(value => ({ ...toAggregate(value), sessionId: value.sessionId, title: value.title })),
    pricingGaps: [...gaps.values()].sort((a, b) => b.requests - a.requests || `${a.provider}/${a.model}`.localeCompare(`${b.provider}/${b.model}`)),
  }
  summary.byProvider.sort((a, b) => b.requests - a.requests || a.provider.localeCompare(b.provider))
  summary.byModel.sort((a, b) => b.requests - a.requests || `${a.provider}/${a.model}`.localeCompare(`${b.provider}/${b.model}`))
  summary.byDay.sort((a, b) => b.date.localeCompare(a.date))
  summary.bySession.sort((a, b) => b.requests - a.requests || a.title.localeCompare(b.title))

  const sessionRecords = [...sessions.keys()].map(sessionId => ({
    session: summary.bySession.find(item => item.sessionId === sessionId) ?? {
      ...toTotals(emptyTotals(), usdToCny),
      sessionId,
      title: sessionTitles.get(sessionId) ?? sessionId,
    },
    records: records.filter(record => record.sessionId === sessionId),
  }))
  return { summary, sessionRecords }
}

export interface BillingSource {
  sessionId: string
  title: string
  inheritedEventCount: number
  events: readonly SessionEvent[]
}

/** Compact request metadata only: never retain message bodies or tool output. */
export interface BillingRecordsSource {
  sessionId: string
  title: string
  records: readonly UsageRequestRecord[]
}

/** Aggregate one or many sessions for the settings page or session view. */
export function aggregateBilling(
  sources: readonly BillingSource[],
  options: Pick<UsageQuery, 'timeZone' | 'from' | 'to' | 'provider'> & { usdToCny?: number; pricingOverrides?: readonly BillingPrice[] | undefined },
): { summary: UsageSummary; requestsBySession: ReadonlyMap<string, UsageRequestRecord[]> } {
  return aggregateBillingRecords(sources.map(source => ({
    sessionId: source.sessionId,
    title: source.title,
    records: extractSessionUsage(source.sessionId, source.inheritedEventCount, source.events, { timeZone: options.timeZone, pricingOverrides: options.pricingOverrides }),
  })), options)
}

/** Dates each built-in catalog was last compared with the official pricing source (`pnpm check-prices`). */
export const CATALOG_VERIFIED_ON: Readonly<Record<string, string>> = {
  deepseek: '2026-12-05',
  stepfun: '2026-12-05',
  tokener: '2026-12-05',
}

/** Per-provider catalog provenance for the providers in the usage and the configured overrides. */
export function buildPricingCoverage(summary: UsageSummary, overrides: readonly BillingPrice[] = []): UsagePricingCoverage[] {
  const ids = new Set<string>([...summary.byProvider.map(item => item.provider), ...overrides.map(item => item.provider)])
  const gaps = summary.pricingGaps ?? []
  return [...ids].sort().map(provider => {
    const models = summary.byModel.filter(item => item.provider === provider)
    const unpriced = new Set(gaps.filter(gap => gap.provider === provider).map(gap => gap.model))
    const overridden = [...new Set(overrides.filter(item => item.provider === provider).map(item => item.model))].sort()
    const sources = new Set<string>([
      ...(summary.byProvider.find(item => item.provider === provider)?.sourceProviders ?? []),
      ...gaps.filter(gap => gap.provider === provider).flatMap(gap => gap.sourceProviders ?? []),
    ])
    return {
      provider,
      catalogVerified: CATALOG_VERIFIED_ON[provider] ?? 'unknown',
      pricedModels: models.filter(item => item.pricedRequests + item.freeRequests > 0).length,
      unpricedModels: unpriced.size,
      overrides: overridden.map(model => ({ model, used: models.some(item => item.model === model) })),
      grandfathering: provider === 'stepfun' && models.some(item => item.model.startsWith('step-5') && item.pricedRequests > 0),
      ...(sources.size === 0 ? {} : { sourceProviders: [...sources].sort((a, b) => a.localeCompare(b)) }),
    }
  })
}

/** Filter cached request metadata without re-reading complete conversation logs. */
export function aggregateBillingRecords(
  sources: readonly BillingRecordsSource[],
  options: Pick<UsageQuery, 'timeZone' | 'from' | 'to' | 'provider'> & { usdToCny?: number; pricingOverrides?: readonly BillingPrice[] | undefined },
): { summary: UsageSummary; requestsBySession: ReadonlyMap<string, UsageRequestRecord[]> } {
  const records: UsageRequestRecord[] = []
  const titles = new Map<string, string>()
  const provider = options.provider === undefined ? undefined : (findBalanceProvider(options.provider)?.id ?? options.provider)
  const dates = dateFormatter(options.timeZone)
  for (const source of sources) {
    titles.set(source.sessionId, source.title)
    for (const record of source.records) {
      if ((provider === undefined || record.provider === provider)
        && inDateRange(Date.parse(record.time), dates, options.from, options.to)) records.push(record)
    }
  }
  const aggregate = aggregateRecords(records, titles, options.timeZone, options.usdToCny ?? null)
  aggregate.summary.pricingCoverage = buildPricingCoverage(aggregate.summary, options.pricingOverrides ?? [])
  return {
    summary: aggregate.summary,
    requestsBySession: new Map(aggregate.sessionRecords.map(item => [item.session.sessionId, item.records])),
  }
}

/** Validate an IANA timezone before accepting it at the Host boundary. */
export function assertTimeZone(timeZone: string): void {
  new Intl.DateTimeFormat('en-US', { timeZone }).format()
}

/** Convert the configured USD rate into a JSON-safe optional amount. */
export function normalizeUsdToCny(value: number | undefined): number | undefined {
  return value !== undefined && Number.isFinite(value) && value > 0 ? value : undefined
}
