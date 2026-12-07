import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { officialCatalogExpectations, TOKENER_SNAPSHOT_CATALOG_REVISION } from '../scripts/official-catalog.ts'
import {
  diffOfficialCatalog,
  exitCodeFor,
  parseDeepSeekPricingPage,
  parseHtmlTables,
  parseStepFunTextPricingTable,
  parseTokenerCatalog,
  parseDeepSeekSearchFetchPricing,
} from '../scripts/check-prices.mjs'

const fixtureDir = join(dirname(fileURLToPath(import.meta.url)), 'fixtures')
const pricingDir = join(fixtureDir, 'pricing')

function readPricing(name: string): string {
  return readFileSync(join(pricingDir, name), 'utf8')
}

describe('official catalog expectations', () => {
  it('exposes current official DeepSeek, StepFun and Tokener tables', () => {
    const expected = officialCatalogExpectations()
    expect(expected.deepseekUsd['deepseek-flash']?.offPeak).toEqual({
      cacheHitUsdPerMillion: 0.003,
      cacheMissUsdPerMillion: 0.15,
      outputUsdPerMillion: 0.60,
    })
    expect(expected.deepseekUsd['deepseek-v4-pro']?.peak).toEqual({
      cacheHitUsdPerMillion: 0.044,
      cacheMissUsdPerMillion: 1.32,
      outputUsdPerMillion: 3.96,
    })
    expect(expected.deepseekIgnoredModels).toEqual([
      'deepseek-chat',
      'deepseek-reasoner',
      'deepseek-v4-flash',
      'deepseek-v4-flash-vision-exp',
    ])
    expect(expected.stepfunCny['step-5-preview']).toEqual({
      cacheHitCnyPerMillion: 0.70,
      cacheMissCnyPerMillion: 7,
      outputCnyPerMillion: 20,
    })
    expect(expected.tokenerCatalogRevision).toBe(TOKENER_SNAPSHOT_CATALOG_REVISION)
    expect(expected.tokenerModels['deepseek-flash']?.offPeakRates).toEqual({
      cacheMissUsdPerMillion: 0.15,
      cacheHitUsdPerMillion: 0.003,
      outputUsdPerMillion: 0.6,
    })
    expect(expected.holidays).toHaveLength(62)
    expect(expected.deepseekSearchFetchUsd).toEqual({ search: 0.75, fetch: 0.75 })
    expect(expected.deepseekSearchFetchCny).toEqual({ search: 5, fetch: 5 })
  })
})

describe('pricing page parsers', () => {
  it('reads official DeepSeek USD rates from the English page table', () => {
    const parsed = parseDeepSeekPricingPage(readPricing('deepseek-en.html'))
    expect(Object.keys(parsed).sort()).toEqual(['deepseek-flash', 'deepseek-v4-pro'])
    expect(parsed['deepseek-flash']).toEqual({
      currency: 'USD',
      offPeak: { cacheHit: 0.003, cacheMiss: 0.15, output: 0.6 },
      peak: { cacheHit: 0.006, cacheMiss: 0.3, output: 1.2 },
    })
    expect(parsed['deepseek-v4-pro']).toEqual({
      currency: 'USD',
      offPeak: { cacheHit: 0.022, cacheMiss: 0.66, output: 1.98 },
      peak: { cacheHit: 0.044, cacheMiss: 1.32, output: 3.96 },
    })
  })

  it('reads official DeepSeek CNY rates from the Chinese page table', () => {
    const parsed = parseDeepSeekPricingPage(readPricing('deepseek-zh.html'))
    expect(parsed['deepseek-flash']?.currency).toBe('CNY')
    expect(parsed['deepseek-flash']?.offPeak).toEqual({ cacheHit: 0.02, cacheMiss: 1, output: 4 })
    expect(parsed['deepseek-v4-pro']?.peak).toEqual({ cacheHit: 0.30, cacheMiss: 9.0, output: 27.0 })
  })

  it('reads official Search and Fetch per-call rates from both pricing pages', () => {
    expect(parseDeepSeekSearchFetchPricing(readPricing('deepseek-en.html'))).toEqual({
      currency: 'USD', search: 0.75, fetch: 0.75,
    })
    expect(parseDeepSeekSearchFetchPricing(readPricing('deepseek-zh.html'))).toEqual({
      currency: 'CNY', search: 5, fetch: 5,
    })
  })

  it('reads the StepFun text-model table, including untracked official models', () => {
    const tracked = parseStepFunTextPricingTable(readPricing('stepfun-tracked.html'))
    expect(tracked['step-5-preview']).toEqual({
      cacheHitCnyPerMillion: 0.70,
      cacheMissCnyPerMillion: 7,
      outputCnyPerMillion: 20,
    })
    expect(tracked['step-5']).toEqual(tracked['step-5-preview'])
    const live = parseStepFunTextPricingTable(readPricing('stepfun-live.html'))
    expect(live['step-6']).toEqual(live['step-5-preview'])
    expect(Object.keys(live)).toContain('step-1o-turbo-vision')
  })

  it('ignores non-table markup and keeps footnote model ids tidy', () => {
    const tables = parseHtmlTables(readPricing('deepseek-en.html'))
    expect(tables[0]?.[0]?.slice(1)).toEqual(['deepseek-flash(1)', 'deepseek-v4-pro'])
  })
})

