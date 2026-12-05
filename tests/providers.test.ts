import { describe, expect, it } from 'vitest'
import { compactProviderId, findBalanceProvider, notableSourceProviders } from '../src/providers.ts'

describe('findBalanceProvider', () => {
  it.each([
    ['deepseek', 'deepseek'],
    ['DeepSeek', 'deepseek'],
    [' deepseek-official ', 'deepseek'],
    ['DEEPSEEK-OFFICIAL', 'deepseek'],
    ['deepseek-account', 'deepseek'],
    ['DeepSeek-Account', 'deepseek'],
    ['deepseek_account', 'deepseek'],
    ['deepseek.account', 'deepseek'],
    ['tokener', 'tokener'],
    ['TOKENER', 'tokener'],
    ['tokener.ai', 'tokener'],
    ['Tokener.AI', 'tokener'],
    ['tokener-claude', 'tokener'],
    ['TOKENER-CLAUDE', 'tokener'],
    ['tokener_claude', 'tokener'],
    ['tokner', 'tokener'],
    ['TOKNER', 'tokener'],
    [' tokenner ', 'tokener'],
    ['stepfun', 'stepfun'],
    ['StepFun', 'stepfun'],
  ])('maps %j to the %s catalog', (input, id) => {
    expect(findBalanceProvider(input)).toMatchObject({ id })
  })

  it.each([
    '',
    '   ',
    'unknown-provider',
    'deepseek-flash',
    'openai',
    'anthropic',
    'tok',
    'step',
  ])('does not invent a provider for %j', (input) => {
    expect(findBalanceProvider(input)).toBeUndefined()
  })
})

describe('notableSourceProviders', () => {
  it('hides case-only variants of the canonical id and lists custom aliases', () => {
    expect(notableSourceProviders('tokener', ['TOKENER', 'tokner', 'tokener-claude', ' tokner '])).toEqual([
      'tokener-claude',
      'tokner',
    ])
    expect(notableSourceProviders('deepseek', ['deepseek-account', 'DeepSeek'])).toEqual(['deepseek-account'])
    expect(compactProviderId('DeepSeek-Account')).toBe('deepseekaccount')
  })
})
