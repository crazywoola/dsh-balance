import type { AdviceEstimate, AdviceStep } from './advice.ts'
import type { UsageRequestRecord } from './billing.ts'

/** Spend share of the session budget at which the advisor starts to warn. */
export const BUDGET_NEAR_SHARE = 0.8

export type BudgetCurrency = 'USD' | 'CNY'
export type BudgetLevel = 'ok' | 'near' | 'over'

export interface SessionBudgetConfig {
  currency?: string
  amount: number
}

export interface SessionBudget {
  currency: BudgetCurrency
  amount: number
}

export interface AdviceBudget {
  currency: BudgetCurrency
  limit: number
  spent: number
  remaining: number
  /** spent / limit, may exceed 1. */
  usedShare: number
  level: BudgetLevel
  /** True when part of the spend could not be expressed in the budget currency (foreign-currency spend and no `usdToCny`). */
  spentPartial: boolean
  /** Steps whose estimate still fits into the remaining budget, cheapest first. */
  stepsWithinBudget: AdviceStep[]
  /** Cheapest comparable step; set when the level is not `ok`. Advice only. */
  suggested?: AdviceStep
  /** Estimated cost of `suggested` in the budget currency. */
  suggestedCost?: number
}

/** Validate configured budget; unknown currencies fail loudly like other price config. */
export function normalizeSessionBudget(value: SessionBudgetConfig | undefined): SessionBudget | undefined {
  if (value === undefined) return undefined
  const currency = (value.currency ?? 'USD').trim().toUpperCase()
  if (currency !== 'USD' && currency !== 'CNY') throw new Error(`dsh-balance: sessionBudget.currency 只支持 USD 或 CNY：${value.currency}`)
  if (!Number.isFinite(value.amount) || value.amount <= 0) throw new Error('dsh-balance: sessionBudget.amount 必须大于 0')
  return { currency, amount: value.amount }
}

function round(value: number): number {
  return Math.round(value * 1_000_000_000_000) / 1_000_000_000_000
}

function amountIn(currency: BudgetCurrency, item: Pick<AdviceEstimate, 'costUsd' | 'costCny' | 'combinedCny'>): number | null {
  if (currency === 'USD') return item.costUsd
  if (item.combinedCny !== null) return item.combinedCny
  return item.costUsd === null ? item.costCny ?? null : null
}

/** Session spend in the budget currency; foreign-currency spend is converted only with a fixed rate. */
export function sessionSpend(records: readonly UsageRequestRecord[], currency: BudgetCurrency, usdToCny?: number): { spent: number; partial: boolean } {
  let spent = 0
  let partial = false
  for (const record of records) {
    if (record.billingStatus === 'unpriced') {
      const searchUsd = record.searchFees?.costUsd ?? 0
      if (searchUsd > 0) {
        if (currency === 'USD') spent += searchUsd
        else if (usdToCny === undefined) partial = true
        else spent += searchUsd * usdToCny
      }
      continue
    }
    if (record.billingStatus !== 'priced') continue
    const usd = record.costUsd ?? 0
    const cny = record.costCny ?? 0
    if (currency === 'USD') {
      spent += usd
      if (cny > 0) {
        if (usdToCny === undefined) partial = true
        else spent += cny / usdToCny
      }
    } else {
      spent += cny
      if (usd > 0) {
        if (usdToCny === undefined) partial = true
        else spent += usd * usdToCny
      }
    }
  }
  return { spent: round(spent), partial }
}

/**
 * Soft budget hint: how much of the per-session budget is used and which next
 * step still fits. Warns at 80% used, or when continuing would cross the limit.
 * Never blocks anything.
 */
