import type { BillingPrice } from './billing.ts'

/** The same-origin endpoint exposed by the plugin's Host half. */
export const BALANCE_ROUTE = '/dsh-balance/api/balance'

/** The same-origin endpoint that proxies the selected provider’s `/models` API. */
export const MODELS_ROUTE = '/dsh-balance/api/models'

/** Normalized monetary values; provider totals are not remaining balance components. */
export interface BalanceInfo {
  currency: string
  totalBalance: string
  grantedBalance?: string
  toppedUpBalance?: string
  totalCashBalance?: string
  totalVoucherBalance?: string
}

export interface BalancePayload {
  /** null when the provider does not report service availability. */
  isAvailable: boolean | null
  accountType?: 'prepaid' | 'postpaid'
  balanceInfos: BalanceInfo[]
}

/** One persisted or in-process balance observation, kept for the trend and runway views. */
export interface BalanceHistoryPoint {
  fetchedAt: string
  isAvailable: boolean | null
  /** Same currency order as balanceInfos; one row per reported currency. */
  balances: { currency: string; totalBalance: string }[]
}

/** How a runway estimate was produced — or why it could not be. */
export type BalanceRunwayStatus = 'ok' | 'insufficient' | 'no-spend' | 'topped-up'

/** Days of balance left from recent observed burn, optionally split by DeepSeek period. */
export interface BalanceRunway {
  currency: string
  status: BalanceRunwayStatus
  /** Wall-clock days left at the recent average burn rate. */
  daysLeft?: number
  /** Recent spend per 24 hours, in this currency. */
  burnPerDay?: number
  windowStart?: string
  windowEnd?: string
  /** Days left if the recent peak-hour hourly rate continued around the clock. */
  peakDaysLeft?: number
  /** Days left if the recent off-peak hourly rate continued around the clock. */
  offPeakDaysLeft?: number
  currentPeriod?: 'peak' | 'off-peak'
}

/** A configured low-balance threshold the response fell below. */
export interface BalanceThresholdBreach {
  currency: string
  totalBalance: string
  /** The configured threshold, in the same currency. */
  amount: number
}

/** A successful, browser-safe balance response. */
export interface BalanceSuccess extends BalancePayload {
  ok: true
  provider?: string
  fetchedAt: string
  source: 'live' | 'cache'
  /** Oldest-first observations (persisted across Host restarts once written). */
  history?: BalanceHistoryPoint[]
  /** Per-currency runway from `history`; omitted until at least two observations exist. */
  runway?: BalanceRunway[]
  /** Configured thresholds this response breaches; absent without configuration. */
  lowBalance?: BalanceThresholdBreach[]
}

export type ApiErrorCode =
  | 'UNSUPPORTED_PROVIDER'
  | 'BALANCE_NOT_SUPPORTED'
  | 'FORBIDDEN'
  | 'INVALID_API_KEY'
  | 'INVALID_RESPONSE'
  | 'METHOD_NOT_ALLOWED'
  | 'MISSING_API_KEY'
  | 'RATE_LIMITED'
  | 'UPSTREAM_ERROR'
  | 'UPSTREAM_TIMEOUT'
  | 'UPSTREAM_UNAVAILABLE'

/** @deprecated Prefer `ApiErrorCode`. */
export type DeepSeekApiErrorCode = ApiErrorCode
export type BalanceErrorCode = ApiErrorCode

/** A failed, browser-safe response. It intentionally contains no upstream body or credential. */
export interface BalanceFailure {
  ok: false
  code: ApiErrorCode
  message: string
}

export type BalanceApiResponse = BalanceSuccess | BalanceFailure

/** One model returned by a provider’s `/models` API. */
export interface ModelInfo {
  id: string
  ownedBy: string
  /** Unix timestamp in seconds, when supplied by the provider. */
  created?: number
}

/** A successful, browser-safe model-list response. */
export interface ModelsSuccess {
  ok: true
  provider?: string
  models: ModelInfo[]
  /** Effective per-model prices (configured overrides applied), for display only. */
  prices?: BillingPrice[]
  fetchedAt: string
  source: 'live' | 'cache'
}

export type ModelsFailure = BalanceFailure
export type ModelsApiResponse = ModelsSuccess | ModelsFailure
