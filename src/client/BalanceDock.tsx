import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { AdviceCard, cheapestStepOf, budgetAlertOf, latestCacheBreakOf } from './AdviceCard.tsx'
import type { BudgetAlert } from './AdviceCard.tsx'
import type { AdviceLoadOptions } from './AdviceCard.tsx'
import type { AdviceApiResponse, AdviceStep } from '../advice.ts'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ModelDirectoryState } from '@deepseek-ai/dsh-client-ui-model-selection/client'
import { findBalanceProvider } from '../providers.ts'
import type { BalanceProviderId } from '../providers.ts'
import type { BalanceApiResponse } from '../types.ts'
import { displayAmount, formatClockTime, formatRunwayPhrase } from './format.ts'
import type { DshBalanceLocaleKey, LOCALE_NS } from './locales.ts'
import { isPeakHour, nextPeriodChange, PEAK_EFFECTIVE_FROM } from './pricing.ts'

const REFRESH_INTERVAL_MS = 60_000
const PEAK_TICK_MS = 30_000

/** sessionStorage key for the composer-dock advisor open/closed state. */
const ADVICE_DOCK_STORAGE_KEY = 'dsh-balance:advice-dock-open'

/** Read whether the composer-dock advisor was left open in this tab. */
export function readAdviceDockOpen(): boolean {
  try {
    return globalThis.sessionStorage?.getItem(ADVICE_DOCK_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

/** Persist the composer-dock advisor open/closed state for this tab. */
export function writeAdviceDockOpen(open: boolean): void {
  try {
    if (open) globalThis.sessionStorage?.setItem(ADVICE_DOCK_STORAGE_KEY, '1')
    else globalThis.sessionStorage?.removeItem(ADVICE_DOCK_STORAGE_KEY)
  } catch {
    // Private-mode or disabled storage: the state applies to this mount only.
  }
}

export interface BalanceDockInjected {
  selection: {
    store: Pick<SnapshotStore<Pick<ModelDirectoryState, 'current' | 'status'>>, 'subscribe' | 'getSnapshot'>
    load: () => Promise<unknown>
  }
  loadBalance: (forceRefresh: boolean, signal: AbortSignal, provider: BalanceProviderId) => Promise<BalanceApiResponse>
  loadAdvice?: (options: AdviceLoadOptions, signal: AbortSignal) => Promise<AdviceApiResponse>
}

export type BalanceDockProps = PropsRuntime<'conversation.composer.dock'>
  & InjectFace<BalanceDockInjected>
  & PropsLocale<typeof LOCALE_NS>

/** Compact ambient balance readout below the active-session composer card. */
export function BalanceDock({ selection, loadBalance, loadAdvice, t, sessionId }: BalanceDockProps) {
  const snapshot = useSyncExternalStore(selection.store.subscribe, selection.store.getSnapshot)
  useEffect(() => {
    if (selection.store.getSnapshot().status === 'idle') void selection.load().catch(() => {})
  }, [selection])
  const current = snapshot.current
  const provider = current === null ? undefined : findBalanceProvider(current.provider)
  return <ProviderBalanceDock key={`${sessionId}:${current?.provider ?? ''}`} provider={provider?.id}
    providerName={provider?.name ?? current?.provider} model={current?.model} loadBalance={loadBalance}
    loadAdvice={loadAdvice} sessionId={sessionId} t={t} />
}

function dockBudgetKey(alert: BudgetAlert): DshBalanceLocaleKey {
  if (alert.scope === 'daily') return alert.level === 'over' ? 'advice.dockDailyBudgetOver' : 'advice.dockDailyBudgetNear'
  return alert.level === 'over' ? 'advice.dockBudgetOver' : 'advice.dockBudgetNear'
}

function ProviderBalanceDock({ provider, providerName, model, loadBalance, loadAdvice, sessionId, t }: {
  provider: BalanceProviderId | undefined
  providerName: string | undefined
  model: string | undefined
  loadBalance: BalanceDockInjected['loadBalance']
  loadAdvice: BalanceDockInjected['loadAdvice']
  sessionId: BalanceDockProps['sessionId']
  t: BalanceDockProps['t']
}) {
  const [result, setResult] = useState<BalanceApiResponse>()
  const [now, setNow] = useState(() => new Date())
  const [adviceOpen, setAdviceOpen] = useState(readAdviceDockOpen)
  const [cheapest, setCheapest] = useState<AdviceStep>()
  const [cacheBroke, setCacheBroke] = useState(false)
  const [budgetAlert, setBudgetAlert] = useState<BudgetAlert>()
  const onAdviceResult = useCallback((value: AdviceApiResponse | undefined) => {
    // Keep the last known step while a refresh is pending so the toggle does not flicker.
    if (value === undefined) return
    setCheapest(cheapestStepOf(value))
    setCacheBroke(latestCacheBreakOf(value) !== undefined)
    setBudgetAlert(budgetAlertOf(value))
  }, [])

  useEffect(() => {
    if (typeof document === 'undefined') {
      const timer = setInterval(() => setNow(new Date()), PEAK_TICK_MS)
      return () => clearInterval(timer)
    }
    let timer: number | undefined
    const sync = () => {
      setNow(new Date())
      if (document.visibilityState === 'visible' && timer === undefined) {
        timer = window.setInterval(() => setNow(new Date()), PEAK_TICK_MS)
      } else if (document.visibilityState !== 'visible' && timer !== undefined) {
        window.clearInterval(timer)
        timer = undefined
      }
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    window.addEventListener('focus', sync)
    return () => {
      if (timer !== undefined) window.clearInterval(timer)
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('focus', sync)
    }
  }, [])

  useEffect(() => {
    if (provider === undefined || !findBalanceProvider(provider)?.supportsBalance) return
    let controller: AbortController | undefined

    const load = () => {
      controller?.abort()
      controller = new AbortController()
      const signal = controller.signal
      void loadBalance(false, signal, provider).then((value) => {
        if (!signal.aborted) setResult(value)
      }).catch(() => {
        if (!signal.aborted) {
          setResult({ ok: false, code: 'UPSTREAM_UNAVAILABLE', message: '' })
        }
      })
    }

    if (typeof document === 'undefined') {
      load()
      const timer = setInterval(load, REFRESH_INTERVAL_MS)
      return () => { clearInterval(timer); controller?.abort() }
    }
    let timer: number | undefined
    const sync = () => {
      if (document.visibilityState === 'visible') {
        load()
        if (timer === undefined) timer = window.setInterval(load, REFRESH_INTERVAL_MS)
      } else if (timer !== undefined) {
        window.clearInterval(timer)
        timer = undefined
        controller?.abort()
      }
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    window.addEventListener('focus', sync)
    return () => {
      if (timer !== undefined) window.clearInterval(timer)
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('focus', sync)
      controller?.abort()
    }
  }, [loadBalance, provider])

  const summary = useMemo(() => {
    if (providerName === undefined) return t('dock.noSelection')
    if (provider === undefined) return t('error.UNSUPPORTED_PROVIDER')
    if (!findBalanceProvider(provider)?.supportsBalance) return t('dock.usageOnly')
    if (result === undefined) return t('dock.loading')
    if (!result.ok) return t('dock.unavailable')
    if (result.balanceInfos.length === 0) return t('dock.empty')
    return result.balanceInfos
      .map(info => {
        const amount = `${info.currency} ${displayAmount(info.totalBalance, info.currency, t('locale.tag'))}`
        const runway = result.runway?.find(item => item.currency.toUpperCase() === info.currency.toUpperCase())
        if (runway?.status !== 'ok' || runway.daysLeft === undefined) return amount
        return `${amount} · ${t('dock.runway', { label: formatRunwayPhrase(runway.daysLeft, t) })}`
      })
      .join(' · ')
  }, [result, t, provider, providerName])

  const state = provider === undefined || !findBalanceProvider(provider)?.supportsBalance ? 'unknown'
    : result === undefined ? 'loading'
      : !result.ok ? 'error'
        : result.isAvailable === null ? 'unknown'
          : result.isAvailable ? 'available' : 'empty'
  const accessibleState = result?.ok === true && result.isAvailable !== null
    ? t(result.isAvailable ? 'balance.available' : 'balance.unavailable') : undefined
  const label = providerName === undefined ? t('nav.balance')
    : t(provider !== undefined && !findBalanceProvider(provider)?.supportsBalance ? 'dock.usageLabel' : 'dock.label', { provider: providerName })

  const lowBalance = result?.ok === true && (result.lowBalance?.length ?? 0) > 0
  const pricingActive = provider === 'deepseek' && now.getTime() >= PEAK_EFFECTIVE_FROM
  const isPeak = pricingActive && isPeakHour(now)
  const periodLabel = pricingActive ? t(isPeak ? 'pricing.peak' : 'pricing.offPeak') : undefined
  const periodTitle = pricingActive
    ? t(isPeak ? 'pricing.peakHint' : 'pricing.offPeakHint', {
        time: formatClockTime(nextPeriodChange(now), t('locale.tag')),
      })
    : undefined

  return (
    <div className="dsh-balance-dock-shell">
      <div
        className="dsh-balance-dock"
        role="status"
        aria-live="polite"
        title={periodTitle}
        aria-label={`${label}${model === undefined ? '' : ` / ${model}`}: ${summary}${accessibleState === undefined ? '' : `. ${accessibleState}`}${periodLabel === undefined ? '' : `. ${periodLabel}`}${lowBalance ? `. ${t('dock.lowBalance')}` : ''}`}
      >
        <span className="dsh-balance-dock-dot" data-state={state} data-peak={isPeak ? 'true' : undefined} data-low={lowBalance ? 'true' : undefined} aria-hidden="true" />
        <span>{label}</span>
        {model === undefined ? null : <code className="dsh-balance-dock-model" title={model}>{model}</code>}
        <span className="dsh-balance-dock-separator" aria-hidden="true">|</span>
        <span className="dsh-balance-dock-value">{summary}</span>
      </div>
      {loadAdvice === undefined ? null : <>
        <button type="button" className="dsh-balance-dock-advice-toggle" aria-expanded={adviceOpen} data-cache-break={cacheBroke && !adviceOpen ? 'true' : undefined}
          onClick={() => {
            setAdviceOpen(open => {
              const next = !open
              writeAdviceDockOpen(next)
              return next
            })
          }}>
          {adviceOpen ? t('advice.dockCollapse')
            : cheapest === undefined ? t('advice.dockToggle')
              : t('advice.dockToggleCheapest', { step: t(`advice.step.${cheapest}` as DshBalanceLocaleKey) })}
          {cacheBroke && !adviceOpen ? <span className="dsh-balance-dock-break"> · {t('advice.dockCacheBroke')}</span> : null}
          {budgetAlert !== undefined && !adviceOpen ? <span className="dsh-balance-dock-budget" data-budget-level={budgetAlert.level} data-budget-scope={budgetAlert.scope}> · {t(dockBudgetKey(budgetAlert))}</span> : null}
        </button>
        <AdviceCard compact hidden={!adviceOpen} onResult={onAdviceResult} sessionId={String(sessionId)} {...(provider === undefined ? {} : { provider })} {...(model === undefined ? {} : { model })} loadAdvice={loadAdvice} t={t} />
      </>}
    </div>
  )
}
