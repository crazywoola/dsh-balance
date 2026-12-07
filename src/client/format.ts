import { RUNWAY_MAX_DAYS } from '../balance-history.ts'

export function formatClockTime(date: Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(date)
}

export function displayAmount(value: string, currency: string, locale: string): string {
  const amount = Number(value)
  if (!Number.isFinite(amount)) return `${value} ${currency}`

  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 8,
    }).format(amount)
  } catch {
    return `${value} ${currency}`
  }
}

export function displayTokens(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value)
}

export function displayDate(value: string | Date, locale: string, timeZone?: string): string {
  const date = typeof value === 'string' ? new Date(value.length === 10 ? `${value}T12:00:00Z` : value) : value
  return new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric', ...(timeZone === undefined ? {} : { timeZone }) }).format(date)
}

/** Per-million-token rate with enough precision for sub-cent prices. */
export function displayRate(value: number, currency: string, locale: string): string {
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      maximumFractionDigits: 6,
    }).format(value)
  } catch {
    return `${value} ${currency}`
  }
}

export type RunwayLabelKind = 'exact' | 'lessThanOne' | 'plus'

/** Break a day count into a locale-ready kind and digit string. */
export function runwayLabelParts(days: number): { kind: RunwayLabelKind; days: string } {
  if (!(days >= 1)) return { kind: 'lessThanOne', days: '1' }
  if (days >= RUNWAY_MAX_DAYS) return { kind: 'plus', days: String(RUNWAY_MAX_DAYS) }
  return { kind: 'exact', days: String(Math.max(1, Math.round(days))) }
}

/** Translate a runway length with the shared day phrases. */
export function formatRunwayPhrase(
  days: number,
  t: (key: 'balance.days' | 'balance.daysLessThanOne' | 'balance.daysPlus', values?: { days: string }) => string,
): string {
  const parts = runwayLabelParts(days)
  if (parts.kind === 'lessThanOne') return t('balance.daysLessThanOne')
  if (parts.kind === 'plus') return t('balance.daysPlus', { days: parts.days })
  return t('balance.days', { days: parts.days })
}