describe('catalog diff', () => {
  const expected = officialCatalogExpectations()

  function matchingLive(overrides: Record<string, unknown> = {}) {
    const tokener = parseTokenerCatalog(readFileSync(join(fixtureDir, 'tokener-public-catalog-2026-12-05.json'), 'utf8'))
    return {
      deepseekUsd: parseDeepSeekPricingPage(readPricing('deepseek-en.html')),
      deepseekCny: parseDeepSeekPricingPage(readPricing('deepseek-zh.html')),
      stepfunCny: parseStepFunTextPricingTable(readPricing('stepfun-tracked.html')),
      tokener,
      ...overrides,
    }
  }

  it('matches current official fixtures against the built-in tables', () => {
    const result = diffOfficialCatalog(expected, matchingLive())
    expect(result.status).toBe('ok')
    expect(result.findings).toEqual([])
    expect(result.notices).toEqual([])
    expect(exitCodeFor(result)).toBe(0)
  })

  it('treats a Tokener catalogRevision-only change as a non-failing notice', () => {
    const tokener = parseTokenerCatalog(readFileSync(join(fixtureDir, 'tokener-public-catalog-2026-12-05.json'), 'utf8'))
    tokener.catalogRevision = 'sha256:89fc2c07a2083968b3c4d3af58ae0ebfae912cae7932e3873d647ec635211c61'
    const result = diffOfficialCatalog(expected, matchingLive({ tokener }))
    expect(result.status).toBe('hash-only')
    expect(result.findings).toEqual([])
    expect(result.notices[0]?.kind).toBe('hash_only')
    expect(exitCodeFor(result)).toBe(0)
  })

  it('reports StepFun official_only models such as a newly listed step-6', () => {
    const result = diffOfficialCatalog(expected, matchingLive({
      stepfunCny: parseStepFunTextPricingTable(readPricing('stepfun-live.html')),
    }))
    expect(result.status).toBe('drift')
    expect(result.findings).toEqual([
      expect.objectContaining({ kind: 'official_only', provider: 'stepfun', model: 'step-6' }),
    ])
    expect(exitCodeFor(result)).toBe(1)
  })

  it('reports a Search/Fetch per-call rate change', () => {
    const result = diffOfficialCatalog(expected, matchingLive({
      deepseekSearchFetchUsd: { currency: 'USD', search: 1.5, fetch: 0.75 },
    }))
    expect(result.status).toBe('drift')
    expect(result.findings.some(item => item.kind === 'rate_mismatch' && item.model === 'search-fetch-api')).toBe(true)
  })

  it('reports a DeepSeek off-peak rate change', () => {
    const official = parseDeepSeekPricingPage(readPricing('deepseek-en.html'))
    const flash = official['deepseek-flash']
    if (flash === undefined) throw new Error('missing flash')
    flash.offPeak.cacheMiss = 0.2
    const result = diffOfficialCatalog(expected, matchingLive({ deepseekUsd: official }))
    expect(result.status).toBe('drift')
    expect(result.findings.some(item => item.kind === 'rate_mismatch' && item.model === 'deepseek-flash')).toBe(true)
  })

  it('reports a Tokener context-tier or off-peak window change', () => {
    const tokener = parseTokenerCatalog(readFileSync(join(fixtureDir, 'tokener-public-catalog-2026-12-05.json'), 'utf8'))
    const haiku = tokener.models['claude-haiku-5-5']
    const tier = haiku?.contextPriceTiers?.[0]
    if (tier === undefined) throw new Error('missing haiku tier')
    tier.cacheMissUsdPerMillion = 9
    const tiers = diffOfficialCatalog(expected, matchingLive({ tokener }))
    expect(tiers.findings.some(item => item.kind === 'tier_mismatch' && item.model === 'claude-haiku-5-5')).toBe(true)

    const windowed = parseTokenerCatalog(readFileSync(join(fixtureDir, 'tokener-public-catalog-2026-12-05.json'), 'utf8'))
    const flashWindow = windowed.models['deepseek-flash']?.offPeakWindow
    if (flashWindow === undefined) throw new Error('missing flash window')
    flashWindow.validThrough = '2026-12-31'
    const windows = diffOfficialCatalog(expected, matchingLive({ tokener: windowed }))
    expect(windows.findings.some(item => item.kind === 'window_mismatch' && item.model === 'deepseek-flash')).toBe(true)

    const holidays = parseTokenerCatalog(readFileSync(join(fixtureDir, 'tokener-public-catalog-2026-12-05.json'), 'utf8'))
    const holidayWindow = holidays.models['deepseek-flash']?.offPeakWindow
    if (holidayWindow === undefined) throw new Error('missing holiday window')
    holidayWindow.holidays = holidayWindow.holidays.filter(day => day !== '2027-10-07')
    const holidayDiff = diffOfficialCatalog(expected, matchingLive({ tokener: holidays }))
    expect(holidayDiff.findings.some(item => item.kind === 'holiday_mismatch')).toBe(true)
  })
})

