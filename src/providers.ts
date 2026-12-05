/** Browser-safe provider metadata. Credentials and wire parsers stay on the Host. */
export const BALANCE_PROVIDERS = [
  { id: 'deepseek', aliases: ['deepseek-official', 'deepseek-account'], name: 'DeepSeek', apiKeyRef: 'DEEPSEEK_API_KEY', baseUrl: 'https://api.deepseek.com', supportsBalance: true },
  { id: 'stepfun', aliases: [], name: 'StepFun', apiKeyRef: 'STEPFUN_API_KEY', baseUrl: 'https://api.stepfun.com/v1', supportsBalance: true },
  { id: 'tokener', aliases: ['tokener.ai', 'tokener-claude', 'tokner'], name: 'Tokener', apiKeyRef: 'TOKENER_API_KEY', baseUrl: 'https://api.tokener.ai/v1', supportsBalance: false },
] as const

export type BalanceProviderId = typeof BALANCE_PROVIDERS[number]['id']

/** Lowercase id with punctuation and whitespace removed, for typo and punctuation-tolerant matching. */
export function compactProviderId(id: string): string {
  return id.trim().toLowerCase().replace(/[^a-z0-9]+/g, '')
}

function providerKeys(provider: (typeof BALANCE_PROVIDERS)[number]): readonly string[] {
  return [provider.id, ...provider.aliases]
}

/** Whether two compact provider ids differ by a single insertion, deletion or substitution. */
function isSingleEditTypo(input: string, expected: string): boolean {
  if (input === expected) return false
  if (input.length < 5 || expected.length < 5) return false
  if (Math.abs(input.length - expected.length) > 1) return false
  let i = 0
  let j = 0
  let edits = 0
  while (i < input.length && j < expected.length) {
    if (input[i] === expected[j]) {
      i += 1
      j += 1
      continue
    }
    edits += 1
    if (edits > 1) return false
    if (input.length > expected.length) i += 1
    else if (input.length < expected.length) j += 1
    else {
      i += 1
      j += 1
    }
  }
  return edits + (input.length - i) + (expected.length - j) === 1
}

/**
 * Resolve a session-log or config provider id to a built-in catalog.
 * Matches the canonical id, documented aliases, case and punctuation variants,
 * and a single-character typo of a canonical id (for example `tokner`).
 * Custom ids such as `deepseek-account` and `tokener-claude` share that catalog;
 * they are not separate providers.
 */
export function findBalanceProvider(id: string) {
  const normalized = id.trim().toLowerCase()
  if (normalized.length === 0) return undefined
  const compact = compactProviderId(normalized)

  const exact = BALANCE_PROVIDERS.find(provider =>
    providerKeys(provider).some(key => key === normalized || compactProviderId(key) === compact),
  )
  if (exact !== undefined) return exact

  const typoMatches = BALANCE_PROVIDERS.filter(provider => isSingleEditTypo(compact, compactProviderId(provider.id)))
  return typoMatches.length === 1 ? typoMatches[0] : undefined
}

/** Session-log provider ids that are not just a case or punctuation variant of the canonical id. */
export function notableSourceProviders(provider: string, sources: readonly string[] = []): string[] {
  const compactCanonical = compactProviderId(provider)
  const seen = new Set<string>()
  const notable: string[] = []
  for (const source of sources) {
    const trimmed = source.trim()
    if (trimmed.length === 0) continue
    if (compactProviderId(trimmed) === compactCanonical) continue
    const key = trimmed.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    notable.push(trimmed)
  }
  return notable.sort((a, b) => a.localeCompare(b))
}
