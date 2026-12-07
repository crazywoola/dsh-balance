#!/usr/bin/env node
/**
 * Fetch official DeepSeek (zh/en) and StepFun pricing pages plus the Tokener
 * public catalog, and diff them against the built-in rate tables.
 *
 * Exit 0: tables match (a Tokener catalogRevision hash-only change is a notice).
 * Exit 1: material drift in models, rates, off-peak windows, or holiday dates.
 * Exit 2: a fetch or parse error.
 */
import { spawnSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const SOURCES = {
  deepseekEn: 'https://api-docs.deepseek.com/quick_start/pricing/',
  deepseekZh: 'https://api-docs.deepseek.com/zh-cn/quick_start/pricing/',
  stepfun: 'https://platform.stepfun.com/docs/zh/guides/pricing/details',
  tokener: 'https://console.tokener.ai/api/public/v1/models',
}

const USER_AGENT = 'dsh-balance-catalog-check (+https://github.com/crazywoola/dsh-balance)'
const RATE_EPS = 1e-9

export function parseHtmlTables(html) {
  const stripped = String(html)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
  const tables = []
  const tableRe = /<table\b[^>]*>([\s\S]*?)<\/table>/gi
  let tableMatch
  while ((tableMatch = tableRe.exec(stripped)) !== null) {
    const rows = []
    const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi
    let rowMatch
    while ((rowMatch = rowRe.exec(tableMatch[1])) !== null) {
      const cells = []
      const cellRe = /<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi
      let cellMatch
      while ((cellMatch = cellRe.exec(rowMatch[1])) !== null) {
        cells.push(normalizeText(cellMatch[1]))
      }
      if (cells.some(Boolean)) rows.push(cells)
    }
    if (rows.length > 0) tables.push(rows)
  }
  return tables
}

function normalizeText(html) {
  return decodeEntities(
    html
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<\/?sup\b[^>]*>/gi, '')
      .replace(/<[^>]+>/g, ' '),
  ).replace(/\s+/g, ' ').trim()
}

function decodeEntities(text) {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(Number.parseInt(code, 16)))
}

export function stripFootnote(label) {
  return label.replace(/\(\d+\)/g, '').replace(/（\d+）/g, '').replace(/\s+/g, ' ').trim()
}

export function parseMoney(text) {
  const value = String(text).replace(/,/g, '').trim()
  const usd = value.match(/^\$([0-9]*\.?[0-9]+)$/)
  if (usd) return { currency: 'USD', value: Number(usd[1]) }
  const cny = value.match(/^([0-9]*\.?[0-9]+)\s*元$/)
  if (cny) return { currency: 'CNY', value: Number(cny[1]) }
  const bare = value.match(/^([0-9]*\.?[0-9]+)$/)
  if (bare) return { value: Number(bare[1]) }
  return null
}

function classifyMetric(label) {
  const text = label.toLowerCase().replace(/\s+/g, '')
  if (/cachehit|缓存命中/.test(text)) return 'cacheHit'
  if (/cachemiss|缓存未命中/.test(text)) return 'cacheMiss'
  if (/outputtoken|output tokens|百万tokens输出|输出tokens/.test(text)) return 'output'
  return null
}

function classifyPeriod(label) {
  const text = label.toLowerCase().replace(/\s+/g, '')
  if (/off-peak|offpeak|空闲/.test(text)) return 'offPeak'
  if (/peak|高峰/.test(text)) return 'peak'
  return null
}

function isPricingSection(label) {
  const text = stripFootnote(label).toLowerCase()
  return text === 'pricing' || text === '价格'
}

