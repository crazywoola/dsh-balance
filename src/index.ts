import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-session-persistence'
import z from '@deepseek-ai/schemastery'
import type { BillingPrice } from './billing.ts'
import { BalanceQueryError, queryProviderBalance } from './balance.ts'
import type { PricingOverrideInput } from './billing.ts'
import {
  aggregateBillingRecords,
  assertTimeZone,
  effectivePrices,
  normalizePricingOverrides,
  normalizeUsdToCny,
  USAGE_ROUTE,
} from './billing.ts'
import { ADVICE_ROUTE } from './advice.ts'
import type { AdviceApiResponse } from './advice.ts'
import { buildAdviceForSession } from './session-advice.ts'
import { registerAdviseTool } from './advise-tool.ts'
import type { ToolsRegistry } from './advise-tool.ts'
import { normalizeDailyBudget, normalizeSessionBudget } from './budget.ts'
import type { DailyBudgetConfig, SessionBudgetConfig } from './budget.ts'
import { UsageReader } from './usage-reader.ts'
import { ModelQueryError, queryProviderModels } from './models.ts'
import { BALANCE_ROUTE, MODELS_ROUTE } from './types.ts'
import { BALANCE_PROVIDERS, findBalanceProvider } from './providers.ts'
import { estimateRunways, recordBalanceHistory } from './balance-history.ts'
import { loadBalanceHistoryFile, resolveBalanceHistoryPath, saveBalanceHistoryFile } from './balance-history-store.ts'
import type {
  BalanceApiResponse,
  BalanceHistoryPoint,
  BalanceSuccess,
  BalanceThresholdBreach,
  ModelsApiResponse,
  ModelsSuccess,
} from './types.ts'
import type {
  UsageAllSuccess,
  UsageApiResponse,
  UsageFailure,
  UsageQuery,
  UsageSessionSuccess,
} from './billing.ts'

export const name = 'dsh-balance'

/** Accepted range of a USD→CNY rate, in plugin config and in the advice `usdToCny` query. */
const USD_TO_CNY_MIN = 0.000001
const USD_TO_CNY_MAX = 1_000_000
// Cordis 4.1 treats every `inject` key as required (the fiber stays inactive
// until all are present). `tools` is therefore not declared here: the plugin
// still loads in profiles without the tools service. The agent tool is
// registered through a child `ctx.inject(['tools'])` scope, which also covers a
// tools service that appears after this plugin starts.
export const inject = ['webServer', 'credentials', 'sessionPersistence']

export interface ProviderConfig {
  id: string
  apiKeyRef?: string
  baseUrl?: string
}

export interface Config {
  providers?: ProviderConfig[]
  apiKeyRef: string
  baseUrl: string
  timeoutMs: number
  cacheMs: number
  allowRemote: boolean
  usdToCny?: number
  /** Per-currency low-balance thresholds surfaced in responses; absent disables warnings. */
  lowBalance?: { currency: string; amount: number }[]
  /** User price rows that replace built-in rates for the same provider/model. */
  pricingOverrides?: PricingOverrideInput[]
  /** Soft per-session spend budget for advisor hints; advice only, never blocks. */
  sessionBudget?: SessionBudgetConfig
  /** Soft daily spend budget across all sessions for advisor hints; advice only, never blocks. */
  dailyBudget?: DailyBudgetConfig
}

