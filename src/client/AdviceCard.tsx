import { useEffect, useState } from 'react'
import { useStoredRate, writeStoredRate } from './display-rate.ts'
import type { AdviceApiResponse, AdviceBacktest, AdviceBudget, AdviceDailyBudget, AdviceEstimate, AdviceStep, AdviceSuccess, CacheBreak, CompactionEvent } from '../advice.ts'
import type { SearchFeeSummary } from '../search-fees.ts'
import { displayAmount, displayTokens, formatClockTime } from './format.ts'
import type { DshBalanceLocaleKey, LOCALE_NS } from './locales.ts'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'

export interface AdviceLoadOptions {
  sessionId: string
  provider?: string
  model?: string
  forceRefresh?: boolean
  /** Browser display-only USD→CNY rate; the Host ignores it when the plugin configures `usdToCny`. */
  usdToCny?: number
}

export interface AdviceCardProps {
  sessionId: string
  provider?: string
  model?: string
  loadAdvice: (options: AdviceLoadOptions, signal: AbortSignal) => Promise<AdviceApiResponse>
  t: PropsLocale<typeof LOCALE_NS>['t']
  usdToCny?: number | null
  compact?: boolean
  /** Keeps the card mounted (so advice still loads) without rendering it. */
  hidden?: boolean
  /** Called with each loaded response, and with undefined while a reload is pending. */
  onResult?: (result: AdviceApiResponse | undefined) => void
}

/** Cheapest step of a successful advice response, if any. */
export function cheapestStepOf(result: AdviceApiResponse | undefined): AdviceStep | undefined {
  return result?.ok === true ? result.cheapest : undefined
}

/** True when the most recent priced request broke the prompt cache, so the next turn starts cold. */
export function latestCacheBreakOf(result: AdviceApiResponse | undefined): CacheBreak | undefined {
  return result?.ok === true ? result.cacheBreaks.find(item => item.latest && item.avoidable) : undefined
}

export interface BudgetAlert {
  level: 'near' | 'over'
  /** Which budget raised the alert: the per-session one, or the daily one across sessions. */
  scope: 'session' | 'daily'
}

/**
 * Budget level worth flagging on the collapsed dock (`near` or `over`), if a budget is configured.
 * When both budgets are configured, the more severe level wins; ties name the daily budget,
 * which covers every session.
 */
export function budgetAlertOf(result: AdviceApiResponse | undefined): BudgetAlert | undefined {
  if (result?.ok !== true) return undefined
  const rank = (level: string | undefined) => level === 'over' ? 2 : level === 'near' ? 1 : 0
  const session = rank(result.budget?.level)
  const daily = rank(result.dailyBudget?.level)
  if (session === 0 && daily === 0) return undefined
  if (daily >= session) return { level: daily === 2 ? 'over' : 'near', scope: 'daily' }
  return { level: session === 2 ? 'over' : 'near', scope: 'session' }
}

function combined(estimate: Pick<AdviceEstimate, 'costUsd' | 'costCny' | 'combinedCny'>, rate: number | null | undefined): number | null {
  if (estimate.combinedCny !== null) return estimate.combinedCny
  if (rate === null || rate === undefined) return null
  return (estimate.costCny ?? 0) + (estimate.costUsd ?? 0) * rate
}

export function formatCostParts(estimate: Pick<AdviceEstimate, 'costUsd' | 'costCny' | 'combinedCny'>, locale: string, rate: number | null | undefined, t: AdviceCardProps['t']): string[] {
  const parts: string[] = []
  if (estimate.costUsd !== null) parts.push(displayAmount(String(estimate.costUsd), 'USD', locale))
  if (estimate.costCny !== undefined) parts.push(displayAmount(String(estimate.costCny), 'CNY', locale))
  const converted = combined(estimate, rate)
  if (converted !== null && estimate.costUsd !== null) parts.push(`${displayAmount(String(converted), 'CNY', locale)} (${t('billing.fixedRate')})`)
  return parts.length === 0 ? [t('advice.noEstimate')] : parts
}