export function parseDeepSeekPricingPage(html) {
  const tables = parseHtmlTables(html)
  const table = tables.find(rows => {
    const blob = rows.map(row => row.join(' ')).join(' ')
    return /deepseek-flash/i.test(blob) && /deepseek-v4-pro/i.test(blob) && (/off-peak|空闲时段/i.test(blob))
  })
  if (table === undefined) throw new Error('DeepSeek pricing table not found')

  const models = table[0].slice(1).map(stripFootnote).filter(id => id.toLowerCase().startsWith('deepseek-'))
  if (models.length === 0) throw new Error('DeepSeek model IDs not found in the pricing table')

  const result = Object.fromEntries(models.map(id => [id, { offPeak: {}, peak: {} }]))
  let metric = null
  let inPricing = false
  for (const row of table.slice(1)) {
    let cells = row
    if (cells[0] !== undefined && isPricingSection(cells[0])) {
      inPricing = true
      cells = cells.slice(1)
    }
    if (!inPricing) continue

    let period = null
    const maybeMetric = cells[0] !== undefined ? classifyMetric(cells[0]) : null
    if (maybeMetric !== null) {
      metric = maybeMetric
      period = cells[1] !== undefined ? classifyPeriod(cells[1]) : null
      cells = cells.slice(period !== null ? 2 : 1)
    }
    else {
      period = cells[0] !== undefined ? classifyPeriod(cells[0]) : null
      if (period !== null) cells = cells.slice(1)
    }
    if (metric === null || period === null) continue
    if (cells.length < models.length) {
      throw new Error('DeepSeek pricing row is missing rates for ' + metric + ' ' + period)
    }
    for (let i = 0; i < models.length; i++) {
      const parsed = parseMoney(cells[i])
      if (parsed === null) throw new Error('Cannot parse DeepSeek rate ' + cells[i])
      result[models[i]][period][metric] = parsed.value
      result[models[i]].currency = parsed.currency
    }
  }

  for (const [model, quote] of Object.entries(result)) {
    for (const period of ['offPeak', 'peak']) {
      for (const key of ['cacheHit', 'cacheMiss', 'output']) {
        if (typeof quote[period][key] !== 'number') {
          throw new Error('DeepSeek ' + model + ' is missing ' + period + ' ' + key + ' rate')
        }
      }
    }
  }
  return result
}


export function parseDeepSeekSearchFetchPricing(html) {
  const tables = parseHtmlTables(html)
  const table = tables.find(rows => {
    const blob = rows.map(row => row.join(' ')).join(' ')
    return /search\s*api/i.test(blob) && /fetch\s*api/i.test(blob)
  })
  if (table === undefined) throw new Error('DeepSeek Search & Fetch pricing table not found')
  const rates = {}
  for (const row of table) {
    const blob = row.join(' ')
    const money = row.map(cell => parseMoney(cell)).find(item => item && item.value !== undefined)
    if (money === undefined || money.value === undefined) continue
    if (/search\s*api/i.test(blob)) rates.search = money
    else if (/fetch\s*api/i.test(blob)) rates.fetch = money
  }
  if (rates.search === undefined || rates.fetch === undefined) {
    throw new Error('DeepSeek Search & Fetch rates not found in the pricing table')
  }
  return {
    currency: rates.search.currency ?? rates.fetch.currency,
    search: rates.search.value,
    fetch: rates.fetch.value,
  }
}

export function parseStepFunTextPricingTable(html) {
  const tables = parseHtmlTables(html)
  const table = tables.find(rows => {
    const header = (rows[0] ?? []).map(cell => cell.replace(/\s+/g, ''))
    const joined = header.join('|')
    return header.length === 4 && /缓存未命中/.test(joined) && /缓存命中/.test(joined) && /输出价格/.test(joined) && !/状态/.test(joined)
  })
  if (table === undefined) throw new Error('StepFun text pricing table not found')
  const models = {}
  for (const row of table.slice(1)) {
    if (row.length < 4) continue
    const id = stripFootnote(row[0])
    const cacheMiss = parseMoney(row[1])
    const cacheHit = parseMoney(row[2])
    const output = parseMoney(row[3])
    if (!id || cacheMiss === null || cacheHit === null || output === null) {
      throw new Error('Cannot parse StepFun row: ' + row.join(' | '))
    }
    models[id] = {
      cacheMissCnyPerMillion: cacheMiss.value,
      cacheHitCnyPerMillion: cacheHit.value,
      outputCnyPerMillion: output.value,
    }
  }
  if (Object.keys(models).length === 0) throw new Error('StepFun text pricing table has no models')
  return models
}

