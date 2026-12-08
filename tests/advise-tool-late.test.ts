import { describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { apply } from '../src/index.ts'

type Register = (definition: unknown) => () => void

function provideStubs(root: Context): void {
  root.provide('webServer', { register: () => () => {} })
  root.provide('credentials', { resolve: async () => undefined })
  root.provide('sessionPersistence', { list: async () => [], open: async () => { throw new Error('unused') } })
}

const config = {
  apiKeyRef: 'DEEPSEEK_API_KEY',
  baseUrl: 'https://api.deepseek.com',
  timeoutMs: 1000,
  cacheMs: 30_000,
  allowRemote: false,
}

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve, 5))
}

describe('dsh_balance_advise late registration', () => {
  it('registers the tool when the tools service appears after the plugin started, and follows its lifecycle', async () => {
    const root = new Context()
    provideStubs(root)
    await root.plugin({ name: 'dsh-balance', inject: ['webServer', 'credentials', 'sessionPersistence'], apply }, config)
    await settle()

    const unregister = vi.fn()
    const register = vi.fn<Register>(() => unregister)
    const disposeTools = root.provide('tools', { register })
    await settle()
    expect(register).toHaveBeenCalledTimes(1)
    expect((register.mock.calls[0]![0] as { name: string }).name).toBe('dsh_balance_advise')

    await disposeTools()
    await settle()
    expect(unregister).toHaveBeenCalledTimes(1)

    const again = vi.fn<Register>(() => () => {})
    root.provide('tools', { register: again })
    await settle()
    expect(again).toHaveBeenCalledTimes(1)
  })

  it('registers once when the tools service is already present', async () => {
    const root = new Context()
    provideStubs(root)
    const register = vi.fn<Register>(() => () => {})
    root.provide('tools', { register })
    await root.plugin({ name: 'dsh-balance', inject: ['webServer', 'credentials', 'sessionPersistence'], apply }, config)
    await settle()
    expect(register).toHaveBeenCalledTimes(1)
  })
})