/** Each amount stays on one line; long rows wrap between amounts, never inside "(fixed rate)". */
function CostText({ estimate, locale, usdToCny, t, inline = false }: { estimate: Pick<AdviceEstimate, 'costUsd' | 'costCny' | 'combinedCny'>; locale: string; usdToCny: number | null; t: AdviceCardProps['t']; inline?: boolean }) {
  const parts = formatCostParts(estimate, locale, usdToCny, t)
  const Tag = inline ? 'span' : 'strong'
  return <Tag className="dsh-advice-cost">{parts.map((part, index) => <span key={index}>{index > 0 ? ' · ' : ''}<span className="dsh-advice-amount">{part}</span></span>)}</Tag>
}

/** Hint for a successful response that still has no current-period estimate. */
export function adviceMissingHintKey(advice: Pick<AdviceSuccess, 'coverage' | 'sampleSize' | 'now'>): 'advice.emptyHint' | 'advice.unpricedHint' | 'advice.freeHint' {
  if (advice.coverage.status === 'unpriced') return 'advice.unpricedHint'
  if (advice.now === undefined && advice.sampleSize > 0) return 'advice.unpricedHint'
  if (advice.coverage.status === 'free') return 'advice.freeHint'
  return 'advice.emptyHint'
}

function RefreshButton({ loading, onRefresh, t }: { loading: boolean; onRefresh: () => void; t: AdviceCardProps['t'] }) {
  return (
    <button type="button" className="dsh-balance-refresh" disabled={loading} onClick={onRefresh}>
      {loading ? t('advice.loading') : t('advice.refresh')}
    </button>
  )
}

function AdviceNextStep({ compact, title, hint, loading, onRefresh, t }: {
  compact: boolean
  title: string
  hint: string
  loading: boolean
  onRefresh: () => void
  t: AdviceCardProps['t']
}) {
  return (
    <div className={`${compact ? 'dsh-advice-dock' : 'dsh-balance-status'} dsh-advice-guidance`} role="status">
      <p>{title}</p>
      <p className="dsh-advice-hint">{hint}</p>
      <RefreshButton loading={loading} onRefresh={onRefresh} t={t} />
    </div>
  )
}

/** Session-shaped next-turn estimates. Prompt text is never requested or rendered. */
export function AdviceCard({ sessionId, provider, model, loadAdvice, t, usdToCny = null, compact = false, hidden = false, onResult }: AdviceCardProps) {
  const [result, setResult] = useState<AdviceApiResponse>()
  const [loading, setLoading] = useState(true)
  const [refreshNonce, setRefreshNonce] = useState(0)
  const storedRate = useStoredRate()
  // A rate fixed by the plugin config cannot be replaced from the browser.
  const hostConfigured = result?.ok === true && result.usdToCnySource === 'config'
  const requestRate = hostConfigured ? null : storedRate

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    void loadAdvice({
      sessionId,
      ...(provider === undefined ? {} : { provider }),
      ...(model === undefined ? {} : { model }),
      ...(refreshNonce > 0 ? { forceRefresh: true } : {}),
      ...(requestRate === null ? {} : { usdToCny: requestRate }),
    }, controller.signal).then((value) => {
      if (!controller.signal.aborted) setResult(value)
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ ok: false, code: 'UPSTREAM_UNAVAILABLE', message: '' })
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => { controller.abort() }
  }, [loadAdvice, sessionId, provider, model, refreshNonce, requestRate])

  useEffect(() => { onResult?.(result) }, [result, onResult])

  const displayRate = usdToCny ?? (result?.ok === true ? result.usdToCny ?? null : null) ?? storedRate
  const rateEditor: BudgetRateEditor | undefined = hostConfigured ? undefined : { value: storedRate, onChange: writeStoredRate }
  const locale = t('locale.tag')
  const onRefresh = () => { setRefreshNonce(value => value + 1) }
  if (hidden) return null
  if (loading && result === undefined) {
    return <p className={compact ? 'dsh-advice-dock' : 'dsh-balance-status'} role="status">{t('advice.loading')}</p>
  }
  if (result === undefined || !result.ok) {
    return (
      <AdviceNextStep
        compact={compact}
        title={t('advice.unavailable')}
        hint={t('advice.unavailableHint')}
        loading={loading}
        onRefresh={onRefresh}
        t={t}
      />
    )
  }

  return compact
    ? <CompactAdvice advice={result} t={t} usdToCny={displayRate} locale={locale} loading={loading} onRefresh={onRefresh} rateEditor={rateEditor} />
    : <PanelAdvice advice={result} t={t} usdToCny={displayRate} locale={locale} loading={loading} onRefresh={onRefresh} rateEditor={rateEditor} />
}