export const Config: z<Config> = z.object({
  providers: z.array(z.object({
    id: z.string().required(),
    apiKeyRef: z.string().role('credential-ref').required(false),
    baseUrl: z.string().required(false),
  })).required(false),
  apiKeyRef: z.string().role('credential-ref').default('DEEPSEEK_API_KEY'),
  baseUrl: z.string().default('https://api.deepseek.com'),
  timeoutMs: z.number().step(1).min(1).max(60_000).default(10_000),
  cacheMs: z.number().step(1).min(0).max(300_000).default(30_000),
  allowRemote: z.boolean().default(false),
  usdToCny: z.number().min(USD_TO_CNY_MIN).max(USD_TO_CNY_MAX).required(false),
  lowBalance: z.array(z.object({
    currency: z.string().required(),
    amount: z.number().min(0).required(),
  })).required(false),
  sessionBudget: z.object({
    currency: z.string().default('USD'),
    amount: z.number().min(0.000001).required(),
  }).required(false),
  dailyBudget: z.object({
    currency: z.string().default('USD'),
    amount: z.number().min(0.000001).required(),
    timeZone: z.string().required(false),
  }).required(false),
  pricingOverrides: z.array(z.object({
    provider: z.string().required(),
    model: z.string().required(),
    effectiveFrom: z.string().required(false),
    cacheHitUsdPerMillion: z.number().min(0).required(false),
    cacheMissUsdPerMillion: z.number().min(0).required(false),
    outputUsdPerMillion: z.number().min(0).required(false),
    cacheHitCnyPerMillion: z.number().min(0).required(false),
    cacheMissCnyPerMillion: z.number().min(0).required(false),
    outputCnyPerMillion: z.number().min(0).required(false),
  })).required(false),
})

function validateBaseUrl(value: string): void {
  const url = new URL(value)
  const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '[::1]'
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw new Error('dsh-balance: baseUrl must use HTTPS (HTTP is accepted only for a loopback test server)')
  }
}

function isLoopbackRequest(req: IncomingMessage): boolean {
  const host = req.headers.host
  if (host === undefined) return false
  try {
    const hostname = new URL(`http://${host}`).hostname
    return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]'
  } catch {
    return false
  }
}

function sendJson(res: ServerResponse, status: number, body: BalanceApiResponse | ModelsApiResponse | UsageApiResponse | AdviceApiResponse): void {
  res.writeHead(status, {
    'cache-control': 'no-store',
    'content-type': 'application/json; charset=utf-8',
    'x-content-type-options': 'nosniff',
  })
  res.end(JSON.stringify(body))
}

function usageFailure(code: UsageFailure['code'], message: string): UsageFailure {
  return { ok: false, code, message }
}

function parseUsageQuery(requestUrl: URL): UsageQuery | UsageFailure {
  const scope = requestUrl.searchParams.get('scope') ?? 'all'
  if (scope !== 'all' && scope !== 'session') return usageFailure('INVALID_REQUEST', 'scope 只能是 all 或 session')

  const sessionId = requestUrl.searchParams.get('sessionId') ?? undefined
  if (scope === 'session' && (sessionId === undefined || sessionId.trim().length === 0)) {
    return usageFailure('INVALID_REQUEST', 'session scope 需要 sessionId')
  }

  const timeZone = requestUrl.searchParams.get('timeZone') ?? 'UTC'
  try {
    assertTimeZone(timeZone)
  } catch {
    return usageFailure('INVALID_REQUEST', 'timeZone 不是有效的 IANA 时区')
  }

  const from = requestUrl.searchParams.get('from') ?? undefined
  const to = requestUrl.searchParams.get('to') ?? undefined
  const validDate = (value: string): boolean => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
    if (match === null) return false
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
    return date.toISOString().slice(0, 10) === value
  }
  if ((from !== undefined && !validDate(from)) || (to !== undefined && !validDate(to))) {
    return usageFailure('INVALID_REQUEST', 'from 和 to 必须是有效的 YYYY-MM-DD 日期')
  }
  if (from !== undefined && to !== undefined && from > to) return usageFailure('INVALID_REQUEST', 'from 不能晚于 to')

  const rawProvider = requestUrl.searchParams.get('provider')
  if (rawProvider !== null && rawProvider.trim().length === 0) return usageFailure('INVALID_REQUEST', 'provider 不能为空')

  return {
    scope,
    ...(sessionId === undefined ? {} : { sessionId }),
    timeZone,
    ...(from === undefined ? {} : { from }),
    ...(to === undefined ? {} : { to }),
    refresh: requestUrl.searchParams.get('refresh') === '1',
    ...(rawProvider === null ? {} : { provider: rawProvider.trim() }),
  }
}