function numberOrNull(value) {
  if (value === undefined || value === null || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

export function parseTokenerCatalog(data) {
  const catalog = typeof data === 'string' ? JSON.parse(data) : data
  if (catalog === null || typeof catalog !== 'object' || !Array.isArray(catalog.models)) {
    throw new Error('Tokener catalog is missing a models array')
  }
  const models = {}
  for (const model of catalog.models) {
    if (typeof model?.id !== 'string' || model.id.length === 0) throw new Error('Tokener catalog entry is missing an id')
    const pricing = model.pricing ?? {}
    const cacheRead = numberOrNull(pricing.cacheReadPerMillion)
    const output = numberOrNull(pricing.outputPerMillion)
    const input = numberOrNull(pricing.inputPerMillion)
    if (input === null) throw new Error('Tokener model ' + model.id + ' is missing an input rate')
    const unpublishedCacheRead = cacheRead === null || output === null
    const quote = {
      rates: {
        cacheMissUsdPerMillion: input,
        cacheHitUsdPerMillion: unpublishedCacheRead ? 0 : cacheRead,
        outputUsdPerMillion: unpublishedCacheRead ? 0 : output,
      },
    }
    if (unpublishedCacheRead) quote.unpublishedCacheRead = true
    const tiers = pricing.contextPriceTiers ?? []
    if (tiers.length > 0) {
      quote.contextPriceTiers = tiers.map(tier => ({
        thresholdTokens: Number(tier.thresholdTokens),
        cacheMissUsdPerMillion: Number(tier.inputPerMillion),
        cacheHitUsdPerMillion: Number(tier.cacheReadPerMillion),
        outputUsdPerMillion: Number(tier.outputPerMillion),
      }))
    }
    if (pricing.offPeakPricing !== undefined) {
      const offPeak = pricing.offPeakPricing
      const calendar = offPeak.calendar ?? {}
      quote.offPeakRates = {
        cacheMissUsdPerMillion: Number(offPeak.inputPerMillion),
        cacheHitUsdPerMillion: Number(offPeak.cacheReadPerMillion),
        outputUsdPerMillion: Number(offPeak.outputPerMillion),
      }
      quote.offPeakWindow = {
        validFrom: calendar.validFrom,
        validThrough: calendar.validThrough,
        holidays: [...(calendar.holidays ?? [])].slice().sort(),
        timezone: offPeak.timezone,
        peakHours: offPeak.peakHours ?? [],
        peakWeekdays: offPeak.peakWeekdays ?? [],
      }
    }
    models[model.id] = quote
  }
  return {
    schemaVersion: catalog.schemaVersion,
    catalogRevision: catalog.catalogRevision,
    models,
  }
}

function approxEqual(a, b) {
  if (Object.is(a, b)) return true
  if (typeof a !== 'number' || typeof b !== 'number') return false
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < RATE_EPS
}

function searchFetchEqual(expected, official) {
  return official !== undefined
    && approxEqual(expected.search, official.search)
    && approxEqual(expected.fetch, official.fetch)
}

function diffSearchFetch(expected, official, currency) {
  const want = currency === 'USD' ? expected.deepseekSearchFetchUsd : expected.deepseekSearchFetchCny
  if (want === undefined || official === undefined) return []
  if (searchFetchEqual(want, official)) return []
  return [finding('rate_mismatch', 'deepseek', 'search-fetch-api', 'Official Search/Fetch per-1,000 rates differ.', { expected: want, official: { search: official.search, fetch: official.fetch } })]
}


function ratesEqual(a, b, keys) {
  return keys.every(key => approxEqual(a?.[key], b?.[key]))
}

function sameStringList(a, b) {
  const left = [...(a ?? [])].map(String)
  const right = [...(b ?? [])].map(String)
  if (left.length !== right.length) return false
  return left.every((value, i) => value === right[i])
}

function sameSortedDates(a, b) {
  const left = [...(a ?? [])].map(String).sort()
  const right = [...(b ?? [])].map(String).sort()
  return sameStringList(left, right)
}

function finding(kind, provider, model, message, extra = {}) {
  return { kind, provider, ...(model === undefined ? {} : { model }), message, ...extra }
}

const USD_KEYS = { cacheHit: 'cacheHitUsdPerMillion', cacheMiss: 'cacheMissUsdPerMillion', output: 'outputUsdPerMillion' }
const CNY_KEYS = { cacheHit: 'cacheHitCnyPerMillion', cacheMiss: 'cacheMissCnyPerMillion', output: 'outputCnyPerMillion' }

function formatRates(rates, keys) {
  if (rates === undefined || rates === null) return '(missing)'
  return 'hit ' + rates[keys.cacheHit] + ' / miss ' + rates[keys.cacheMiss] + ' / out ' + rates[keys.output]
}

function diffDeepSeek(expected, official) {
  const findings = []
  const ignored = new Set(expected.deepseekIgnoredModels ?? [])
  for (const [model, want] of Object.entries(expected.deepseekUsd)) {
    const got = official[model]
    if (got === undefined) {
      findings.push(finding('missing_official', 'deepseek', model, 'Official DeepSeek page no longer lists this model.'))
      continue
    }
    const liveOffPeak = { cacheHitUsdPerMillion: got.offPeak.cacheHit, cacheMissUsdPerMillion: got.offPeak.cacheMiss, outputUsdPerMillion: got.offPeak.output }
    const livePeak = { cacheHitUsdPerMillion: got.peak.cacheHit, cacheMissUsdPerMillion: got.peak.cacheMiss, outputUsdPerMillion: got.peak.output }
    if (!ratesEqual(want.offPeak, liveOffPeak, Object.values(USD_KEYS))) {
      findings.push(finding('rate_mismatch', 'deepseek', model, 'Off-peak USD rates differ.', { expected: want.offPeak, official: liveOffPeak }))
    }
    if (!ratesEqual(want.peak, livePeak, Object.values(USD_KEYS))) {
      findings.push(finding('rate_mismatch', 'deepseek', model, 'Peak USD rates differ (expected 2x off-peak).', { expected: want.peak, official: livePeak }))
    }
  }
  for (const model of Object.keys(official)) {
    if (expected.deepseekUsd[model] === undefined && !ignored.has(model)) {
      findings.push(finding('official_only', 'deepseek', model, 'Official DeepSeek page lists a model that is not in the built-in tables.'))
    }
  }
  return findings
}

function diffStepFun(expected, official) {
  const findings = []
  for (const [model, want] of Object.entries(expected.stepfunCny)) {
    const got = official[model]
    if (got === undefined) {
      findings.push(finding('missing_official', 'stepfun', model, 'Official StepFun text pricing table no longer lists this model.'))
      continue
    }
    if (!ratesEqual(want, got, Object.values(CNY_KEYS))) {
      findings.push(finding('rate_mismatch', 'stepfun', model, 'Official CNY rates differ.', { expected: want, official: got }))
    }
  }
  for (const model of Object.keys(official)) {
    if (expected.stepfunCny[model] === undefined) {
      findings.push(finding('official_only', 'stepfun', model, 'Official StepFun text pricing table lists a model that is not in the built-in tables.'))
    }
  }
  return findings
}

function tokenerWindowEqual(expected, window) {
  return window !== undefined
    && window.validFrom === expected.tokenerOffPeakValidFrom
    && window.validThrough === expected.tokenerOffPeakValidThrough
    && window.timezone === expected.tokenerOffPeakTimezone
    && sameStringList(window.peakHours, expected.tokenerPeakHours)
    && sameStringList(window.peakWeekdays, expected.tokenerPeakWeekdays)
}

function diffTokener(expected, official) {
  const findings = []
  const notices = []
  for (const [model, want] of Object.entries(expected.tokenerModels)) {
    const got = official.models[model]
    if (got === undefined) {
      findings.push(finding('missing_official', 'tokener', model, 'The public Tokener catalog no longer lists this model.'))
      continue
    }
    if (!ratesEqual(want.rates, got.rates, Object.values(USD_KEYS)) || Boolean(want.unpublishedCacheRead) !== Boolean(got.unpublishedCacheRead)) {
      findings.push(finding('rate_mismatch', 'tokener', model, 'Public catalog base rates differ.', { expected: want.rates, official: got.rates }))
    }
    const wantTiers = want.contextPriceTiers ?? []
    const gotTiers = got.contextPriceTiers ?? []
    if (wantTiers.length !== gotTiers.length || wantTiers.some((tier, i) => {
      const other = gotTiers[i]
      return other === undefined || tier.thresholdTokens !== other.thresholdTokens || !ratesEqual(tier, other, Object.values(USD_KEYS))
    })) {
      findings.push(finding('tier_mismatch', 'tokener', model, 'Context price tiers differ.', { expected: wantTiers, official: gotTiers }))
    }
    if ((want.offPeakRates === undefined) !== (got.offPeakRates === undefined) || (want.offPeakRates !== undefined && !ratesEqual(want.offPeakRates, got.offPeakRates, Object.values(USD_KEYS)))) {
      findings.push(finding('rate_mismatch', 'tokener', model, 'Official off-peak rates differ.', { expected: want.offPeakRates, official: got.offPeakRates }))
    }
    if (got.offPeakWindow !== undefined) {
      if (!tokenerWindowEqual(expected, got.offPeakWindow)) {
        findings.push(finding('window_mismatch', 'tokener', model, 'Off-peak window (valid dates, timezone, or peak hours) differs.', { official: got.offPeakWindow }))
      }
      if (!sameSortedDates(expected.holidays, got.offPeakWindow.holidays)) {
        findings.push(finding('holiday_mismatch', 'tokener', model, 'Off-peak holiday calendar differs from the built-in Chinese public-holiday list.'))
      }
    }
    else if (want.offPeakRates !== undefined) {
      findings.push(finding('window_mismatch', 'tokener', model, 'Official off-peak window is missing from the public catalog.'))
    }
  }
  for (const model of Object.keys(official.models)) {
    if (expected.tokenerModels[model] === undefined) {
      findings.push(finding('official_only', 'tokener', model, 'The public Tokener catalog lists a model that is not in the built-in tables.'))
    }
  }
  return { findings, notices }
}

export function diffOfficialCatalog(expected, live) {
  const findings = []
  const notices = []
  const errors = []
  if (live.errors?.length) errors.push(...live.errors)

  if (live.deepseekUsd !== undefined) findings.push(...diffDeepSeek(expected, live.deepseekUsd))
  if (live.deepseekSearchFetchUsd !== undefined) findings.push(...diffSearchFetch(expected, live.deepseekSearchFetchUsd, 'USD'))
  if (live.deepseekSearchFetchCny !== undefined) findings.push(...diffSearchFetch(expected, live.deepseekSearchFetchCny, 'CNY'))
  if (live.stepfunCny !== undefined) findings.push(...diffStepFun(expected, live.stepfunCny))
  if (live.tokener !== undefined) {
    const tokener = diffTokener(expected, live.tokener)
    findings.push(...tokener.findings)
    notices.push(...tokener.notices)
    if (expected.tokenerCatalogRevision !== undefined && live.tokener.catalogRevision !== expected.tokenerCatalogRevision && findings.every(item => item.provider !== 'tokener')) {
      notices.push(finding('hash_only', 'tokener', undefined, 'catalogRevision changed but models, rates, off-peak windows and holiday dates still match.', { expectedRevision: expected.tokenerCatalogRevision, catalogRevision: live.tokener.catalogRevision }))
    }
  }

  if (live.deepseekUsd !== undefined && live.deepseekCny !== undefined) {
    const usdIds = Object.keys(live.deepseekUsd).sort()
    const cnyIds = Object.keys(live.deepseekCny).sort()
    if (!sameStringList(usdIds, cnyIds)) {
      findings.push(finding('page_mismatch', 'deepseek', undefined, 'English and Chinese official pages list different model IDs.', { english: usdIds, chinese: cnyIds }))
    }
  }

  const drift = findings.filter(item => item.kind !== 'hash_only')
  let status = 'ok'
  if (errors.length > 0) status = 'error'
  else if (drift.length > 0) status = 'drift'
  else if (notices.some(item => item.kind === 'hash_only')) status = 'hash-only'

  return { status, findings: drift, notices, errors, deepseekCny: live.deepseekCny }
}

export function formatReport(result) {
  const lines = ['[Stability] Official catalog freshness check', 'Status: ' + result.status]
  if (result.errors.length > 0) {
    lines.push('', 'Errors:')
    for (const error of result.errors) lines.push('- ' + (error.message ?? String(error)))
  }
  if (result.findings.length > 0) {
    lines.push('', 'Drift:')
    for (const item of result.findings) {
      const target = item.model ? item.provider + '/' + item.model : item.provider
      lines.push('- [' + item.kind + '] ' + target + ': ' + item.message)
      if (item.expected !== undefined) lines.push('    expected: ' + JSON.stringify(item.expected))
      if (item.official !== undefined) lines.push('    official: ' + JSON.stringify(item.official))
    }
  }
  if (result.notices.length > 0) {
    lines.push('', 'Notices:')
    for (const item of result.notices) {
      const target = item.model ? item.provider + '/' + item.model : item.provider
      lines.push('- [' + item.kind + '] ' + target + ': ' + item.message)
      if (item.expectedRevision !== undefined) lines.push('    expected: ' + item.expectedRevision)
      if (item.catalogRevision !== undefined) lines.push('    official: ' + item.catalogRevision)
    }
  }
  if (result.deepseekCny !== undefined) {
    lines.push('', 'DeepSeek official CNY list prices (informational; not compared to USD tables):')
    for (const [model, quote] of Object.entries(result.deepseekCny)) {
      lines.push('- ' + model + ' off-peak ' + formatRates({ cacheHitCnyPerMillion: quote.offPeak.cacheHit, cacheMissCnyPerMillion: quote.offPeak.cacheMiss, outputCnyPerMillion: quote.offPeak.output }, CNY_KEYS)
        + '; peak ' + formatRates({ cacheHitCnyPerMillion: quote.peak.cacheHit, cacheMissCnyPerMillion: quote.peak.cacheMiss, outputCnyPerMillion: quote.peak.output }, CNY_KEYS))
    }
  }
  if (result.status === 'ok' || result.status === 'hash-only') {
    lines.push('', 'Built-in DeepSeek USD, StepFun CNY, Search/Fetch per-call rates and Tokener catalog tables match the official sources.')
  }
  return lines.join('\n') + '\n'
}

export function exitCodeFor(result) {
  if (result.status === 'error') return 2
  if (result.status === 'drift') return 1
  return 0
}

export function loadExpectedCatalog() {
  const loader = fileURLToPath(new URL('./official-catalog.ts', import.meta.url))
  const spawned = spawnSync(process.execPath, ['--experimental-strip-types', '--no-warnings=ExperimentalWarning', loader], {
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
  })
  if (spawned.status !== 0) {
    throw new Error('Failed to load official catalog expectations: ' + (spawned.stderr || spawned.stdout || 'exit ' + spawned.status))
  }
  return JSON.parse(spawned.stdout)
}

function parseArgs(argv) {
  const options = { fixtureDir: undefined, jsonOut: undefined, timeoutMs: 20_000 }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--fixture-dir') options.fixtureDir = argv[++i]
    else if (arg === '--json-out') options.jsonOut = argv[++i]
    else if (arg === '--timeout-ms') options.timeoutMs = Number(argv[++i])
    else if (arg === '--help' || arg === '-h') options.help = true
    else throw new Error('Unknown argument: ' + arg)
  }
  return options
}

async function fetchText(url, timeoutMs) {
  let lastError
  for (let attempt = 1; attempt <= 3; attempt++) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetch(url, {
        headers: { 'user-agent': USER_AGENT, accept: 'text/html,application/json;q=0.9,*/*;q=0.8' },
        signal: controller.signal,
        redirect: 'follow',
      })
      if (!response.ok) {
        lastError = new Error('GET ' + url + ' returned ' + response.status)
        if (response.status >= 500 && attempt < 3) continue
        throw lastError
      }
      return await response.text()
    } catch (error) {
      lastError = error
      if (attempt < 3) continue
      throw lastError
    } finally {
      clearTimeout(timer)
    }
  }
  throw lastError
}

