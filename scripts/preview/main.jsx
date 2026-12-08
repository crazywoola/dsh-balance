import React from 'react'
import { createRoot } from 'react-dom/client'
import { useState } from 'react'
import { Dropdown } from '../../src/client/Dropdown.tsx'
import { BalanceDock } from '../../src/client/BalanceDock.tsx'
import { UsagePage } from '../../src/client/UsagePage.tsx'
import { BillingView } from '../../src/client/BillingTab.tsx'
import { DeepSeekPanel } from '../../src/client/DeepSeekPanel.tsx'
import { balanceStyles } from '../../src/client/styles.ts'
import { en, zh } from '../../src/client/locales.ts'
import { zhTW } from '../../src/client/locales-zh-tw.ts'
import { aggregateBilling } from '../../src/billing.ts'

const params = new URLSearchParams(location.search)
const lang = params.get('lang')
const locale = lang === 'en' ? en : lang === 'zh-tw' ? { ...zh, ...zhTW } : zh
const state = params.get('state')
const dense = params.get('dense') === '1'
document.documentElement.lang = locale['locale.tag']
document.documentElement.dataset.theme = params.get('theme') ?? 'light'
const t = (key, values = {}) => Object.entries(values).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), locale[key] ?? key)
const style = document.createElement('style')
style.textContent = balanceStyles
document.head.append(style)
const fetchedAt = new Date().toISOString()
const loadBalance = async (refresh, signal, provider = 'deepseek') => {
  await new Promise(resolve => setTimeout(resolve, state === 'loading' ? 60_000 : 300))
  signal.throwIfAborted()
  if (state === 'missing') return { ok: false, code: 'MISSING_API_KEY', message: '' }
  if (state === 'error') return { ok: false, code: 'UPSTREAM_TIMEOUT', message: '' }
  const history = [
    { fetchedAt: new Date(Date.now() - 10 * 86_400_000).toISOString(), isAvailable: true, balances: [{ currency: 'CNY', totalBalance: '210.00' }, { currency: 'USD', totalBalance: '32.00' }] },
    { fetchedAt: new Date(Date.now() - 8 * 86_400_000).toISOString(), isAvailable: true, balances: [{ currency: 'CNY', totalBalance: '198.40' }, { currency: 'USD', totalBalance: '29.80' }] },
    { fetchedAt: new Date(Date.now() - 2 * 86_400_000).toISOString(), isAvailable: true, balances: [{ currency: 'CNY', totalBalance: '142.00' }, { currency: 'USD', totalBalance: '20.10' }] },
    { fetchedAt, isAvailable: true, balances: [{ currency: 'CNY', totalBalance: '128.50' }, { currency: 'USD', totalBalance: '18.25' }] },
  ]
  return {
    ok: true, provider, fetchedAt, source: refresh ? 'live' : 'cache',
    isAvailable: provider === 'stepfun' ? null : true,
    ...(provider === 'stepfun' ? { accountType: params.get('account') === 'postpaid' ? 'postpaid' : 'prepaid' } : {}),
    balanceInfos: state === 'empty' ? [] : provider === 'stepfun'
      ? [{ currency: 'CNY', totalBalance: params.get('amount') ?? '256.80', totalCashBalance: '500', totalVoucherBalance: '26' }]
      : [{ currency: 'CNY', totalBalance: '128.50', toppedUpBalance: '120', grantedBalance: '8.50' }, { currency: 'USD', totalBalance: '18.25', toppedUpBalance: '17', grantedBalance: '1.25' }],
    ...(state === 'empty' ? {} : {
      history,
      runway: provider === 'stepfun'
        ? [{ currency: 'CNY', status: 'no-spend' }]
        : [
          { currency: 'CNY', status: 'ok', daysLeft: 15.8, burnPerDay: 8.15, windowStart: history[0].fetchedAt, windowEnd: fetchedAt, peakDaysLeft: 9.2, offPeakDaysLeft: 24.5, currentPeriod: 'peak' },
          { currency: 'USD', status: 'ok', daysLeft: 13.3, burnPerDay: 1.37, windowStart: history[0].fetchedAt, windowEnd: fetchedAt, peakDaysLeft: 7.8, offPeakDaysLeft: 21.4, currentPeriod: 'peak' },
        ],
    }),
  }
}
const loadAdvice = async () => {
  await new Promise(resolve => setTimeout(resolve, 200))
  const adviceState = params.get('advice')
  if (adviceState === 'error') return { ok: false, code: 'UPSTREAM_UNAVAILABLE', message: '' }
  if (adviceState === 'empty' || adviceState === 'unpriced') {
    const unpriced = adviceState === 'unpriced'
    return {
      ok: true, estimateOnly: true, sessionId: 'preview', fetchedAt, currentPeriod: 'peak', nextChangeAt: null,
      sampleSize: 0, sampleLimit: 8, tokenShape: null, alternatives: [], cacheBreaks: [], compactions: [],
      coverage: unpriced
        ? { status: 'unpriced', pricedRequests: 0, unpricedRequests: 3, requests: 3, catalog: [] }
        : { status: 'empty', pricedRequests: 0, unpricedRequests: 0, requests: 0, catalog: [] },
      caveats: unpriced ? ['estimate-not-a-bill', 'no-priced-sample', 'unpriced-omitted'] : ['estimate-not-a-bill', 'no-priced-sample'],
    }
  }
  const estimate = (provider, model, costUsd, costCny, period = 'peak') => ({ provider, model, costUsd, ...(costCny === undefined ? {} : { costCny }), combinedCny: costUsd === null ? costCny ?? null : costUsd * 7.2 + (costCny ?? 0), period, pricingVersion: '2026-11' })
  return { ok: true, estimateOnly: true, sessionId: 'preview', fetchedAt, currentPeriod: 'peak', nextChangeAt: new Date(Date.now() + 3_600_000).toISOString(),
    sampleSize: 8, sampleLimit: 8, tokenShape: { inputTokens: 123456, outputTokens: 7890, cacheReadTokens: 1234567, cacheWriteTokens: 0 },
    now: estimate('deepseek-official', 'deepseek-v4-pro', 0.012345, undefined),
    afterChange: estimate('deepseek-official', 'deepseek-v4-pro', 0.006172, undefined, 'off-peak'),
    fresh: estimate('deepseek-official', 'deepseek-v4-pro', 0.054321, undefined),
    compact: estimate('deepseek-official', 'deepseek-v4-pro', 0.0298, undefined),
    cacheBreaks: [{ sessionId: 'preview', seq: 41, turn: 12, step: 1, time: fetchedAt, provider: 'deepseek-official', model: 'deepseek-v4-pro', cause: 'prefix-change', latest: true, avoidable: true, previousHitRatio: 0.94, hitRatio: 0.02, extraCostUsd: 0.0187 }],
    compactions: [{ sessionId: 'preview', seq: 33, turn: 9, time: fetchedAt, provider: 'deepseek-official', model: 'deepseek-v4-pro', promptBefore: 182400, promptAfter: 31200, status: 'recovering', turnsSince: 3, paybackTurns: 7, premiumUsd: 0.0412, savingsPerTurnUsd: 0.0061 }],
    ...(params.get('budget') === 'off' ? {} : { budget: { currency: 'USD', limit: 1, spent: params.get('budget') === 'over' ? 1.12 : 0.86, remaining: params.get('budget') === 'over' ? -0.12 : 0.14, usedShare: params.get('budget') === 'over' ? 1.12 : 0.86, level: params.get('budget') === 'over' ? 'over' : 'near', spentPartial: false, stepsWithinBudget: params.get('budget') === 'over' ? [] : ['after-change', 'now'], suggested: 'after-change', suggestedCost: 0.006172 } }),
    ...(params.get('budget') !== 'cny-fees' ? {} : { cheapest: 'now', cheapestExcludesToolFee: true, budget: { currency: 'CNY', limit: 0.5, spent: 0.75, remaining: -0.25, usedShare: 1.5, level: 'over', spentPartial: true, stepsWithinBudget: [], suggested: 'now', suggestedCost: 0.53, toolFeeExcluded: true } }),
    ...(params.get('daily') !== 'unknown' ? {} : { dailyBudget: { currency: 'USD', limit: 0.01, spent: 0.002, remaining: 0.008, usedShare: 0.2, level: 'ok', spentPartial: true, stepsWithinBudget: [], stepsUnknown: ['now', 'compact'], timeZone: 'Asia/Shanghai', date: '2026-12-08', sessions: 1, skippedSessions: 0 } }),
    ...(params.get('daily') === null || params.get('daily') === 'unknown' ? {} : { dailyBudget: { currency: 'USD', limit: 3, spent: params.get('daily') === 'over' ? 3.45 : 2.4, remaining: params.get('daily') === 'over' ? -0.45 : 0.6, usedShare: params.get('daily') === 'over' ? 1.15 : 0.8, level: params.get('daily') === 'over' ? 'over' : 'near', spentPartial: false, stepsWithinBudget: params.get('daily') === 'over' ? [] : ['after-change'], suggested: 'after-change', suggestedCost: 0.006172, timeZone: 'Asia/Shanghai', date: '2026-12-08', sessions: 4, skippedSessions: params.get('daily') === 'skipped' ? 1 : 0 } }),
    backtest: { samples: 14, medianAbsError: 0.118, bias: -0.082, withinBand: 0.79, band: 'good' },
    cacheSavings: { costUsd: 0.041976, combinedCny: 0.302227 },
    alternatives: [estimate('StepFun', 'evaluation-model-with-an-extra-long-identifier-and-context-window-2026-preview', null, 0.0912, 'standard')],
    coverage: { status: 'partial', pricedRequests: 18, unpricedRequests: 2, requests: 20, catalog: [{ provider: 'deepseek-official', pricingVersion: '2026-11-24' }, { provider: 'stepfun', pricingVersion: '2026-11-25' }] },
    searchFees: { billedCalls: 2, freeCalls: 3, unknownCalls: 0, totalCalls: 5, costUsd: 0.0015, assumedDefault: true },
    typicalToolFeeUsd: 0.00075,
    caveats: ['estimate-not-a-bill', 'shape-may-differ', 'stepfun-grandfathering', 'tokener-snapshot', 'unpriced-omitted', 'holiday-calendar-stale', 'compact-assumptions', 'search-fees-omitted-on-compact-fresh'] }
}
const loadModels = async (refresh, signal, provider = 'deepseek') => {
  await new Promise(resolve => setTimeout(resolve, provider === 'stepfun' ? 500 : 200))
  signal.throwIfAborted()
  return { ok: true, provider, fetchedAt, source: refresh ? 'live' : 'cache', models: provider === 'stepfun'
    ? [{ id: 'step-3.5-flash', ownedBy: 'stepai', created: 1713974400 }, { id: 'step-3.7-flash', ownedBy: 'stepai', created: 1713196800 }]
    : [{ id: 'deepseek-v4-flash', ownedBy: 'deepseek' }, { id: 'deepseek-v4-pro', ownedBy: 'deepseek' }] }
}
const loadUsage = async (options) => {
  const sources = Array.from({ length: dense ? 24 : 3 }, (_, session) => {
    const events = []
    for (let day = 0; day < 30; day++) {
      for (const hour of [8, 10, 11, 14, 15, 17, 20, 22]) {
        const count = (day * 7 + hour * 3 + session * 5) % 5
        for (let call = 0; call < count; call++) {
          const at = new Date()
          at.setDate(at.getDate() - day)
          at.setHours(hour, call * 8, 0, 0)
          if (at > new Date()) continue
          const provider = session % 3 === 2 ? 'stepfun' : 'deepseek'
          const model = dense && session > 2 ? `evaluation-model-with-an-extra-long-identifier-and-context-window-2026-preview-${session}`
            : session === 2 ? 'step-3.5-flash' : session === 1 ? 'deepseek-v4-pro' : 'deepseek-v4-flash'
          const turn = events.length / 2 + 1
          events.push({ type: 'step/start', seq: events.length, time: +at, data: { turn, step: 0 } })
          events.push({ type: 'assistant/message', seq: events.length, time: +at + 1_000, data: { turn, step: 0,
            message: { source: { provider, model } }, usage: { inputTokens: 1000 + call * 200, outputTokens: 300, cacheReadTokens: 2000, cacheWriteTokens: 0 } } })
        }
      }
    }
    return { sessionId: `sample-${session}`, title: dense ? `较长的会话标题示例：分析多个提供方与不同模型的用量及费用，保留完整名称以便查看 ${session}` : ['代码审查 / Code review', '日常任务 / Daily tasks', '模型评估 / Model evaluation'][session], inheritedEventCount: 0, events: state === 'empty' ? [] : events }
  })
  if (params.get('page') === 'session') {
    const total = { inputTokens: 452720, outputTokens: 54176, cacheReadTokens: 6654232, cacheWriteTokens: 0 }
    const events = Array.from({ length: 124 }, (_, index) => {
      const usage = Object.fromEntries(Object.entries(total).map(([key, tokens]) => [key, Math.floor(tokens / 124) + (index < tokens % 124 ? 1 : 0)]))
      // One turn with a cold cache so the request list shows a cache-break marker.
      if (index === 60) { usage.inputTokens += usage.cacheReadTokens; usage.cacheReadTokens = 0 }
      const at = new Date('2026-09-29T02:22:19Z').getTime() + index * 10000
      return [{ type: 'step/start', seq: index * 2, time: at, data: { turn: Math.floor(index / 12) + 1, step: index % 12 } },
        { type: 'assistant/message', seq: index * 2 + 1, time: at + 1000, data: { turn: Math.floor(index / 12) + 1, step: index % 12,
          message: { source: { provider: 'StepFun', model: dense ? ['step-5-preview', 'step-3.5-flash', 'evaluation-model-with-an-extra-long-identifier-and-context-window-2026-preview'][index % 3] : 'step-5-preview' } }, usage } }]
    }).flat()
    if (state !== 'empty') {
      const webAt = new Date('2026-12-01T04:00:00Z').getTime()
      const turn = 20
      events.push(
        { type: 'request/header', seq: events.length, time: webAt, data: { header: { config: { provider: 'StepFun', model: 'step-5-preview' } }, reason: 'change' } },
        { type: 'step/start', seq: events.length + 1, time: webAt, data: { turn, step: 0 } },
        { type: 'assistant/message', seq: events.length + 2, time: webAt + 1000, data: { turn, step: 0, message: { source: { provider: 'StepFun', model: 'step-5-preview' } }, usage: { inputTokens: 2000, outputTokens: 400, cacheReadTokens: 8000, cacheWriteTokens: 0 } } },
        { type: 'tool/call', seq: events.length + 3, time: webAt + 1500, data: { turn, step: 0, callId: 'search-ok', name: 'web_search', arguments: '{}' } },
        { type: 'tool/result', seq: events.length + 4, time: webAt + 2000, data: { turn, step: 0, message: { role: 'tool', toolCallId: 'search-ok', source: { kind: 'tool', callId: 'search-ok' }, content: [{ type: 'text', text: 'sources' }] }, meta: { card: 'web', kind: 'search', sources: [{ url: 'https://example.com', title: 'Example' }], truncated: false } } },
        { type: 'tool/call', seq: events.length + 5, time: webAt + 2500, data: { turn, step: 0, callId: 'search-empty', name: 'web_search', arguments: '{}' } },
        { type: 'tool/result', seq: events.length + 6, time: webAt + 3000, data: { turn, step: 0, message: { role: 'tool', toolCallId: 'search-empty', source: { kind: 'tool', callId: 'search-empty' }, content: [{ type: 'text', text: '' }] }, meta: { card: 'web', kind: 'search', sources: [], truncated: false } } },
        { type: 'tool/call', seq: events.length + 7, time: webAt + 3500, data: { turn, step: 0, callId: 'fetch-404', name: 'web_fetch', arguments: '{}' } },
        { type: 'tool/result', seq: events.length + 8, time: webAt + 4000, data: { turn, step: 0, message: { role: 'tool', toolCallId: 'fetch-404', source: { kind: 'tool', callId: 'fetch-404' }, content: [{ type: 'text', text: '404' }] }, meta: { card: 'web', kind: 'fetch', url: 'https://missing.example', statusCode: 404, truncated: false } } },
        { type: 'tool/call', seq: events.length + 9, time: webAt + 4500, data: { turn, step: 0, callId: 'fetch-ok', name: 'web_fetch', arguments: '{}' } },
        { type: 'tool/result', seq: events.length + 10, time: webAt + 5000, data: { turn, step: 0, message: { role: 'tool', toolCallId: 'fetch-ok', source: { kind: 'tool', callId: 'fetch-ok' }, content: [{ type: 'text', text: '# Page' }] }, meta: { card: 'web', kind: 'fetch', url: 'https://example.com', statusCode: 200, truncated: false } } },
      )
    }
    sources.splice(0, sources.length, { sessionId: 'preview', title: 'StepFun conversation', inheritedEventCount: 0, events: state === 'empty' ? [] : events })
  }
  const aggregate = aggregateBilling(sources, options)
  if (options.scope === 'session') return { ok: true, scope: 'session', fetchedAt, source: 'live', summary: aggregate.summary,
    session: aggregate.summary.bySession[0] ?? { ...aggregate.summary.totals, sessionId: 'preview', title: 'StepFun conversation' }, requests: aggregate.requestsBySession.get('preview') ?? [] }
  return { ok: true, scope: 'all', fetchedAt, source: 'live', summary: aggregate.summary }
}
const choices = [
  { provider: 'deepseek-official', model: 'deepseek-flash' },
  { provider: 'deepseek', model: 'deepseek-v4-flash' },
  { provider: 'StepFun', model: 'step-3.5-flash' },
  { provider: 'StepFun', model: 'step-3.7-flash' },
  { provider: 'Other', model: 'custom-model' },
]
let snapshot = { current: choices[0], status: 'ready' }
const listeners = new Set()
const selection = {
  store: { getSnapshot: () => snapshot, subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener) } },
  load: async () => {},
}
function Preview() {
  const [choice, setChoice] = useState('0')
  return <>
    {['usage', 'session'].includes(params.get('page')) ? null : <div style={{ padding: '16px', marginBottom: '24px', border: '1px solid var(--dsw-alias-border-l2)', borderRadius: '8px' }}>
      <Dropdown label="示例模型 / Sample model" value={choice} options={choices.map((item, index) => ({ value: String(index), label: `${item.provider} / ${item.model}` }))}
        onChange={value => { setChoice(value); snapshot = { ...snapshot, current: choices[Number(value)] }; listeners.forEach(listener => listener()) }} />
      <BalanceDock t={t} loadAdvice={loadAdvice} selection={selection} sessionId="preview" loadBalance={loadBalance} />
    </div>}
    {params.get('page') === 'session' ? <BillingView t={t} loadAdvice={loadAdvice} loadUsage={loadUsage} sessionId="preview" useSession={() => false} useProjection={() => ({})} />
      : params.get('page') === 'usage' ? <UsagePage t={t} loadUsage={loadUsage} loadAdvice={loadAdvice} /> : <DeepSeekPanel t={t} loadBalance={loadBalance} loadModels={loadModels} loadUsage={loadUsage} />}
  </>
}
createRoot(document.getElementById('root')).render(<Preview />)