function parseAdviceQuery(requestUrl: URL): { sessionId: string; current?: { provider: string; model: string }; compare: { provider: string; model: string }[]; refresh: boolean; usdToCny?: number } | UsageFailure {
  const sessionId = (requestUrl.searchParams.get('session') ?? requestUrl.searchParams.get('sessionId') ?? '').trim()
  if (sessionId.length === 0) return usageFailure('INVALID_REQUEST', 'advice 需要 session 或 sessionId')

  const provider = requestUrl.searchParams.get('provider')?.trim()
  const model = requestUrl.searchParams.get('model')?.trim()
  if ((provider !== undefined && provider.length === 0) || (model !== undefined && model.length === 0)) {
    return usageFailure('INVALID_REQUEST', 'provider 与 model 不能为空')
  }
  const current = provider !== undefined && model !== undefined ? { provider, model } : undefined

  const compare: { provider: string; model: string }[] = []
  for (const raw of requestUrl.searchParams.getAll('compare')) {
    const separator = raw.indexOf(':')
    if (separator <= 0 || separator === raw.length - 1) return usageFailure('INVALID_REQUEST', 'compare 需要 provider:model')
    const compareProvider = raw.slice(0, separator).trim()
    const compareModel = raw.slice(separator + 1).trim()
    if (compareProvider.length === 0 || compareModel.length === 0) return usageFailure('INVALID_REQUEST', 'compare 需要 provider:model')
    compare.push({ provider: compareProvider, model: compareModel })
  }

  const rawRate = requestUrl.searchParams.get('usdToCny')
  let usdToCny: number | undefined
  if (rawRate !== null && rawRate.trim() !== '') {
    const parsed = Number(rawRate)
    if (!Number.isFinite(parsed) || parsed < USD_TO_CNY_MIN || parsed > USD_TO_CNY_MAX) {
      return usageFailure('INVALID_REQUEST', `usdToCny 需为 ${USD_TO_CNY_MIN} 到 ${USD_TO_CNY_MAX} 之间的数字`)
    }
    usdToCny = parsed
  }

  return {
    sessionId,
    ...(current === undefined ? {} : { current }),
    compare,
    refresh: requestUrl.searchParams.get('refresh') === '1',
    ...(usdToCny === undefined ? {} : { usdToCny }),
  }
}

async function mapWithConcurrency<T, R>(items: readonly T[], concurrency: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const result: R[] = []
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const index = next++
      const item = items[index]
      if (item !== undefined) result[index] = await fn(item)
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(items.length, 1)) }, worker))
  return result
}

/** Configured thresholds the response breaches; currencies compare case-insensitively. */
function thresholdBreaches(config: Config, value: BalanceSuccess): BalanceThresholdBreach[] {
  return (config.lowBalance ?? []).flatMap(rule => value.balanceInfos
    .filter(info => info.currency.toUpperCase() === rule.currency.toUpperCase() && Number(info.totalBalance) < rule.amount)
    .map(info => ({ currency: info.currency, totalBalance: info.totalBalance, amount: rule.amount })))
}

/** Attach the persisted trend, runway estimates, and threshold breaches to a live or cached response. */
function decorateBalance(config: Config, value: BalanceSuccess, history: readonly BalanceHistoryPoint[]): BalanceSuccess {
  const lowBalance = thresholdBreaches(config, value)
  const runway = history.length >= 2
    ? estimateRunways(history, value, { peakAware: value.provider === 'deepseek', at: Date.parse(value.fetchedAt) })
    : []
  return {
    ...value,
    ...(history.length >= 2 ? { history: [...history] } : {}),
    ...(runway.length > 0 ? { runway } : {}),
    ...(lowBalance.length > 0 ? { lowBalance } : {}),
  }
}

function persistBalanceHistory(path: string | undefined, history: Map<string, BalanceHistoryPoint[]>, warn: (message: string) => void): void {
  if (path === undefined) return
  try {
    saveBalanceHistoryFile(path, history)
  } catch {
    warn('dsh-balance: failed to persist balance history')
  }
}

