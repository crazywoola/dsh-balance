import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pruneBalanceHistory } from './balance-history.ts'
import type { BalanceHistoryPoint } from './types.ts'

const FILE_VERSION = 1

/** Path of the on-disk snapshot log: `$DSH_HOME/dsh-balance/balance-history.json`. */
export function resolveBalanceHistoryPath(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const home = env.DSH_HOME?.trim()
  if (home === undefined || home.length === 0) return undefined
  return join(home, 'dsh-balance', 'balance-history.json')
}

export function loadBalanceHistoryFile(filePath: string): Map<string, BalanceHistoryPoint[]> {
  try {
    return parseBalanceHistoryFile(readFileSync(filePath, 'utf8'))
  } catch {
    return new Map()
  }
}

export function parseBalanceHistoryFile(raw: string): Map<string, BalanceHistoryPoint[]> {
  const parsed: unknown = JSON.parse(raw)
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return new Map()
  const row = parsed as { version?: unknown; providers?: unknown }
  if (row.version !== FILE_VERSION || typeof row.providers !== 'object' || row.providers === null || Array.isArray(row.providers)) {
    return new Map()
  }
  const history = new Map<string, BalanceHistoryPoint[]>()
  for (const [providerId, points] of Object.entries(row.providers as Record<string, unknown>)) {
    if (typeof providerId !== 'string' || providerId.trim().length === 0 || !Array.isArray(points)) continue
    const valid = points.filter(isHistoryPoint)
    if (valid.length > 0) history.set(providerId, pruneBalanceHistory(valid, Date.now()))
  }
  return history
}

function isHistoryPoint(value: unknown): value is BalanceHistoryPoint {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const row = value as Record<string, unknown>
  if (typeof row.fetchedAt !== 'string' || row.fetchedAt.length === 0) return false
  if (row.isAvailable !== null && typeof row.isAvailable !== 'boolean') return false
  if (!Array.isArray(row.balances)) return false
  return row.balances.every(item => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return false
    const balance = item as Record<string, unknown>
    return typeof balance.currency === 'string' && balance.currency.length > 0 && typeof balance.totalBalance === 'string'
  })
}

export function saveBalanceHistoryFile(filePath: string, history: Map<string, BalanceHistoryPoint[]>): void {
  const payload = {
    version: FILE_VERSION,
    providers: Object.fromEntries([...history.entries()].map(([providerId, points]) => [providerId, points])),
  }
  mkdirSync(dirname(filePath), { recursive: true })
  const temp = `${filePath}.tmp-${process.pid}`
  writeFileSync(temp, `${JSON.stringify(payload, null, 2)}\n`)
  renameSync(temp, filePath)
}
