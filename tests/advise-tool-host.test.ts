import type { IncomingMessage, ServerResponse } from 'node:http'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import { SESSION_FORMAT_VERSION, SessionId } from '@deepseek-ai/dsh-session'
import type { SessionEvent, SessionHeader } from '@deepseek-ai/dsh-session'
import { ADVICE_ROUTE, apply, createAdviseTool } from '../src/index.ts'
import type { AdviseToolDefinition, AdviseToolExec, ToolsRegistry } from '../src/advise-tool.ts'

function event(type: string, data: unknown, seq: number, at = '2026-09-10T04:00:00Z'): SessionEvent {
  return { type, data, seq, time: Date.parse(at) } as SessionEvent
}

function makeSession(id = 'live-session'): { header: SessionHeader; events: SessionEvent[] } {
  const header: SessionHeader = {
    version: SESSION_FORMAT_VERSION,
    id: SessionId(id),
    createdAt: Date.parse('2026-09-10T04:00:00Z'),
    isSeeded: false,
  }
  const events = [
    event('request/header', { header: { config: { provider: 'deepseek', model: 'deepseek-flash' } }, reason: 'initial' }, 0),
    event('step/start', { turn: 1, step: 0 }, 1),
    event('assistant/message', {
      turn: 1,
      step: 0,
      message: { content: 'SECRET_PROMPT_BODY should never leave the Host compact records' },
      usage: { inputTokens: 1_000_000, outputTokens: 1_000_000, cacheReadTokens: 1_000_000 },
    }, 2, '2026-09-10T04:00:01Z'),
  ]
  return { header, events }
}

function host(options?: {
  resolve?: (ref: unknown) => Promise<{ value: string } | undefined>
  sessions?: { header: SessionHeader; events: SessionEvent[]; revision?: string }[]
  tools?: ToolsRegistry
  usdToCny?: number
  sessionBudget?: { currency?: string; amount: number }
}) {
  const session: { header: SessionHeader; events: SessionEvent[]; revision?: string }[] = options?.sessions ?? [makeSession()]
  const routes = new Map<string, (req: IncomingMessage, res: ServerResponse) => Promise<void>>()
  const close = vi.fn(async () => {})
  const open = vi.fn(async (id: string) => {
    const match = session.find(item => String(item.header.id) === String(id))
    if (match === undefined) throw new Error('missing session in fixture')
    return { id, header: match.header, inheritedEventCount: 0, read: async () => ({ events: match.events }), close }
  })
  const ctx = {
    credentials: { resolve: options?.resolve ?? vi.fn(async () => undefined) },
    sessionPersistence: {
      list: async () => session.map(item => ({ header: item.header, revision: item.revision ?? 'r1' })),
      open,
    },
    webServer: { register: vi.fn(({ path, handler }: { path: string; handler: (req: IncomingMessage, res: ServerResponse) => Promise<void> }) => { routes.set(path, handler) }) },
    effect: (factory: () => unknown) => factory(),
    logger: { warn: vi.fn() },
    ...(options?.tools === undefined ? {} : { tools: options.tools }),
  } as unknown as Context
  apply(ctx, {
    apiKeyRef: 'DEEPSEEK_API_KEY',
    baseUrl: 'https://api.deepseek.com',
    timeoutMs: 1000,
    cacheMs: 30_000,
    allowRemote: false,
    ...(options?.usdToCny === undefined ? {} : { usdToCny: options.usdToCny }),
    ...(options?.sessionBudget === undefined ? {} : { sessionBudget: options.sessionBudget }),
  })
  return { routes, open, close, ctx }
}

function exec(options?: { sessionId?: string; provider?: string; model?: string; signal?: AbortSignal }): AdviseToolExec {
  const signal = options?.signal ?? new AbortController().signal
  if (options?.sessionId === undefined && options?.provider === undefined && options?.model === undefined) {
    return { signal }
  }
  return {
    signal,
    agent: {
      session: { id: options.sessionId ?? 'live-session' },
      ...(options?.provider === undefined && options?.model === undefined ? {} : {
        model: { current: () => (options.provider !== undefined && options.model !== undefined ? { provider: options.provider, model: options.model } : undefined) },
      }),
    },
  }
}

describe('dsh_balance_advise host registration', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-10T04:00:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('registers the tool when ctx.tools is present and still applies without it', () => {
    const register = vi.fn<(definition: unknown) => () => void>(() => () => {})
    const withTools = host({ tools: { register } })
    expect(register).toHaveBeenCalledOnce()
    const definition = register.mock.calls[0]![0] as AdviseToolDefinition
    expect(definition.name).toBe('dsh_balance_advise')
    expect(withTools.routes.get(ADVICE_ROUTE)).toBeTypeOf('function')

    const without = host()
    expect(without.routes.get(ADVICE_ROUTE)).toBeTypeOf('function')
    expect((without.ctx as { tools?: unknown }).tools).toBeUndefined()
  })

  it('uses the agent session id and current model, and fails clearly without an agent', async () => {
    const registered: AdviseToolDefinition[] = []
    const register = vi.fn((definition: unknown) => {
      registered.push(definition as AdviseToolDefinition)
      return () => {}
    })
    host({ tools: { register }, resolve: vi.fn(async () => ({ value: 'sk-never-appear-in-advice' })) })
    const tool = registered[0]!

    await expect(tool.execute({}, exec())).rejects.toThrow(/session agent turn/)

    const value = await tool.execute({ sessionId: 'other-session' }, exec({ sessionId: 'live-session', provider: 'deepseek', model: 'deepseek-flash' }))
    expect(value.sessionId).toBe('live-session')
    expect(value.current).toEqual({ provider: 'deepseek', model: 'deepseek-flash' })
    expect(value.now).toBeDefined()
    expect(value.fresh).toBeDefined()
    expect(value.compact).toBeDefined()
    expect(value.cheapest).toBeDefined()
    const body = JSON.stringify(value) + tool.output.render({}, value).map(block => block.text).join('')
    expect(body).not.toContain('SECRET_PROMPT_BODY')
    expect(body).not.toContain('sk-never-appear-in-advice')
    expect(body).not.toContain('other-session')
    expect(body).not.toMatch(/prompt/i)
  })

  it('fails with a 404-equivalent when the current session cannot be read', async () => {
    const register = vi.fn((definition: AdviseToolDefinition) => {
      captured = definition
      return () => {}
    })
    let captured!: AdviseToolDefinition
    host({ tools: { register } as ToolsRegistry, sessions: [makeSession('live-session')] })
    await expect(captured.execute({}, exec({ sessionId: 'missing' }))).rejects.toThrow(/could not find or read the current session/)
  })

  it('observes cancellation before reading usage', async () => {
    const tool = createAdviseTool({
      usageReader: { prune() {}, read: async () => { throw new Error('should not read') } } as never,
      listSnapshots: async () => {
        throw new Error('should not list')
      },
      listConfiguredProviders: async () => [],
      pricingOverrides: [],
    })
    const controller = new AbortController()
    controller.abort()
    await expect(tool.execute({}, exec({ sessionId: 'live-session', signal: controller.signal }))).rejects.toMatchObject({ name: 'AbortError' })
  })
})