/** Register the Host route that keeps credentials and upstream access out of the browser. */
export function apply(ctx: Context, config: Config): void {
  // Configured prices are validated once; Host config is static for the process,
  // so cached usage records never mix two price sets.
  const pricingOverrides = normalizePricingOverrides(config.pricingOverrides)
  const sessionBudget = normalizeSessionBudget(config.sessionBudget)
  const dailyBudget = normalizeDailyBudget(config.dailyBudget)
  validateBaseUrl(config.baseUrl)
  credentialRef(config.apiKeyRef)
  const providerConfigs = new Map<string, { apiKeyRef: string; baseUrl: string }>(
    BALANCE_PROVIDERS.map(provider => [provider.id, {
      apiKeyRef: provider.id === 'deepseek' ? config.apiKeyRef : provider.apiKeyRef,
      baseUrl: provider.id === 'deepseek' ? config.baseUrl : provider.baseUrl,
    }]),
  )
  const configured = new Set<string>()
  for (const override of config.providers ?? []) {
    const provider = findBalanceProvider(override.id)
    if (provider === undefined || configured.has(provider.id)) {
      throw new Error('dsh-balance: unsupported or duplicate balance provider')
    }
    configured.add(provider.id)
    const defaults = providerConfigs.get(provider.id)!
    const entry = {
      apiKeyRef: override.apiKeyRef ?? defaults.apiKeyRef,
      baseUrl: override.baseUrl ?? defaults.baseUrl,
    }
    validateBaseUrl(entry.baseUrl)
    credentialRef(entry.apiKeyRef)
    providerConfigs.set(provider.id, entry)
  }
  const balanceCache = new Map<string, { expiresAt: number; value: BalanceSuccess }>()
  const modelsCache = new Map<string, { expiresAt: number; value: ModelsSuccess }>()
  const historyPath = resolveBalanceHistoryPath()
  const balanceHistory = historyPath === undefined ? new Map<string, BalanceHistoryPoint[]>() : loadBalanceHistoryFile(historyPath)
  let cachedUsage: { key: string; expiresAt: number; value: UsageAllSuccess | UsageSessionSuccess } | undefined
  const usageReader = new UsageReader(ctx.sessionPersistence)

  const handler = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (req.method !== 'GET') {
      res.setHeader('allow', 'GET')
      sendJson(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED', message: '仅支持 GET 请求' })
      return
    }
    if (!config.allowRemote && !isLoopbackRequest(req)) {
      sendJson(res, 403, { ok: false, code: 'FORBIDDEN', message: '余额查询仅允许从本机访问' })
      return
    }

    const requestUrl = new URL(req.url ?? BALANCE_ROUTE, 'http://localhost')
    const provider = findBalanceProvider(requestUrl.searchParams.get('provider') ?? 'deepseek')
    if (provider === undefined) {
      sendJson(res, 400, { ok: false, code: 'UNSUPPORTED_PROVIDER', message: '不支持此提供方的余额查询' })
      return
    }
    if (!provider.supportsBalance) {
      sendJson(res, 400, { ok: false, code: 'BALANCE_NOT_SUPPORTED', message: '此提供方尚未公开余额查询 API，请在官方控制台查看余额' })
      return
    }
    const settings = providerConfigs.get(provider.id)!
    const forceRefresh = requestUrl.searchParams.get('refresh') === '1'
    const cached = balanceCache.get(provider.id)
    if (!forceRefresh && cached !== undefined && cached.expiresAt > Date.now()) {
      sendJson(res, 200, decorateBalance(config, { ...cached.value, source: 'cache' }, balanceHistory.get(provider.id) ?? []))
      return
    }

    try {
      const credential = await ctx.credentials.resolve(credentialRef(settings.apiKeyRef))
      if (credential === undefined) {
        sendJson(res, 401, {
          ok: false,
          code: 'MISSING_API_KEY',
          message: `未配置 ${settings.apiKeyRef}，请配置 ${provider.name} 余额查询凭据`,
        })
        return
      }
      const result = await queryProviderBalance(provider.id, {
        apiKey: credential.value,
        baseUrl: settings.baseUrl,
        timeoutMs: config.timeoutMs,
      })
      const value: BalanceSuccess = {
        ok: true,
        ...result,
        provider: provider.id,
        fetchedAt: new Date().toISOString(),
        source: 'live',
      }
      balanceCache.set(provider.id, { expiresAt: Date.now() + config.cacheMs, value })
      const history = recordBalanceHistory(balanceHistory, provider.id, value)
      persistBalanceHistory(historyPath, balanceHistory, message => { ctx.logger.warn(message) })
      sendJson(res, 200, decorateBalance(config, value, history))
    } catch (error) {
      const failure = error instanceof BalanceQueryError
        ? error
        : new BalanceQueryError('UPSTREAM_ERROR', '查询余额时发生未知错误', 502)
      ctx.logger.warn(`Balance query failed: ${provider.id} ${failure.code}`)
      sendJson(res, failure.httpStatus, { ok: false, code: failure.code, message: failure.message })
    }
  }

  const modelsHandler = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (req.method !== 'GET') {
      res.setHeader('allow', 'GET')
      sendJson(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED', message: '仅支持 GET 请求' })
      return
    }
    if (!config.allowRemote && !isLoopbackRequest(req)) {
      sendJson(res, 403, { ok: false, code: 'FORBIDDEN', message: '模型查询仅允许从本机访问' })
      return
    }

    const requestUrl = new URL(req.url ?? MODELS_ROUTE, 'http://localhost')
    const provider = findBalanceProvider(requestUrl.searchParams.get('provider') ?? 'deepseek')
    if (provider === undefined) {
      sendJson(res, 400, { ok: false, code: 'UNSUPPORTED_PROVIDER', message: '不支持此提供方的模型查询' })
      return
    }
    const settings = providerConfigs.get(provider.id)!
    const cachedModels = modelsCache.get(provider.id)
    const forceRefresh = requestUrl.searchParams.get('refresh') === '1'
    if (!forceRefresh && cachedModels !== undefined && cachedModels.expiresAt > Date.now()) {
      sendJson(res, 200, { ...cachedModels.value, source: 'cache' })
      return
    }

    try {
      const credential = await ctx.credentials.resolve(credentialRef(settings.apiKeyRef))
      if (credential === undefined) {
        sendJson(res, 401, {
          ok: false,
          code: 'MISSING_API_KEY',
          message: `未配置 ${settings.apiKeyRef}，请先在“模型”设置中保存 ${provider.name} API 密钥`,
        })
        return
      }
      const result = await queryProviderModels(provider.id, {
        apiKey: credential.value,
        baseUrl: settings.baseUrl,
        timeoutMs: config.timeoutMs,
      })
      const value: ModelsSuccess = {
        ok: true,
        provider: provider.id,
        models: result.models,
        prices: effectivePrices(provider.id, pricingOverrides),
        fetchedAt: new Date().toISOString(),
        source: 'live',
      }
      modelsCache.set(provider.id, { expiresAt: Date.now() + config.cacheMs, value })
      sendJson(res, 200, value)
    } catch (error) {
      const failure = error instanceof ModelQueryError
        ? error
        : new ModelQueryError('UPSTREAM_ERROR', '查询模型时发生未知错误', 502)
      ctx.logger.warn(`Model query failed: ${provider.id} ${failure.code}`)
      sendJson(res, failure.httpStatus, { ok: false, code: failure.code, message: failure.message })
    }
  }

  const usageHandler = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (req.method !== 'GET') {
      res.setHeader('allow', 'GET')
      sendJson(res, 405, usageFailure('METHOD_NOT_ALLOWED', '仅支持 GET 请求'))
      return
    }
    if (!config.allowRemote && !isLoopbackRequest(req)) {
      sendJson(res, 403, usageFailure('FORBIDDEN', '消费统计仅允许从本机访问'))
      return
    }

    const requestUrl = new URL(req.url ?? USAGE_ROUTE, 'http://localhost')
    const parsedQuery = parseUsageQuery(requestUrl)
    if ('code' in parsedQuery) {
      sendJson(res, 400, parsedQuery)
      return
    }
    const query = parsedQuery

    try {
      const allSnapshots = await ctx.sessionPersistence.list()
      usageReader.prune(allSnapshots)
      const snapshots = query.scope === 'session'
        ? allSnapshots.filter(snapshot => String(snapshot.header.id) === query.sessionId)
        : allSnapshots
      if (query.scope === 'session' && snapshots.length === 0) {
        sendJson(res, 404, usageFailure('SESSION_NOT_FOUND', '找不到指定会话'))
        return
      }

      const revisionKey = snapshots
        .map(snapshot => `${String(snapshot.header.id)}:${JSON.stringify(snapshot.revision)}`)
        .sort()
        .join('|')
      const cacheQuery = { ...query, refresh: false }
      const cacheKey = JSON.stringify({ revisionKey, ...cacheQuery, usdToCny: normalizeUsdToCny(config.usdToCny) })
      if (!query.refresh && cachedUsage !== undefined && cachedUsage.key === cacheKey && cachedUsage.expiresAt > Date.now()) {
        sendJson(res, 200, { ...cachedUsage.value, source: 'cache' })
        return
      }

      const sessionReads = await mapWithConcurrency(snapshots, 4, async (snapshot) => {
        try {
          return await usageReader.read(snapshot, query.refresh, pricingOverrides)
        } catch {
          if (query.scope === 'session') throw new Error('Selected session usage could not be read')
          // One unsupported historical log must not hide the other sessions.
          // Do not expose raw storage errors, which may include message content.
          ctx.logger.warn(`Usage statistics excluded unreadable session ${String(snapshot.header.id)}`)
          return undefined
        }
      })
      const sources = sessionReads.filter(source => source !== undefined)
      const coverage = { readSessions: sources.length, skippedSessions: snapshots.length - sources.length }
      if (coverage.skippedSessions > 0 && coverage.readSessions === 0) {
        throw new Error('No session usage could be read')
      }
      const usdToCny = normalizeUsdToCny(config.usdToCny)
      const aggregateOptions: {
        timeZone: string
        from?: string
        to?: string
        usdToCny?: number
        provider?: string
        pricingOverrides?: readonly BillingPrice[]
      } = { timeZone: query.timeZone }
      if (query.provider !== undefined) aggregateOptions.provider = query.provider
      if (query.from !== undefined) aggregateOptions.from = query.from
      if (query.to !== undefined) aggregateOptions.to = query.to
      if (usdToCny !== undefined) aggregateOptions.usdToCny = usdToCny
      if (pricingOverrides.length > 0) aggregateOptions.pricingOverrides = pricingOverrides
      const aggregate = aggregateBillingRecords(sources, aggregateOptions)
      const fetchedAt = new Date().toISOString()
      const value: UsageAllSuccess | UsageSessionSuccess = query.scope === 'session'
        ? (() => {
            const selected = aggregate.summary.bySession.find(item => item.sessionId === query.sessionId) ?? {
              ...aggregate.summary.totals,
              sessionId: query.sessionId ?? '',
              title: query.sessionId ?? '',
            }
            return {
              ok: true,
              scope: 'session',
              fetchedAt,
              source: 'live',
              session: selected,
              summary: aggregate.summary,
              requests: [...(aggregate.requestsBySession.get(query.sessionId ?? '') ?? [])],
            }
          })()
        : {
            ok: true,
            scope: 'all',
            fetchedAt,
            source: 'live',
            summary: aggregate.summary,
            coverage,
          }
      // Retry partial reads on the next request, even when revisions have not changed.
      cachedUsage = coverage.skippedSessions > 0 ? undefined : { key: cacheKey, expiresAt: Date.now() + config.cacheMs, value }
      sendJson(res, 200, value)
    } catch (error) {
      ctx.logger.warn(error)
      sendJson(res, 503, usageFailure('UPSTREAM_UNAVAILABLE', '读取会话消费记录失败，请稍后重试'))
    }
  }

  const listConfiguredProviders = async (): Promise<string[]> => {
    const ids: string[] = []
    for (const provider of BALANCE_PROVIDERS) {
      const settings = providerConfigs.get(provider.id)
      if (settings === undefined) continue
      try {
        const credential = await ctx.credentials.resolve(credentialRef(settings.apiKeyRef))
        if (credential !== undefined) ids.push(provider.id)
      } catch {
        // A missing or unreadable credential just means this provider is not configured.
      }
    }
    return ids
  }

  const adviceHandler = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (req.method !== 'GET') {
      res.setHeader('allow', 'GET')
      sendJson(res, 405, usageFailure('METHOD_NOT_ALLOWED', '仅支持 GET 请求'))
      return
    }
    if (!config.allowRemote && !isLoopbackRequest(req)) {
      sendJson(res, 403, usageFailure('FORBIDDEN', '下轮估算仅允许从本机访问'))
      return
    }

    const requestUrl = new URL(req.url ?? ADVICE_ROUTE, 'http://localhost')
    const parsedQuery = parseAdviceQuery(requestUrl)
    if ('code' in parsedQuery) {
      sendJson(res, 400, parsedQuery)
      return
    }

    // The plugin setting wins; a browser display rate sent as ?usdToCny= only
    // applies when no usdToCny is configured, and only to this response.
    const configuredRate = normalizeUsdToCny(config.usdToCny)
    const usdToCny = configuredRate ?? parsedQuery.usdToCny
    const usdToCnySource = configuredRate !== undefined ? 'config' as const : parsedQuery.usdToCny !== undefined ? 'request' as const : undefined
    const value = await buildAdviceForSession({
      sessionId: parsedQuery.sessionId,
      usageReader,
      listSnapshots: () => ctx.sessionPersistence.list(),
      listConfiguredProviders,
      pricingOverrides,
      ...(usdToCny === undefined ? {} : { usdToCny }),
      ...(usdToCnySource === undefined ? {} : { usdToCnySource }),
      ...(sessionBudget === undefined ? {} : { sessionBudget }),
      ...(dailyBudget === undefined ? {} : { dailyBudget }),
      ...(parsedQuery.current === undefined ? {} : { current: parsedQuery.current }),
      ...(parsedQuery.compare.length > 0 ? { compare: parsedQuery.compare } : {}),
      refresh: parsedQuery.refresh,
      at: new Date(),
      onError: error => { ctx.logger.warn(error) },
    })
    if (!value.ok) {
      sendJson(res, value.code === 'SESSION_NOT_FOUND' ? 404 : 503, value)
      return
    }
    sendJson(res, 200, value)
  }

  ctx.effect(
    () => ctx.webServer.register({ kind: 'exact', path: BALANCE_ROUTE, handler }),
    `dsh-balance: ${BALANCE_ROUTE}`,
  )
  ctx.effect(
    () => ctx.webServer.register({ kind: 'exact', path: MODELS_ROUTE, handler: modelsHandler }),
    `dsh-balance: ${MODELS_ROUTE}`,
  )
  ctx.effect(
    () => ctx.webServer.register({ kind: 'exact', path: USAGE_ROUTE, handler: usageHandler }),
    `dsh-balance: ${USAGE_ROUTE}`,
  )
  ctx.effect(
    () => ctx.webServer.register({ kind: 'exact', path: ADVICE_ROUTE, handler: adviceHandler }),
    `dsh-balance: ${ADVICE_ROUTE}`,
  )

  // `tools` is optional and may be provided after this plugin starts (Cordis
  // loads sibling plugins concurrently). `ctx.inject` runs the callback once
  // the tools service is active, unloads it when the service goes away, and
  // runs it again if the service comes back, so the tool follows the service.
  const registerTool = (toolsCtx: Context): void => {
    const tools = (toolsCtx as Context & { tools?: ToolsRegistry }).tools
    if (tools === undefined || typeof tools.register !== 'function') return
    const usdToCny = normalizeUsdToCny(config.usdToCny)
    toolsCtx.effect(
      () => registerAdviseTool(tools, {
        usageReader,
        listSnapshots: () => ctx.sessionPersistence.list(),
        listConfiguredProviders,
        pricingOverrides,
        ...(usdToCny === undefined ? {} : { usdToCny }),
        ...(sessionBudget === undefined ? {} : { sessionBudget }),
        ...(dailyBudget === undefined ? {} : { dailyBudget }),
        onError: error => { ctx.logger.warn(error) },
      }),
      'dsh-balance: dsh_balance_advise',
    )
  }
  if (typeof ctx.inject === 'function') {
    ctx.inject(['tools'], registerTool)
  } else {
    // Hosts (or test doubles) without `ctx.inject`: register only if present now.
    registerTool(ctx)
  }
}

