import { describe, expect, it, vi } from 'vitest'
import type { SessionPersistence, SessionPersistenceSnapshot } from '@deepseek-ai/dsh-session-persistence'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { UsageReader } from '../src/usage-reader.ts'
import { aggregateBillingRecords } from '../src/billing.ts'

const at = Date.parse('2026-11-03T01:00:00Z')
const events = [
  { seq: 0, time: at, type: 'request/header', data: { header: { config: { provider: 'Tokener', model: 'deepseek-flash' } } } },
  { seq: 1, time: at, type: 'step/start', data: { turn: 1, step: 0 } },
  { seq: 2, time: at, type: 'assistant/message', data: { turn: 1, step: 0, message: { content: 'private conversation body' }, usage: { inputTokens: 600, outputTokens: 100, cacheReadTokens: 400 } } },
] as unknown as SessionEvent[]
const snapshot = (id: string, revision = 'r1') => ({ header: { id }, revision }) as unknown as SessionPersistenceSnapshot

function setup() {
  let active = 0
  let maxActive = 0
  const close = vi.fn(async () => { active-- })
  const read = vi.fn(async () => {
    await new Promise(resolve => setImmediate(resolve))
    return { events }
  })
  const open = vi.fn(async () => {
    active++
    maxActive = Math.max(maxActive, active)
    return { read, close, inheritedEventCount: 0 }
  })
  const reader = new UsageReader({ open } as unknown as SessionPersistence)
  return { reader, open, read, close, maxActive: () => maxActive }
}

describe('bounded usage reads', () => {
  it('shares in-flight reads across queries and keeps only one complete log open at a time', async () => {
    const { reader, open, close, maxActive } = setup()
    const [a, b, again] = await Promise.all([
      reader.read(snapshot('a'), true), reader.read(snapshot('b'), true), reader.read(snapshot('a'), true),
    ])
    expect(again).toBe(a)
    expect(open).toHaveBeenCalledTimes(2)
    expect(close).toHaveBeenCalledTimes(2)
    expect(maxActive()).toBe(1)
    expect(JSON.stringify([a, b])).not.toContain('private conversation body')
    expect(a).not.toHaveProperty('events')
    expect(a.records).toHaveLength(1)
    expect(aggregateBillingRecords([a, b], { timeZone: 'UTC', provider: 'TOKENER' }).summary.totals.requests).toBe(2)
    expect(aggregateBillingRecords([a, b], { timeZone: 'UTC', provider: 'stepfun' }).summary.totals.requests).toBe(0)
    expect(aggregateBillingRecords([a, b], { timeZone: 'UTC', from: '2026-11-04' }).summary.totals.requests).toBe(0)
    await reader.read(snapshot('a'), false)
    expect(open).toHaveBeenCalledTimes(2)
  })

  it('invalidates changed/deleted sessions and explicitly refreshed entries', async () => {
    const { reader, open } = setup()
    await reader.read(snapshot('a'), false)
    await reader.read(snapshot('a'), false)
    expect(open).toHaveBeenCalledOnce()
    await reader.read(snapshot('a', 'r2'), false)
    expect(open).toHaveBeenCalledTimes(2)
    await reader.read(snapshot('a', 'r2'), true)
    expect(open).toHaveBeenCalledTimes(3)
    reader.prune([])
    await reader.read(snapshot('a', 'r2'), false)
    expect(open).toHaveBeenCalledTimes(4)
  })

  it('closes failed reads, does not serve stale success, and allows later reads to recover', async () => {
    const { reader, open, read, close } = setup()
    await reader.read(snapshot('a'), false)
    read.mockRejectedValueOnce(new Error('read failure'))
    await expect(reader.read(snapshot('a'), true)).rejects.toThrow('read failure')
    expect(close).toHaveBeenCalledTimes(2)
    await reader.read(snapshot('a'), false)
    expect(open).toHaveBeenCalledTimes(3)
    expect(close).toHaveBeenCalledTimes(3)
  })
})

describe('SQLite-backed session snapshots', () => {
  it('reads an official-store snapshot, including an archived seeded fork, and still excludes inherited events', async () => {
    // Models @deepseek-ai/dsh-session-persistence-sqlite@0.2.3-alpha.3:
    // list()/stat() include idle-archived sessions without rehydration; open()+read()
    // restores payloads and still reports inheritedEventCount on the handle.
    const parentId = 'parent-session'
    const forkId = 'archived-side-branch'
    const parentEvents = [
      { seq: 0, time: at, type: 'request/header', data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } },
      { seq: 1, time: at, type: 'step/start', data: { turn: 1, step: 0 } },
      { seq: 2, time: at, type: 'assistant/message', data: { turn: 1, step: 0, message: {}, usage: { inputTokens: 10, outputTokens: 2 } } },
    ] as unknown as SessionEvent[]
    const forkEvents = [
      ...parentEvents,
      { seq: 3, time: at + 1_000, type: 'step/start', data: { turn: 2, step: 0 } },
      { seq: 4, time: at + 1_000, type: 'request/header', data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } },
      { seq: 5, time: at + 1_001, type: 'assistant/message', data: { turn: 2, step: 0, message: {}, usage: { inputTokens: 40, outputTokens: 5 } } },
    ] as unknown as SessionEvent[]

    const close = vi.fn(async () => {})
    const open = vi.fn(async (id: string) => {
      if (id === parentId) return { inheritedEventCount: 0, read: async () => ({ events: parentEvents }), close }
      if (id === forkId) return { inheritedEventCount: parentEvents.length, read: async () => ({ events: forkEvents }), close }
      throw new Error(`unexpected session ${id}`)
    })
    const reader = new UsageReader({ open } as unknown as SessionPersistence)
    const parentSnap = snapshot(parentId, 'sqlite-hot')
    const forkSnap = {
      ...snapshot(forkId, 'sqlite-archived'),
      header: { id: forkId, isSeeded: true, origin: 'side', parentSession: parentId },
      eventCount: forkEvents.length,
    } as unknown as SessionPersistenceSnapshot

    const [parent, fork] = await Promise.all([
      reader.read(parentSnap, false),
      reader.read(forkSnap, false),
    ])
    expect(parent.records).toHaveLength(1)
    expect(parent.records[0]).toMatchObject({ sessionId: parentId, inputTokens: 10, outputTokens: 2 })
    expect(fork.records).toHaveLength(1)
    expect(fork.records[0]).toMatchObject({ sessionId: forkId, turn: 2, inputTokens: 40, outputTokens: 5 })
    expect(aggregateBillingRecords([parent, fork], { timeZone: 'UTC' }).summary.totals).toMatchObject({
      requests: 2,
      inputTokens: 50,
      outputTokens: 7,
    })
    expect(open).toHaveBeenCalledTimes(2)
    expect(close).toHaveBeenCalledTimes(2)
  })
})
