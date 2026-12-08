import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import { UsagePage, UsagePanelIcon } from './UsagePage.tsx'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type { BalanceApiResponse, ModelsApiResponse } from '../types.ts'
import type { BalanceProviderId } from '../providers.ts'
import { BALANCE_ROUTE, MODELS_ROUTE } from '../types.ts'
import { USAGE_ROUTE } from '../billing.ts'
import type { UsageApiResponse } from '../billing.ts'
import { ADVICE_ROUTE } from '../advice.ts'
import type { AdviceApiResponse } from '../advice.ts'
import type { AdviceLoadOptions } from './AdviceCard.tsx'
import { BalanceDock } from './BalanceDock.tsx'
import type { BalanceDockInjected } from './BalanceDock.tsx'
import { DeepSeekPanel } from './DeepSeekPanel.tsx'
import type { DeepSeekPanelInjected } from './DeepSeekPanel.tsx'
import { BillingView } from './BillingTab.tsx'
import type { UsageLoadOptions, UsageTabInjected } from './BillingTab.tsx'
import { en, LOCALE_NS, zh } from './locales.ts'
import { zhTW } from './locales-zh-tw.ts'
import { balanceStyles } from './styles.ts'

export type { UsagePageProps } from './UsagePage.tsx'
export type { BalanceTabInjected, BalanceTabProps } from './BalanceTab.tsx'
export type { BalanceDockInjected, BalanceDockProps } from './BalanceDock.tsx'
export type { DeepSeekPanelInjected, DeepSeekPanelProps } from './DeepSeekPanel.tsx'
export type { ModelsTabInjected, ModelsTabProps } from './ModelsTab.tsx'
export type { UsageLoadOptions, UsageTabInjected, BillingOverviewProps, BillingViewProps } from './BillingTab.tsx'
export type { AdviceCardProps, AdviceLoadOptions } from './AdviceCard.tsx'

export const inject = ['slots', 'locale', 'modelDirectories']

async function loadBalance(forceRefresh: boolean, signal: AbortSignal, provider: BalanceProviderId = 'deepseek'): Promise<BalanceApiResponse> {
  const params = new URLSearchParams({ provider })
  if (forceRefresh) params.set('refresh', '1')
  const url = `${BALANCE_ROUTE}?${params}`
  const response = await fetch(url, {
    method: 'GET',
    headers: { accept: 'application/json' },
    cache: 'no-store',
    signal,
  })
  const value: unknown = await response.json()
  if (typeof value !== 'object' || value === null || !('ok' in value) || typeof value.ok !== 'boolean') {
    throw new Error('余额插件收到了无法识别的 Host 响应')
  }
  return value as BalanceApiResponse
}

async function loadModels(forceRefresh: boolean, signal: AbortSignal, provider: BalanceProviderId = 'deepseek'): Promise<ModelsApiResponse> {
  const params = new URLSearchParams({ provider })
  if (forceRefresh) params.set('refresh', '1')
  const url = `${MODELS_ROUTE}?${params}`
  const response = await fetch(url, {
    method: 'GET',
    headers: { accept: 'application/json' },
    cache: 'no-store',
    signal,
  })
  const value: unknown = await response.json()
  if (typeof value !== 'object' || value === null || !('ok' in value) || typeof value.ok !== 'boolean') {
    throw new Error('模型插件收到了无法识别的 Host 响应')
  }
  return value as ModelsApiResponse
}

async function loadUsage(options: UsageLoadOptions, signal: AbortSignal): Promise<UsageApiResponse> {
  const params = new URLSearchParams({
    scope: options.scope,
    timeZone: options.timeZone,
  })
  if (options.provider !== undefined) params.set('provider', options.provider)
  if (options.sessionId !== undefined) params.set('sessionId', options.sessionId)
  if (options.from !== undefined) params.set('from', options.from)
  if (options.to !== undefined) params.set('to', options.to)
  if (options.forceRefresh === true) params.set('refresh', '1')
  const response = await fetch(`${USAGE_ROUTE}?${params.toString()}`, {
    method: 'GET',
    headers: { accept: 'application/json' },
    cache: 'no-store',
    signal,
  })
  const value: unknown = await response.json()
  if (typeof value !== 'object' || value === null || !('ok' in value) || typeof value.ok !== 'boolean') {
    throw new Error('消费统计插件收到了无法识别的 Host 响应')
  }
  return value as UsageApiResponse
}


async function loadAdvice(options: AdviceLoadOptions, signal: AbortSignal): Promise<AdviceApiResponse> {
  const params = new URLSearchParams({ session: options.sessionId })
  if (options.provider !== undefined) params.set('provider', options.provider)
  if (options.model !== undefined) params.set('model', options.model)
  if (options.forceRefresh === true) params.set('refresh', '1')
  if (options.usdToCny !== undefined) params.set('usdToCny', String(options.usdToCny))
  const response = await fetch(`${ADVICE_ROUTE}?${params.toString()}`, {
    method: 'GET',
    headers: { accept: 'application/json' },
    cache: 'no-store',
    signal,
  })
  const value: unknown = await response.json()
  if (typeof value !== 'object' || value === null || !('ok' in value) || typeof value.ok !== 'boolean') {
    throw new Error('下轮估算插件收到了无法识别的 Host 响应')
  }
  return value as AdviceApiResponse
}

/** Register native navigation, settings, and conversation surfaces. */
export function apply(ctx: ClientContext): void {
  ctx.effect(
    () => ctx.locale.register(LOCALE_NS, { zh, en, 'zh-tw': zhTW }),
    'dsh-balance: dictionaries',
  )
  ctx.effect(
    () => ctx.locale.addLanguage({ id: 'zh-tw', label: '繁體中文', fallback: 'zh' }),
    'dsh-balance: zh-TW language',
  )
  const t = ctx.locale.bind(LOCALE_NS)

  ctx.effect(() => {
    const style = document.createElement('style')
    style.dataset.plugin = 'dsh-balance'
    style.dataset.pluginCss = 'dsh-balance/styles'
    style.textContent = balanceStyles
    document.head.append(style)
    return () => { style.remove() }
  }, 'dsh-balance: styles')

  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: 'dsh-usage',
    locale: LOCALE_NS,
    inject: (): UsageTabInjected => ({ loadUsage, loadAdvice, directoryFor: sessionId => ctx.modelDirectories.directoryFor(sessionId as SessionId) }),
  }, UsagePage))

  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: 'dsh-usage',
    order: 10,
    label: () => t('nav.usage'),
    locale: LOCALE_NS,
  }, UsagePanelIcon))

  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'deepseek-balance',
    order: 21,
    label: () => t('nav.balance'),
    locale: LOCALE_NS,
    inject: (): DeepSeekPanelInjected => ({ loadBalance, loadModels, loadUsage }),
  }, DeepSeekPanel))

  ctx.slots.inject('conversation.view', () => ctx.slots.register({
    name: 'conversation.view',
    id: 'deepseek-billing',
    order: 30,
    label: () => t('billing.tab'),
    locale: LOCALE_NS,
    inject: (): UsageTabInjected => ({ loadUsage, loadAdvice, directoryFor: sessionId => ctx.modelDirectories.directoryFor(sessionId as SessionId) }),
  }, BillingView))

  ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
    name: 'conversation.composer.dock',
    id: 'deepseek-balance',
    order: 10,
    locale: LOCALE_NS,
    inject: (sessionId): BalanceDockInjected => ({ loadBalance, loadAdvice, selection: ctx.modelDirectories.directoryFor(sessionId) }),
  }, BalanceDock))
}
