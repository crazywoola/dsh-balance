import { useSyncExternalStore } from 'react'

/** localStorage key for the display-only USD→CNY rate. */
const RATE_STORAGE_KEY = 'dsh-balance:usd-to-cny'

/** Session-only fallback when storage is unavailable (private mode). */
let memoryRate: number | null | undefined

function parseRate(raw: string | null | undefined): number | null {
  const value = raw === null || raw === undefined ? Number.NaN : Number(raw)
  return Number.isFinite(value) && value > 0 ? value : null
}

/** Read the stored display rate; storage failures degrade to the session-only rate. */
export function readStoredRate(): number | null {
  try {
    const storage = globalThis.localStorage as Storage | undefined
    if (storage === undefined || storage === null) return memoryRate ?? null
    return parseRate(storage.getItem(RATE_STORAGE_KEY))
  } catch {
    return memoryRate ?? null
  }
}

const listeners = new Set<() => void>()

/** Persist or clear the display rate and notify listeners in this tab and in other tabs. */
export function writeStoredRate(value: number | null): void {
  memoryRate = value
  try {
    if (value === null) globalThis.localStorage?.removeItem(RATE_STORAGE_KEY)
    else globalThis.localStorage?.setItem(RATE_STORAGE_KEY, String(value))
  } catch {
    // Private-mode or disabled storage: the rate applies to this session only.
  }
  for (const listener of [...listeners]) listener()
}

function subscribeStoredRate(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = (event: Event) => {
    const key = (event as Event & { key?: string | null }).key
    if (key === undefined || key === null || key === RATE_STORAGE_KEY) listener()
  }
  const target = globalThis as typeof globalThis & {
    addEventListener?: (type: string, listener: (event: Event) => void) => void
    removeEventListener?: (type: string, listener: (event: Event) => void) => void
  }
  target.addEventListener?.('storage', onStorage)
  return () => {
    listeners.delete(listener)
    target.removeEventListener?.('storage', onStorage)
  }
}

/** The browser's display-only USD→CNY rate, kept in sync across the advisor card, dock and Usage page. */
export function useStoredRate(): number | null {
  return useSyncExternalStore(subscribeStoredRate, readStoredRate, () => null)
}