async function readSource(name, filename, url, options) {
  if (options.fixtureDir !== undefined) {
    return await readFile(join(options.fixtureDir, filename), 'utf8')
  }
  return await fetchText(url, options.timeoutMs)
}

export async function collectLiveCatalog(options, fetchers = { readSource }) {
  const errors = []
  const live = { errors }
  const jobs = [
    ['deepseekUsd', 'deepseek-en.html', SOURCES.deepseekEn, text => parseDeepSeekPricingPage(text)],
    ['deepseekCny', 'deepseek-zh.html', SOURCES.deepseekZh, text => parseDeepSeekPricingPage(text)],
    ['stepfunCny', 'stepfun.html', SOURCES.stepfun, text => parseStepFunTextPricingTable(text)],
    ['tokener', 'tokener.json', SOURCES.tokener, text => parseTokenerCatalog(text)],
  ]
  const results = await Promise.allSettled(jobs.map(async ([key, filename, url, parse]) => {
    const body = await fetchers.readSource(key, filename, url, options)
    const value = parse(body)
    const extra = {}
    if (key === 'deepseekUsd') extra.deepseekSearchFetchUsd = parseDeepSeekSearchFetchPricing(body)
    if (key === 'deepseekCny') extra.deepseekSearchFetchCny = parseDeepSeekSearchFetchPricing(body)
    return { key, value, extra }
  }))
  for (const result of results) {
    if (result.status === 'fulfilled') {
      live[result.value.key] = result.value.value
      Object.assign(live, result.value.extra)
    }
    else errors.push({ message: result.reason?.message ?? String(result.reason) })
  }
  return live
}

