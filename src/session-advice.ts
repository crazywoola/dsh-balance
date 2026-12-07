import type { SessionPersistenceSnapshot } from '@deepseek-ai/dsh-session-persistence'
import { buildAdvice } from './advice.ts'
import type { AdviceSuccess } from './advice.ts'
import type { BillingPrice } from './billing.ts'
import type { SessionBudget } from './budget.ts'
import type { UsageReader } from './usage-reader.ts'

export interface SessionAdviceFailure {
  ok: false
  code: 'SESSION_NOT_FOUND' | 'UPSTREAM_UNAVAILABLE'
  message: string
}

/** Outcome of building advice for one session id, shared by the HTTP route and the agent tool. */
export type SessionAdviceResult = AdviceSuccess | SessionAdviceFailure

export interface SessionAdviceRequest {
  sessionId: string
  usageReader: UsageReader
  listSnapshots: () => Promise<readonly SessionPersistenceSnapshot[]>
  listConfiguredProviders: () => Promise<readonly string[]>
  pricingOverrides: readonly BillingPrice[]
  usdToCny?: number
  sessionBudget?: SessionBudget
  current?: { provider: string; model: string }
  compare?: readonly { provider: string; model: string }[]
  refresh?: boolean
  at?: Date
  signal?: AbortSignal
  onError?: (error: unknown) => void
}

/** Fail fast when the caller has already cancelled the read. */
export function throwIfAborted(signal?: AbortSignal): void {
  if (signal === undefined || !signal.aborted) return
  const error = new Error('dsh_balance_advise was cancelled')
  error.name = 'AbortError'
  throw error
}

/**
 * Load compact usage for one session and build the same advice payload the HTTP
 * handler returns. Never includes prompt or session text.
 */
export async function buildAdviceForSession(request: SessionAdviceRequest): Promise<SessionAdviceResult> {
  throwIfAborted(request.signal)
  try {
    const allSnapshots = await request.listSnapshots()
    throwIfAborted(request.signal)
    request.usageReader.prune(allSnapshots)
    const snapshot = allSnapshots.find(item => String(item.header.id) === request.sessionId)
    if (snapshot === undefined) {
      return { ok: false, code: 'SESSION_NOT_FOUND', message: '找不到指定会话' }
    }
    const source = await request.usageReader.read(snapshot, request.refresh === true, request.pricingOverrides)
    throwIfAborted(request.signal)
    const configuredProviders = await request.listConfiguredProviders()
    throwIfAborted(request.signal)
    return buildAdvice({
      sessionId: request.sessionId,
      records: source.records,
      ...(request.current === undefined ? {} : { current: request.current }),
      ...(request.compare !== undefined && request.compare.length > 0 ? { compare: request.compare } : {}),
      configuredProviders,
      pricingOverrides: request.pricingOverrides,
      ...(request.usdToCny === undefined ? {} : { usdToCny: request.usdToCny }),
      ...(request.sessionBudget === undefined ? {} : { sessionBudget: request.sessionBudget }),
      at: request.at ?? new Date(),
    })
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error
    request.onError?.(error)
    return { ok: false, code: 'UPSTREAM_UNAVAILABLE', message: '读取会话消费记录失败，请稍后重试' }
  }
}