describe('check-prices CLI', () => {
  it('exits 0 on matching fixtures and 1 when StepFun lists an untracked model', () => {
    const expected = officialCatalogExpectations()
    const tokener = readFileSync(join(fixtureDir, 'tokener-public-catalog-2026-12-05.json'), 'utf8')
    const script = fileURLToPath(new URL('../scripts/check-prices.mjs', import.meta.url))

    const okDir = mkdtempSync(join(tmpdir(), 'dsh-balance-prices-ok-'))
    writeFileSync(join(okDir, 'deepseek-en.html'), readPricing('deepseek-en.html'))
    writeFileSync(join(okDir, 'deepseek-zh.html'), readPricing('deepseek-zh.html'))
    writeFileSync(join(okDir, 'stepfun.html'), readPricing('stepfun-tracked.html'))
    writeFileSync(join(okDir, 'tokener.json'), tokener)
    const ok = spawnSync(process.execPath, [script, '--fixture-dir', okDir, '--json-out', join(okDir, 'out.json')], { encoding: 'utf8' })
    expect(ok.status).toBe(0)
    expect(ok.stdout).toContain('Status: ok')
    expect(JSON.parse(readFileSync(join(okDir, 'out.json'), 'utf8')).status).toBe('ok')
    expect(expected.deepseekUsd['deepseek-flash']).toBeDefined()

    const driftDir = mkdtempSync(join(tmpdir(), 'dsh-balance-prices-drift-'))
    writeFileSync(join(driftDir, 'deepseek-en.html'), readPricing('deepseek-en.html'))
    writeFileSync(join(driftDir, 'deepseek-zh.html'), readPricing('deepseek-zh.html'))
    writeFileSync(join(driftDir, 'stepfun.html'), readPricing('stepfun-live.html'))
    writeFileSync(join(driftDir, 'tokener.json'), tokener)
    const drift = spawnSync(process.execPath, [script, '--fixture-dir', driftDir], { encoding: 'utf8' })
    expect(drift.status).toBe(1)
    expect(drift.stdout).toContain('official_only')
    expect(drift.stdout).toContain('step-6')
  })
})