export async function runCatalogCheck(options = {}) {
  const expected = options.expected ?? loadExpectedCatalog()
  const live = await collectLiveCatalog(options)
  return diffOfficialCatalog(expected, live)
}

function helpText() {
  return [
    'Usage: pnpm check-prices [--fixture-dir <dir>] [--json-out <file>] [--timeout-ms <n>]',
    '',
    'Fetches official DeepSeek (zh/en) and StepFun pricing pages and the Tokener',
    'public catalog, then diffs them against src/billing.ts and src/tokener-pricing.ts.',
    'A fixture directory should contain deepseek-en.html, deepseek-zh.html,',
    'stepfun.html and tokener.json.',
    '',
  ].join('\n')
}

async function main(argv) {
  const options = parseArgs(argv)
  if (options.help) {
    process.stdout.write(helpText())
    return 0
  }
  const result = await runCatalogCheck(options)
  const report = formatReport(result)
  process.stdout.write(report)
  if (options.jsonOut !== undefined) {
    await writeFile(options.jsonOut, JSON.stringify(result, null, 2) + '\n')
  }
  return exitCodeFor(result)
}

const entry = process.argv[1]
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  main(process.argv.slice(2)).then(code => {
    process.exitCode = code
  }, error => {
    process.stderr.write(String(error?.stack ?? error) + '\n')
    process.exitCode = 2
  })
}