/** Short Search/Fetch activity line; hidden when the session has no such calls. */
export function SearchFeesNote({ fees, t, locale, compact = false }: { fees?: SearchFeeSummary | undefined; t: AdviceCardProps['t']; locale: string; compact?: boolean }) {
  if (fees === undefined || fees.totalCalls === 0) return null
  const onlyFree = fees.billedCalls === 0 && fees.freeCalls > 0
  const cost = displayAmount(String(fees.costUsd), 'USD', locale)
  const text = onlyFree
    ? t('advice.searchFetchFreeNote')
    : t('advice.searchFetch', { billed: fees.billedCalls, free: fees.freeCalls, total: fees.totalCalls, cost })
  return <p className={compact ? 'dsh-advice-note dsh-advice-search-fees' : 'dsh-advice-meta dsh-advice-search-fees'}>{text}</p>
}

function CompactAdvice({ advice, t, usdToCny, locale, loading, onRefresh, rateEditor }: {
  rateEditor?: BudgetRateEditor | undefined
  advice: AdviceSuccess
  t: AdviceCardProps['t']
  usdToCny: number | null
  locale: string
  loading: boolean
  onRefresh: () => void
}) {
  if (advice.now === undefined) {
    return (
      <AdviceNextStep
        compact
        title={t('advice.noEstimate')}
        hint={t(adviceMissingHintKey(advice))}
        loading={loading}
        onRefresh={onRefresh}
        t={t}
      />
    )
  }
  const items: Array<[string, AdviceEstimate, boolean]> = [[t('advice.now'), advice.now, advice.cheapest === 'now']]
  if (advice.afterChange !== undefined) items.push([t('advice.afterChange'), advice.afterChange, advice.cheapest === 'after-change'])
  if (advice.fresh !== undefined) items.push([t('advice.fresh'), advice.fresh, advice.cheapest === 'fresh'])
  if (advice.compact !== undefined) items.push([t('advice.compact'), advice.compact, advice.cheapest === 'compact'])
  return (
    <div className="dsh-advice-dock">
      {items.map(([label, estimate, best], index) => (
        <span key={label} className="dsh-advice-item">
          {index > 0 ? ' · ' : ''}{label}: <CostText estimate={estimate} locale={locale} usdToCny={usdToCny} t={t} inline />{best ? <span className="dsh-advice-best"> {t('advice.cheapest')}</span> : null}
        </span>
      ))}
      {advice.cheapest !== undefined && advice.cheapestExcludesToolFee === true ? <div className="dsh-advice-note dsh-advice-cheapest-fee">{t('advice.cheapestExcludesToolFee')}</div> : null}
      {advice.budget === undefined ? null : <BudgetLine compact budget={advice.budget} t={t} locale={locale} rateEditor={rateEditorScope(advice) === 'session' ? rateEditor : undefined} appliedRate={rateEditorScope(advice) === 'session' ? appliedRateOf(advice) : undefined} />}
      {advice.dailyBudget === undefined ? null : <BudgetLine compact budget={advice.dailyBudget} daily={advice.dailyBudget} t={t} locale={locale} rateEditor={rateEditorScope(advice) === 'daily' ? rateEditor : undefined} appliedRate={rateEditorScope(advice) === 'daily' ? appliedRateOf(advice) : undefined} />}
      <SearchFeesNote compact fees={advice.searchFees} t={t} locale={locale} />
      <div className="dsh-advice-note">{t('advice.estimateOnly')}</div>
      <div className="dsh-advice-note dsh-advice-tool-hint">{t('advice.toolHint')}</div>
    </div>
  )
}

