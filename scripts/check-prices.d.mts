export const SOURCES: {
  deepseekEn: string
  deepseekZh: string
  stepfun: string
  tokener: string
}

export interface Money {
  currency?: string
  value: number
}

export interface DeepSeekPeriodRates {
  cacheHit: number
  cacheMiss: number
  output: number
}

export interface DeepSeekOfficialQuote {
  currency?: string
  offPeak: DeepSeekPeriodRates
  peak: DeepSeekPeriodRates
}

export interface StepFunOfficialRates {
  cacheHitCnyPerMillion: number
  cacheMissCnyPerMillion: number
  outputCnyPerMillion: number
}

export interface UsdRates {
  cacheHitUsdPerMillion: number
  cacheMissUsdPerMillion: number
  outputUsdPerMillion: number
}

export interface TokenerOfficialQuote {
  rates: UsdRates
  unpublishedCacheRead?: true
  contextPriceTiers?: Array<UsdRates & { thresholdTokens: number }>
  offPeakRates?: UsdRates
  offPeakWindow?: {
    validFrom: string
    validThrough: string
    holidays: string[]
    timezone: string
    peakHours: string[]
    peakWeekdays: number[]
  }
}

export interface TokenerOfficialCatalog {
  schemaVersion?: number
  catalogRevision?: string
  models: Record<string, TokenerOfficialQuote>
}

export interface CatalogFinding {
  kind: string
  provider: string
  model?: string
  message: string
  expected?: unknown
  official?: unknown
  catalogRevision?: string
  expectedRevision?: string
}

export interface CatalogCheckResult {
  status: 'ok' | 'hash-only' | 'drift' | 'error'
  findings: CatalogFinding[]
  notices: CatalogFinding[]
  errors: Array<{ message: string }>
  deepseekCny?: Record<string, DeepSeekOfficialQuote>
}

export function parseHtmlTables(html: string): string[][]
export function stripFootnote(label: string): string
export function parseMoney(text: string): Money | null
export function parseDeepSeekPricingPage(html: string): Record<string, DeepSeekOfficialQuote>
export function parseDeepSeekSearchFetchPricing(html: string): { currency?: string; search: number; fetch: number }
export function parseStepFunTextPricingTable(html: string): Record<string, StepFunOfficialRates>
export function parseTokenerCatalog(data: string | object): TokenerOfficialCatalog
export function diffOfficialCatalog(expected: unknown, live: object): CatalogCheckResult
export function formatReport(result: CatalogCheckResult): string
export function exitCodeFor(result: CatalogCheckResult): 0 | 1 | 2
export function loadExpectedCatalog(): unknown
export function runCatalogCheck(options?: object): Promise<CatalogCheckResult>
