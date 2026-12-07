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