function EstimateRow({ label, estimate, t, usdToCny, locale, best = false }: {
  label: string
  best?: boolean
  estimate: AdviceEstimate
  t: AdviceCardProps['t']
  usdToCny: number | null
  locale: string
}) {
  return (
    <div className={best ? 'dsh-advice-row dsh-advice-row-best' : 'dsh-advice-row'}>
      <span>{label}{best ? <span className="dsh-advice-best"> {t('advice.cheapest')}</span> : null}</span>
      <CostText estimate={estimate} locale={locale} usdToCny={usdToCny} t={t} />
      <small>{estimate.provider} / {estimate.model} · {t(`advice.period.${estimate.period}` as DshBalanceLocaleKey)}</small>
    </div>
  )
}

function CacheBreakRow({ item, t, usdToCny, locale }: { item: CacheBreak; t: AdviceCardProps['t']; usdToCny: number | null; locale: string }) {
  const percent = (value: number) => `${Math.round(value * 100)}%`
  const extra = item.extraCostUsd !== undefined || item.extraCostCny !== undefined
  return (
    <li className="dsh-advice-break">
      {t('advice.cacheBreak', {
        time: formatClockTime(new Date(item.time), locale),
        model: item.model,
        before: percent(item.previousHitRatio),
        after: percent(item.hitRatio),
        cause: t(`advice.cacheBreakCause.${item.cause}` as DshBalanceLocaleKey),
      })}
      {extra ? <> · {t('advice.cacheBreakExtra')} <CostText inline estimate={{ costUsd: item.extraCostUsd ?? null, combinedCny: null, ...(item.extraCostCny === undefined ? {} : { costCny: item.extraCostCny }) }} locale={locale} usdToCny={usdToCny} t={t} /></> : null}
    </li>
  )
}

function CompactionRow({ item, t, usdToCny, locale }: { item: CompactionEvent; t: AdviceCardProps['t']; usdToCny: number | null; locale: string }) {
  const money = (usd: number | undefined, cny: number | undefined) => (
    <CostText inline estimate={{ costUsd: usd ?? null, combinedCny: null, ...(cny === undefined ? {} : { costCny: cny }) }} locale={locale} usdToCny={usdToCny} t={t} />
  )
  const premium = item.premiumUsd !== undefined || item.premiumCny !== undefined
  return (
    <li className="dsh-advice-break" data-compaction-status={item.status}>
      {t('advice.compaction', {
        time: formatClockTime(new Date(item.time), locale),
        model: item.model,
        before: displayTokens(item.promptBefore, locale),
        after: displayTokens(item.promptAfter, locale),
      })}
      {' · '}
      {t(`advice.compactionStatus.${item.status}` as DshBalanceLocaleKey, { turns: item.paybackTurns ?? 0, since: item.turnsSince })}
      {premium ? <> · {t('advice.compactionPremium')} {money(item.premiumUsd, item.premiumCny)}</> : null}
    </li>
  )
}

function budgetNeedsRate(budget: AdviceBudget | undefined): boolean {
  if (budget === undefined) return false
  return (budget.stepsUnknown ?? []).length > 0 || budget.spentPartial || budget.toolFeeExcluded === true
}

/** Which budget line carries the inline rate editor: the first one that could not judge something, else the session budget. */
function rateEditorScope(advice: AdviceSuccess): 'session' | 'daily' | undefined {
  if (advice.budget === undefined && advice.dailyBudget === undefined) return undefined
  if (budgetNeedsRate(advice.budget)) return 'session'
  if (budgetNeedsRate(advice.dailyBudget)) return 'daily'
  return advice.budget !== undefined ? 'session' : 'daily'
}

function appliedRateOf(advice: AdviceSuccess): { value: number; source: 'config' | 'request' } | undefined {
  return advice.usdToCny === undefined ? undefined : { value: advice.usdToCny, source: advice.usdToCnySource ?? 'config' }
}

interface BudgetRateEditor {
  value: number | null
  onChange: (value: number | null) => void
}

/**
 * Inline USD→CNY input inside a budget note, shown when the budget could not
 * judge or convert something without a rate. It stores the same browser
 * display rate as the Usage page; the plugin's `usdToCny` config still wins.
 */
