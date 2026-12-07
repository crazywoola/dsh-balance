import { pathToFileURL } from 'node:url'
import { BILLING_PRICES } from '../src/billing.ts'
import { chinesePublicHolidayDates } from '../src/pricing.ts'
import {
  TOKENER_CURRENT_PRICES,
  TOKENER_OFFPEAK_VALID_FROM,
  TOKENER_OFFPEAK_VALID_THROUGH,
} from '../src/tokener-pricing.ts'

export const DEEPSEEK_OFFICIAL_MODEL_IDS = ['deepseek-flash', 'deepseek-v4-pro'] as const
export const DEEPSEEK_PEAK_MULTIPLIER = 2
/** Last public Tokener catalogRevision fully transcribed into TOKENER_CURRENT_PRICES. */
export const TOKENER_SNAPSHOT_CATALOG_REVISION = 'sha256:ea293fd10e7c09510387daadae920f07fdeefb995c60f1e77639646f6405f61a'

export interface UsdRates {
  cacheHitUsdPerMillion: number
  cacheMissUsdPerMillion: number
  outputUsdPerMillion: number
}

export interface CnyRates {
  cacheHitCnyPerMillion: number
  cacheMissCnyPerMillion: number
  outputCnyPerMillion: number
}

export interface TokenerExpectedQuote {
  rates: UsdRates
  contextPriceTiers?: Array<UsdRates & { thresholdTokens: number }>
  offPeakRates?: UsdRates
  unpublishedCacheRead?: true
}

export interface OfficialCatalogExpectations {
  deepseekUsd: Record<string, { offPeak: UsdRates; peak: UsdRates }>
  deepseekIgnoredModels: string[]
  stepfunCny: Record<string, CnyRates>
  tokenerCatalogRevision?: string
  tokenerModels: Record<string, TokenerExpectedQuote>
  tokenerOffPeakValidFrom: string
  tokenerOffPeakValidThrough: string
  tokenerOffPeakTimezone: string
  tokenerPeakHours: string[]
  tokenerPeakWeekdays: number[]
  holidays: string[]
  deepseekSearchFetchUsd: { search: number; fetch: number }
  deepseekSearchFetchCny: { search: number; fetch: number }
}

function scaleUsd(rates: UsdRates, factor: number): UsdRates {
  return {
    cacheHitUsdPerMillion: rates.cacheHitUsdPerMillion * factor,
    cacheMissUsdPerMillion: rates.cacheMissUsdPerMillion * factor,
    outputUsdPerMillion: rates.outputUsdPerMillion * factor,
  }
}

function latestRows(provider: string) {
  const latest = new Map<string, (typeof BILLING_PRICES)[number]>()
  for (const row of BILLING_PRICES) {
    if (row.provider !== provider) continue
    const previous = latest.get(row.model)
    if (previous === undefined || Date.parse(row.effectiveFrom) >= Date.parse(previous.effectiveFrom)) {
      latest.set(row.model, row)
    }
  }
  return latest
}

export function officialCatalogExpectations(): OfficialCatalogExpectations {
  const deepseekUsd: OfficialCatalogExpectations['deepseekUsd'] = {}
  const ignored: string[] = []
  for (const [model, row] of latestRows('deepseek')) {
    if (!('cacheHitUsdPerMillion' in row)) continue
    if ((DEEPSEEK_OFFICIAL_MODEL_IDS as readonly string[]).includes(model)) {
      const offPeak = {
        cacheHitUsdPerMillion: row.cacheHitUsdPerMillion,
        cacheMissUsdPerMillion: row.cacheMissUsdPerMillion,
        outputUsdPerMillion: row.outputUsdPerMillion,
      }
      deepseekUsd[model] = { offPeak, peak: scaleUsd(offPeak, DEEPSEEK_PEAK_MULTIPLIER) }
    }
    else {
      ignored.push(model)
    }
  }

  const stepfunCny: OfficialCatalogExpectations['stepfunCny'] = {}
  for (const [model, row] of latestRows('stepfun')) {
    if (row.currency !== 'CNY') continue
    stepfunCny[model] = {
      cacheHitCnyPerMillion: row.cacheHitCnyPerMillion,
      cacheMissCnyPerMillion: row.cacheMissCnyPerMillion,
      outputCnyPerMillion: row.outputCnyPerMillion,
    }
  }

  const tokenerModels: OfficialCatalogExpectations['tokenerModels'] = {}
  for (const [model, quote] of Object.entries(TOKENER_CURRENT_PRICES)) {
    const entry: TokenerExpectedQuote = { rates: { ...quote.rates } }
    if (quote.contextPriceTiers !== undefined) entry.contextPriceTiers = quote.contextPriceTiers.map(tier => ({ ...tier }))
    if (quote.offPeakRates !== undefined) entry.offPeakRates = { ...quote.offPeakRates }
    if (quote.unpublishedCacheRead !== undefined) entry.unpublishedCacheRead = true
    tokenerModels[model] = entry
  }

  return {
    deepseekUsd,
    deepseekIgnoredModels: ignored.sort(),
    stepfunCny,
    tokenerCatalogRevision: TOKENER_SNAPSHOT_CATALOG_REVISION,
    tokenerModels,
    tokenerOffPeakValidFrom: TOKENER_OFFPEAK_VALID_FROM,
    tokenerOffPeakValidThrough: TOKENER_OFFPEAK_VALID_THROUGH,
    tokenerOffPeakTimezone: 'Asia/Shanghai',
    tokenerPeakHours: ['09:00-12:00', '14:00-18:00'],
    tokenerPeakWeekdays: [1, 2, 3, 4, 5],
    holidays: chinesePublicHolidayDates().sort(),
    deepseekSearchFetchUsd: { search: 0.75, fetch: 0.75 },
    deepseekSearchFetchCny: { search: 5, fetch: 5 },
  }
}

const entry = process.argv[1]
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  process.stdout.write(`${JSON.stringify(officialCatalogExpectations())}\n`)
}