export function evaluateBudget(
  budget: SessionBudget,
  records: readonly UsageRequestRecord[],
  steps: readonly [AdviceStep, AdviceEstimate | undefined][],
  usdToCny?: number,
): AdviceBudget {
  const { spent, partial } = sessionSpend(records, budget.currency, usdToCny)
  const remaining = round(budget.amount - spent)
  const priced = steps
    .map(([step, item]) => [step, item === undefined ? null : amountIn(budget.currency, item)] as const)
    .filter((entry): entry is [AdviceStep, number] => entry[1] !== null)
    .sort((left, right) => left[1] - right[1])
  const within = priced.filter(([, cost]) => cost <= remaining).map(([step]) => step)
  const now = priced.find(([step]) => step === 'now')?.[1]
  const usedShare = round(spent / budget.amount)
  const level: BudgetLevel = spent >= budget.amount ? 'over'
    : usedShare >= BUDGET_NEAR_SHARE || (now !== undefined && now > remaining) ? 'near'
      : 'ok'
  const cheapest = priced[0]
  return {
    currency: budget.currency,
    limit: budget.amount,
    spent,
    remaining,
    usedShare,
    level,
    spentPartial: partial,
    stepsWithinBudget: within,
    ...(level !== 'ok' && cheapest !== undefined ? { suggested: cheapest[0], suggestedCost: round(cheapest[1]) } : {}),
  }
}

/** Default calendar timezone for "today" in the daily budget: Beijing time, like the DeepSeek peak calendar. */
export const DAILY_BUDGET_DEFAULT_TIME_ZONE = 'Asia/Shanghai'

export interface DailyBudgetConfig {
  currency?: string
  amount: number
  /** IANA timezone whose calendar day counts as "today". Defaults to `Asia/Shanghai`. */
  timeZone?: string
}

export interface DailyBudget {
  currency: BudgetCurrency
  amount: number
  timeZone: string
}

/** Soft daily-budget status across all sessions; advice only. */
export interface AdviceDailyBudget extends AdviceBudget {
  timeZone: string
  /** Calendar date counted as today, `YYYY-MM-DD` in `timeZone`. */
  date: string
  /** Sessions read for today's spend (including sessions with no spend today). */
  sessions: number
  /** Sessions that could not be read and are missing from today's spend. */
  skippedSessions: number
}

/** Today's spend across sessions, with read coverage. */
export interface DailySpend {
  records: UsageRequestRecord[]
  date: string
  sessions: number
  skippedSessions: number
}

function localDate(time: number, formatter: Intl.DateTimeFormat): string {
  const parts = formatter.formatToParts(new Date(time))
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]))
  return `${values.year ?? '0000'}-${values.month ?? '00'}-${values.day ?? '00'}`
}

/** Validate configured daily budget; invalid currency, amount or timezone fail loudly at start-up. */
export function normalizeDailyBudget(value: DailyBudgetConfig | undefined): DailyBudget | undefined {
  if (value === undefined) return undefined
  const currency = (value.currency ?? 'USD').trim().toUpperCase()
  if (currency !== 'USD' && currency !== 'CNY') throw new Error(`dsh-balance: dailyBudget.currency 只支持 USD 或 CNY：${value.currency}`)
  if (!Number.isFinite(value.amount) || value.amount <= 0) throw new Error('dsh-balance: dailyBudget.amount 必须大于 0')
  const timeZone = (value.timeZone ?? DAILY_BUDGET_DEFAULT_TIME_ZONE).trim()
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format()
  } catch {
    throw new Error(`dsh-balance: dailyBudget.timeZone 不是有效的 IANA 时区：${value.timeZone}`)
  }
  return { currency, amount: value.amount, timeZone }
}

/** Keep the records whose request time falls on the same calendar day as `at` in `timeZone`. */
export function recordsOnLocalDay(records: readonly UsageRequestRecord[], at: Date, timeZone: string): { records: UsageRequestRecord[]; date: string } {
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
  const date = localDate(at.getTime(), formatter)
  return {
    date,
    records: records.filter(record => {
      const time = Date.parse(record.time)
      return Number.isFinite(time) && localDate(time, formatter) === date
    }),
  }
}

/**
 * Soft daily budget across all sessions. Same levels and step suggestions as
 * the per-session budget, computed from today's records (in `timeZone`).
 * Spend in the other currency is converted only with `usdToCny`; no rate is invented.
 */
export function evaluateDailyBudget(
  budget: DailyBudget,
  today: DailySpend,
  steps: readonly [AdviceStep, AdviceEstimate | undefined][],
  usdToCny?: number,
): AdviceDailyBudget {
  const base = evaluateBudget({ currency: budget.currency, amount: budget.amount }, today.records, steps, usdToCny)
  return {
    ...base,
    timeZone: budget.timeZone,
    date: today.date,
    sessions: today.sessions,
    skippedSessions: today.skippedSessions,
  }
}