function BudgetRateInput({ editor, t }: { editor: BudgetRateEditor; t: AdviceCardProps['t'] }) {
  const [text, setText] = useState(editor.value === null ? '' : String(editor.value))
  useEffect(() => { setText(editor.value === null ? '' : String(editor.value)) }, [editor.value])
  const invalid = text.trim() !== '' && !(Number(text) > 0 && Number(text) <= 1_000_000)
  return (
    <label className="dsh-advice-budget-rate" title={invalid ? t('rate.invalid') : t('advice.budget.rateHint')}>
      <span>{t('advice.budget.rateLabel')}</span>
      <input type="number" inputMode="decimal" min="0" step="any" value={text}
        aria-label={t('rate.usdToCny')} aria-invalid={invalid ? 'true' : undefined} data-invalid={invalid ? 'true' : undefined}
        onChange={event => {
          const next = event.target.value
          setText(next)
          const parsed = Number(next)
          if (next.trim() === '') editor.onChange(null)
          else if (parsed > 0 && parsed <= 1_000_000) editor.onChange(parsed)
        }} />
      {invalid ? <span className="dsh-advice-budget-rate-error">{t('rate.invalid')}</span> : null}
    </label>
  )
}

/** Remaining balance of a budget, or how far over the limit it is when spent exceeds it. */
export function budgetBalance(budget: Pick<AdviceBudget, 'remaining'>): { over: boolean; amount: number } {
  return budget.remaining < 0 ? { over: true, amount: -budget.remaining } : { over: false, amount: budget.remaining }
}

/** Soft budget status (session or daily across sessions) plus the step that still fits; advice only. */
function BudgetLine({ budget, t, locale, compact = false, daily, rateEditor, appliedRate }: {
  budget: AdviceBudget
  t: AdviceCardProps['t']
  locale: string
  compact?: boolean
  /** Set for the daily budget across all sessions. */
  daily?: Pick<AdviceDailyBudget, 'timeZone' | 'date' | 'skippedSessions'>
  /** Browser display-rate editor; omitted when the plugin config fixes `usdToCny`. */
  rateEditor?: BudgetRateEditor | undefined
  /** Rate the Host applied to this advice, if any. */
  appliedRate?: { value: number; source: 'config' | 'request' } | undefined
}) {
  const money = (value: number) => displayAmount(String(value), budget.currency, locale)
  const share = `${Math.round(budget.usedShare * 100)}%`
  const stepName = (step: AdviceStep) => t(`advice.step.${step}` as DshBalanceLocaleKey)
  const balance = budgetBalance(budget)
  const values = { spent: money(budget.spent), limit: money(budget.limit), share, remaining: money(balance.amount) }
  const head = daily === undefined
    ? t(balance.over ? 'advice.budget.over' : 'advice.budget', values)
    : t(balance.over ? 'advice.dailyBudget.over' : 'advice.dailyBudget', { ...values, date: daily.date, timeZone: daily.timeZone })
  const level = t(`advice.budget.level.${budget.level}` as DshBalanceLocaleKey)
  const unknown = budget.stepsUnknown ?? []
  const needsRate = unknown.length > 0 || budget.spentPartial || budget.toolFeeExcluded === true
  const detail = budget.level === 'ok' ? null
    : budget.stepsWithinBudget.length === 0 ? t(unknown.length > 0 ? 'advice.budget.noneJudged' : 'advice.budget.none')
      : t('advice.budget.fits', { steps: budget.stepsWithinBudget.map(stepName).join(' · ') })
  return (
    <div className={compact ? 'dsh-advice-note dsh-advice-budget' : 'dsh-advice-budget'} data-budget-level={budget.level} data-budget-scope={daily === undefined ? 'session' : 'daily'}>
      <p className="dsh-advice-meta">
        {head} · <strong>{level}</strong>{budget.spentPartial ? ` ${t('advice.budget.partial')}` : ''}
      </p>
      {daily !== undefined && daily.skippedSessions > 0 ? (
        <p className="dsh-advice-meta">{t('advice.dailyBudget.skipped', { count: daily.skippedSessions })}</p>
      ) : null}
      {detail === null ? null : <p className="dsh-advice-meta">{detail}</p>}
      {budget.suggested === undefined || budget.suggestedCost === undefined ? null : (
        <p className="dsh-advice-meta">{t('advice.budget.suggest', { step: stepName(budget.suggested), cost: money(budget.suggestedCost) })}</p>
      )}
      {unknown.length === 0 ? null : (
        <p className="dsh-advice-meta dsh-advice-budget-unknown">{t('advice.budget.unknownSteps', { steps: unknown.map(stepName).join(' · ') })}</p>
      )}
      {budget.toolFeeExcluded === true ? <p className="dsh-advice-meta dsh-advice-budget-fee">{t('advice.budget.toolFeeExcluded')}</p> : null}
      {rateEditor === undefined ? null : needsRate || appliedRate?.source === 'request' ? (
        <BudgetRateInput editor={rateEditor} t={t} />
      ) : null}
      {appliedRate?.source === 'request' ? (
        <p className="dsh-advice-meta dsh-advice-budget-rate-note">{t('advice.budget.rateApplied', { rate: String(appliedRate.value) })}</p>
      ) : null}
    </div>
  )
}

