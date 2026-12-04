import type { BillingPrice, UsageRequestRecord } from './billing.ts'
import { detectCacheBreaks } from './cache-breaks.ts'
import { detectCompactions } from './compactions.ts'

export type TurnMarker = 'cache-break' | 'model-switch' | 'compaction'

/**
 * Markers per request for the session drill-down: a genuine prefix change that
 * broke the cache, a model switch (cache reset by design) or a compaction.
 * Keyed by `seq`; requests without a marker are absent. Covers the whole
 * session, not only the visible page or model filter.
 */
export function turnMarkers(records: readonly UsageRequestRecord[], overrides: readonly BillingPrice[] = []): Map<number, TurnMarker> {
  const markers = new Map<number, TurnMarker>()
  for (const item of detectCacheBreaks(records, overrides, Number.POSITIVE_INFINITY)) {
    if (item.cause === 'prefix-change') markers.set(item.seq, 'cache-break')
    else if (item.cause === 'model-switch') markers.set(item.seq, 'model-switch')
  }
  for (const item of detectCompactions(records, overrides, Number.POSITIVE_INFINITY)) markers.set(item.seq, 'compaction')
  return markers
}