export { BalanceQueryError, parseDeepSeekBalance, parseStepFunBalance, queryDeepSeekBalance, queryStepFunBalance, queryProviderBalance } from './balance.ts'
export {
  estimateRunway,
  estimateRunways,
  historySeries,
  recordBalanceHistory,
  sparklineCoords,
} from './balance-history.ts'
export { loadBalanceHistoryFile, parseBalanceHistoryFile, resolveBalanceHistoryPath, saveBalanceHistoryFile } from './balance-history-store.ts'
export { BALANCE_PROVIDERS, findBalanceProvider } from './providers.ts'
export type { BalanceProviderId } from './providers.ts'
export { ModelQueryError, parseModel, parseModels, parseDeepSeekModels, queryDeepSeekModels, queryProviderModels } from './models.ts'
export {
  aggregateBilling,
  assertTimeZone,
  BILLING_PRICES,
  BILLING_PRICING_VERSION,
  calculateRequestCost,
  effectivePrices,
  extractSessionUsage,
  findBillingPrice,
  normalizePricingOverrides,
  normalizeUsdToCny,
  resolveBillingPrice,
  USAGE_ROUTE,
} from './billing.ts'
export { BUDGET_NEAR_SHARE, DAILY_BUDGET_DEFAULT_TIME_ZONE, evaluateBudget, evaluateDailyBudget, normalizeDailyBudget, normalizeSessionBudget, recordsOnLocalDay, sessionSpend } from './budget.ts'
export {
  SEARCH_FETCH_CNY_PER_THOUSAND,
  SEARCH_FETCH_USD_PER_CALL,
  SEARCH_FETCH_USD_PER_THOUSAND,
  extractSearchFees,
} from './search-fees.ts'
export type { AdviceBudget, AdviceDailyBudget, BudgetCurrency, BudgetLevel, DailyBudget, DailyBudgetConfig, SessionBudget, SessionBudgetConfig } from './budget.ts'
export { ADVICE_ROUTE, ADVICE_SAMPLE_LIMIT, buildAdvice, freshSessionUsage, medianTokenShape, medianTokens, recentPricedRequests } from './advice.ts'
export { buildAdviceForSession, throwIfAborted } from './session-advice.ts'
export { ADVISE_TOOL_DESCRIPTION, ADVISE_TOOL_NAME, createAdviseTool, currentModelFromAgent, presentAdviseCall, presentAdviseResult, registerAdviseTool, renderAdviseToolText, sessionIdFromExec, toAdviseToolPayload } from './advise-tool.ts'

export type {
  ApiErrorCode,
  BalanceHistoryPoint,
  BalanceRunway,
  BalanceRunwayStatus,
  BalancePayload,
  BalanceApiResponse,
  BalanceFailure,
  BalanceInfo,
  BalanceSuccess,
  BalanceThresholdBreach,
  ModelInfo,
  ModelsApiResponse,
  ModelsFailure,
  ModelsSuccess,
} from './types.ts'
export type {
  AdviceApiResponse,
  AdviceCaveat,
  AdviceCoverage,
  AdviceEstimate,
  AdviceSuccess,
} from './advice.ts'
export type {
  BillingPrice,
  BillingUnknownReason,
  BillingUsage,
  PricingOverrideInput,
  UsageAllSuccess,
  UsageApiResponse,
  UsageDayAggregate,
  UsageHourAggregate,
  UsageFailure,
  UsageModelAggregate,
  UsageProviderAggregate,
  UsageQuery,
  UsageRequestRecord,
  UsageSessionAggregate,
  UsageSessionSuccess,
  UsageSummary,
  UsageTotals,
  SearchFeeCall,
  SearchFeeSummary,
} from './billing.ts'