/** One-line accuracy summary of the advisor's method on this session's past turns. */
function BacktestLine({ backtest, t }: { backtest: AdviceBacktest; t: AdviceCardProps['t'] }) {
  const percent = (value: number) => `${Math.round(value * 100)}%`
  const bias = Math.abs(backtest.bias) < 0.05 ? 'even' : backtest.bias < 0 ? 'low' : 'high'
  return (
    <p className="dsh-advice-meta dsh-advice-backtest" data-backtest-band={backtest.band}>
      {t('advice.backtest', { error: percent(backtest.medianAbsError), count: backtest.samples, close: percent(backtest.withinBand) })}
      {' · '}{t(`advice.backtestBand.${backtest.band}` as DshBalanceLocaleKey)}
      {' · '}{t(`advice.backtestBias.${bias}` as DshBalanceLocaleKey, { bias: percent(Math.abs(backtest.bias)) })}
    </p>
  )
}

function PanelAdvice({ advice, t, usdToCny, locale, loading, onRefresh, rateEditor }: {
  rateEditor?: BudgetRateEditor | undefined
  advice: AdviceSuccess
  t: AdviceCardProps['t']
  usdToCny: number | null
  locale: string
  loading: boolean
  onRefresh: () => void
}) {
  // A context shrink already explained by a compaction row is not listed twice.
  const compacted = new Set(advice.compactions.map(item => `${item.sessionId}:${item.seq}`))
  const shownBreaks = advice.cacheBreaks.filter(item => !(item.cause === 'context-shrink' && compacted.has(`${item.sessionId}:${item.seq}`)))
  const nextChange = advice.nextChangeAt === null ? undefined : formatClockTime(new Date(advice.nextChangeAt), locale)
  return (
    <section className="dsh-advice-card" aria-labelledby="dsh-advice-title">
      <div className="dsh-advice-card-head">
        <h3 id="dsh-advice-title" className="dsh-balance-heading">{t('advice.title')}</h3>
        <p className="dsh-balance-copy">{t('advice.copy')}</p>
        <p className="dsh-advice-note dsh-advice-tool-hint">{t('advice.toolHint')}</p>
      </div>
      <p className="dsh-advice-meta">
        {t(`advice.period.${advice.currentPeriod}` as DshBalanceLocaleKey)}
        {nextChange === undefined ? '' : ` · ${t('advice.nextChange', { time: nextChange })}`}
        {` · ${t('advice.sample', { count: advice.sampleSize, limit: advice.sampleLimit })}`}
      </p>
      {advice.backtest === undefined ? null : <BacktestLine backtest={advice.backtest} t={t} />}
      {advice.budget === undefined ? null : <BudgetLine budget={advice.budget} t={t} locale={locale} rateEditor={rateEditorScope(advice) === 'session' ? rateEditor : undefined} appliedRate={rateEditorScope(advice) === 'session' ? appliedRateOf(advice) : undefined} />}
      {advice.dailyBudget === undefined ? null : <BudgetLine budget={advice.dailyBudget} daily={advice.dailyBudget} t={t} locale={locale} rateEditor={rateEditorScope(advice) === 'daily' ? rateEditor : undefined} appliedRate={rateEditorScope(advice) === 'daily' ? appliedRateOf(advice) : undefined} />}
      <SearchFeesNote fees={advice.searchFees} t={t} locale={locale} />
      {advice.tokenShape === null ? null : (
        <p className="dsh-advice-meta">{t('advice.shape', {
          input: displayTokens(advice.tokenShape.inputTokens, locale),
          output: displayTokens(advice.tokenShape.outputTokens, locale),
          cacheHit: displayTokens(advice.tokenShape.cacheReadTokens, locale),
          cacheWrite: displayTokens(advice.tokenShape.cacheWriteTokens, locale),
        })}</p>
      )}
      {advice.now === undefined ? (
        <div className="dsh-advice-guidance" role="status">
          <p className="dsh-advice-meta">{t('advice.noEstimate')}</p>
          <p className="dsh-advice-meta dsh-advice-hint">{t(adviceMissingHintKey(advice))}</p>
          <RefreshButton loading={loading} onRefresh={onRefresh} t={t} />
        </div>
      ) : <EstimateRow best={advice.cheapest === 'now'} label={t('advice.now')} estimate={advice.now} t={t} usdToCny={usdToCny} locale={locale} />}
      {advice.afterChange === undefined ? null : <EstimateRow best={advice.cheapest === 'after-change'} label={t('advice.afterChange')} estimate={advice.afterChange} t={t} usdToCny={usdToCny} locale={locale} />}
      {advice.fresh === undefined ? null : <EstimateRow best={advice.cheapest === 'fresh'} label={t('advice.fresh')} estimate={advice.fresh} t={t} usdToCny={usdToCny} locale={locale} />}
      {advice.compact === undefined ? null : <EstimateRow best={advice.cheapest === 'compact'} label={t('advice.compact')} estimate={advice.compact} t={t} usdToCny={usdToCny} locale={locale} />}
      {advice.cheapest !== undefined && advice.cheapestExcludesToolFee === true ? <p className="dsh-advice-meta dsh-advice-cheapest-fee">{t('advice.cheapestExcludesToolFee')}</p> : null}
      {advice.cacheSavings === undefined ? null : (
        <div className="dsh-advice-row">
          <span>{t('advice.cacheSavings')}</span>
          <CostText estimate={{ costUsd: advice.cacheSavings.costUsd, combinedCny: advice.cacheSavings.combinedCny, ...(advice.cacheSavings.costCny === undefined ? {} : { costCny: advice.cacheSavings.costCny }) }} locale={locale} usdToCny={usdToCny} t={t} />
        </div>
      )}
      {advice.alternatives.length > 0 ? (
        <div className="dsh-advice-alternatives">
          {advice.alternatives.map(item => (
            <EstimateRow key={`${item.provider}:${item.model}:${item.pricingVersion}`} label={t('advice.alternative')} estimate={item} t={t} usdToCny={usdToCny} locale={locale} />
          ))}
        </div>
      ) : null}
      {advice.compactions.length > 0 ? (
        <div className="dsh-advice-breaks">
          <p className="dsh-advice-meta"><strong>{t('advice.compactions')}</strong></p>
          <ul className="dsh-advice-caveats">
            {advice.compactions.map(item => <CompactionRow key={`${item.sessionId}:${item.seq}`} item={item} t={t} usdToCny={usdToCny} locale={locale} />)}
          </ul>
        </div>
      ) : null}
      {shownBreaks.length > 0 ? (
        <div className="dsh-advice-breaks">
          <p className="dsh-advice-meta"><strong>{t('advice.cacheBreaks')}</strong></p>
          <ul className="dsh-advice-caveats">
            {shownBreaks.map(item => <CacheBreakRow key={`${item.sessionId}:${item.seq}`} item={item} t={t} usdToCny={usdToCny} locale={locale} />)}
          </ul>
        </div>
      ) : null}
      <p className="dsh-advice-meta">{t(`advice.coverage.${advice.coverage.status}` as DshBalanceLocaleKey, {
        priced: advice.coverage.pricedRequests,
        unpriced: advice.coverage.unpricedRequests,
        requests: advice.coverage.requests,
      })}</p>
      {advice.coverage.catalog.length > 0 ? (
        <p className="dsh-advice-meta">{t('advice.catalog', { versions: advice.coverage.catalog.map(item => `${item.provider} ${item.pricingVersion}`).join(' · ') })}</p>
      ) : null}
      <ul className="dsh-advice-caveats">
        {advice.caveats.map(key => <li key={key}>{t(`advice.caveat.${key}` as DshBalanceLocaleKey)}</li>)}
      </ul>
    </section>
  )
}
