import type { AdviceCaveat, AdviceEstimate, AdvicePeriod, AdviceStep, AdviceSuccess } from './advice.ts'
import type { AdviceBudget, AdviceDailyBudget } from './budget.ts'
import type { BillingUsage } from './billing.ts'
import { buildAdviceForSession } from './session-advice.ts'
import type { SessionAdviceRequest } from './session-advice.ts'

/** Model-facing name of the read-only next-turn advisor tool. */
export const ADVISE_TOOL_NAME = 'dsh_balance_advise'

/** Model-facing description: estimates only, current session only, never mutates. */
export const ADVISE_TOOL_DESCRIPTION = 'Read-only next-turn cost estimates for the current session only. Returns four-way estimates (continue now, wait for the next peak/off-peak change, /compact now, or start a fresh session), plus alternatives: the next continue-turn on other models (models already seen in the session, configured providers, and any optional compare entries given as "provider:model"). Alternatives include the same typical per-turn Search/Fetch fee as continue now. Invalid compare entries are ignored and listed in compareNotes; session ids are never accepted as arguments. This tool never changes models, never compacts, never mutates the session, and never includes prompt or session text. Estimates only — not a bill and not a command to act.'

/** Upper bound on compare entries accepted per call, to keep the output small. */
export const ADVISE_TOOL_COMPARE_LIMIT = 10

export interface AdviseToolAgent {
  session: { id: unknown }
  model?: { current: () => { provider?: string; model?: string } | undefined | null }
}

export interface AdviseToolExec {
  agent?: AdviseToolAgent
  signal: AbortSignal
}

export type AdviseToolLookup = Omit<SessionAdviceRequest, 'sessionId' | 'current' | 'compare' | 'refresh' | 'at' | 'signal'>

interface TextContentBlock {
  type: 'text'
  text: string
}

interface GenericCallView {
  card: 'generic'
  title: string
  kind?: 'read' | 'edit' | 'delete' | 'move' | 'search' | 'execute' | 'fetch' | 'other'
  content?: TextContentBlock[]
}

interface GenericResultView {
  card: 'generic'
  title?: string
  content?: TextContentBlock[]
}

interface ToolResult {
  content: TextContentBlock[]
  isError: boolean
}

export interface AdviseEstimateView {
  provider: string
  model: string
  at: string
  period: AdvicePeriod
  pricingVersion: string
  costUsd: number | null
  costCny?: number
  combinedCny: number | null
  /** Typical per-turn Search/Fetch fee (USD) included in this estimate, when any. */
  toolFeeUsd?: number
}

export interface AdviseToolPayload {
  ok: true
  estimateOnly: true
  sessionId: string
  fetchedAt: string
  currentPeriod: AdvicePeriod
  nextChangeAt: string | null
  sampleSize: number
  sampleLimit: number
  tokenShape: BillingUsage | null
  current?: { provider: string; model: string }
  cheapest?: AdviceStep
  /** True when `cheapest` compared CNY token costs and left out an unconverted USD Search/Fetch fee. */
  cheapestExcludesToolFee?: true
  now?: AdviseEstimateView
  afterChange?: AdviseEstimateView
  fresh?: AdviseEstimateView
  compact?: AdviseEstimateView
  /** Next continue-turn on other models; includes the typical per-turn Search/Fetch fee like `now`. */
  alternatives: AdviseEstimateView[]
  /** Median per-turn billed Search/Fetch fee (USD) included in now / after-change / alternatives. */
  typicalToolFeeUsd?: number
  /** Notes about ignored or capped `compare` entries. */
  compareNotes?: string[]
  coverage: {
    requests: number
    pricedRequests: number
    freeRequests: number
    unpricedRequests: number
    status: AdviceSuccess['coverage']['status']
  }
  budget?: Pick<AdviceBudget, 'currency' | 'limit' | 'spent' | 'remaining' | 'usedShare' | 'level' | 'spentPartial' | 'suggested' | 'suggestedCost' | 'stepsWithinBudget' | 'stepsUnknown' | 'toolFeeExcluded'>
  dailyBudget?: Pick<AdviceDailyBudget, 'currency' | 'limit' | 'spent' | 'remaining' | 'usedShare' | 'level' | 'spentPartial' | 'suggested' | 'suggestedCost' | 'stepsWithinBudget' | 'stepsUnknown' | 'toolFeeExcluded' | 'timeZone' | 'date' | 'sessions' | 'skippedSessions'>
  caveats: AdviceCaveat[]
}

export interface AdviseToolDefinition {
  name: string
  description: string
  parameters: {
    type: 'object'
    properties: {
      compare?: {
        type: 'array'
        items: { type: 'string' }
        description: string
      }
    }
    additionalProperties: boolean
  }
  output: {
    schema: Record<string, unknown>
    render: (args: unknown, value: AdviseToolPayload) => TextContentBlock[]
  }
  isConcurrencySafe: (args: unknown) => boolean
  execute: (args: unknown, exec: AdviseToolExec) => Promise<AdviseToolPayload>
  presentCall: (args: unknown) => GenericCallView
  presentResult: (args: unknown, result: ToolResult) => GenericResultView
}

const MISSING_AGENT_ERROR = 'dsh_balance_advise can only run inside a session agent turn. It never accepts a session id argument and cannot query other sessions.'
const SESSION_MISSING_ERROR = 'dsh_balance_advise could not find or read the current session.'
const SESSION_UNAVAILABLE_ERROR = 'dsh_balance_advise could not read usage for the current session. Retry later; the payload never includes prompt or session text.'

function compactEstimate(estimate: AdviceEstimate): AdviseEstimateView {
  return {
    provider: estimate.provider,
    model: estimate.model,
    at: estimate.at,
    period: estimate.period,
    pricingVersion: estimate.pricingVersion,
    costUsd: estimate.costUsd,
    ...(estimate.costCny === undefined ? {} : { costCny: estimate.costCny }),
    combinedCny: estimate.combinedCny,
    ...(estimate.toolFeeUsd === undefined ? {} : { toolFeeUsd: estimate.toolFeeUsd }),
  }
}

export interface AdviseCompareParse {
  compare: { provider: string; model: string }[]
  notes: string[]
}

const FORBIDDEN_ARG_KEYS = ['session', 'sessionId', 'session_id']

/**
 * Parse the optional `compare` tool argument like the HTTP `compare=provider:model`
 * query. Invalid entries are ignored and reported in `notes` instead of failing the
 * whole call, so the four-way estimate is still returned. Session-id arguments are
 * never honoured: the tool always uses the calling agent's session.
 */
export function parseAdviseToolCompare(args: unknown): AdviseCompareParse {
  const compare: { provider: string; model: string }[] = []
  const notes: string[] = []
  if (args === null || typeof args !== 'object' || Array.isArray(args)) {
    if (args !== undefined && args !== null) notes.push('Arguments must be an object; ignored.')
    return { compare, notes }
  }
  const record = args as Record<string, unknown>
  for (const key of FORBIDDEN_ARG_KEYS) {
    if (key in record) notes.push(`Argument "${key}" is ignored: dsh_balance_advise always uses the current session.`)
  }
  const raw = record.compare
  if (raw === undefined) return { compare, notes }
  const entries = Array.isArray(raw) ? raw : [raw]
  if (!Array.isArray(raw)) notes.push('compare was not an array; treated as a single entry.')
  for (const entry of entries) {
    if (typeof entry !== 'string') {
      notes.push(`Ignored compare entry ${JSON.stringify(entry) ?? String(entry)}: expected a "provider:model" string.`)
      continue
    }
    const separator = entry.indexOf(':')
    const provider = separator <= 0 ? '' : entry.slice(0, separator).trim()
    const model = separator <= 0 ? '' : entry.slice(separator + 1).trim()
    if (provider.length === 0 || model.length === 0) {
      notes.push(`Ignored compare entry "${entry}": expected "provider:model".`)
      continue
    }
    if (compare.length >= ADVISE_TOOL_COMPARE_LIMIT) {
      notes.push(`Ignored compare entry "${entry}": at most ${ADVISE_TOOL_COMPARE_LIMIT} compare entries are used.`)
      continue
    }
    compare.push({ provider, model })
  }
  return { compare, notes }
}

/** Canonical tool payload derived from AdviceSuccess, with no prompt or session text. */
export function toAdviseToolPayload(advice: AdviceSuccess, compareNotes: readonly string[] = []): AdviseToolPayload {
  return {
    ok: true,
    estimateOnly: true,
    sessionId: advice.sessionId,
    fetchedAt: advice.fetchedAt,
    currentPeriod: advice.currentPeriod,
    nextChangeAt: advice.nextChangeAt,
    sampleSize: advice.sampleSize,
    sampleLimit: advice.sampleLimit,
    tokenShape: advice.tokenShape,
    ...(advice.current === undefined ? {} : { current: advice.current }),
    ...(advice.cheapest === undefined ? {} : { cheapest: advice.cheapest }),
    ...(advice.cheapestExcludesToolFee === true ? { cheapestExcludesToolFee: true } : {}),
    ...(advice.now === undefined ? {} : { now: compactEstimate(advice.now) }),
    ...(advice.afterChange === undefined ? {} : { afterChange: compactEstimate(advice.afterChange) }),
    ...(advice.fresh === undefined ? {} : { fresh: compactEstimate(advice.fresh) }),
    ...(advice.compact === undefined ? {} : { compact: compactEstimate(advice.compact) }),
    alternatives: advice.alternatives.map(compactEstimate),
    ...(advice.typicalToolFeeUsd === undefined ? {} : { typicalToolFeeUsd: advice.typicalToolFeeUsd }),
    ...(compareNotes.length === 0 ? {} : { compareNotes: [...compareNotes] }),
    coverage: {
      requests: advice.coverage.requests,
      pricedRequests: advice.coverage.pricedRequests,
      freeRequests: advice.coverage.freeRequests,
      unpricedRequests: advice.coverage.unpricedRequests,
      status: advice.coverage.status,
    },
    ...(advice.budget === undefined ? {} : {
      budget: {
        currency: advice.budget.currency,
        limit: advice.budget.limit,
        spent: advice.budget.spent,
        remaining: advice.budget.remaining,
        usedShare: advice.budget.usedShare,
        level: advice.budget.level,
        spentPartial: advice.budget.spentPartial,
        ...(advice.budget.suggested === undefined ? {} : { suggested: advice.budget.suggested }),
        ...(advice.budget.suggestedCost === undefined ? {} : { suggestedCost: advice.budget.suggestedCost }),
        stepsWithinBudget: [...advice.budget.stepsWithinBudget],
        ...(advice.budget.stepsUnknown === undefined ? {} : { stepsUnknown: [...advice.budget.stepsUnknown] }),
        ...(advice.budget.toolFeeExcluded === true ? { toolFeeExcluded: true } : {}),
      },
    }),
    ...(advice.dailyBudget === undefined ? {} : {
      dailyBudget: {
        currency: advice.dailyBudget.currency,
        limit: advice.dailyBudget.limit,
        spent: advice.dailyBudget.spent,
        remaining: advice.dailyBudget.remaining,
        usedShare: advice.dailyBudget.usedShare,
        level: advice.dailyBudget.level,
        spentPartial: advice.dailyBudget.spentPartial,
        ...(advice.dailyBudget.suggested === undefined ? {} : { suggested: advice.dailyBudget.suggested }),
        ...(advice.dailyBudget.suggestedCost === undefined ? {} : { suggestedCost: advice.dailyBudget.suggestedCost }),
        stepsWithinBudget: [...advice.dailyBudget.stepsWithinBudget],
        ...(advice.dailyBudget.stepsUnknown === undefined ? {} : { stepsUnknown: [...advice.dailyBudget.stepsUnknown] }),
        ...(advice.dailyBudget.toolFeeExcluded === true ? { toolFeeExcluded: true } : {}),
        timeZone: advice.dailyBudget.timeZone,
        date: advice.dailyBudget.date,
        sessions: advice.dailyBudget.sessions,
        skippedSessions: advice.dailyBudget.skippedSessions,
      },
    }),
    caveats: [...advice.caveats],
  }
}

function roundText(value: number): string {
  return String(Math.round(value * 1_000_000) / 1_000_000)
}

function formatCost(estimate: AdviseEstimateView): string {
  const parts: string[] = []
  if (estimate.costUsd !== null) {
    const fee = estimate.costCny !== undefined && estimate.toolFeeUsd !== undefined ? ' (Search/Fetch fee)' : ''
    parts.push(`USD ${estimate.costUsd}${fee}`)
  }
  if (estimate.costCny !== undefined) parts.push(`CNY ${estimate.costCny}`)
  if (estimate.combinedCny !== null && estimate.costUsd !== null) parts.push(`combined CNY ${estimate.combinedCny}`)
  return parts.length === 0 ? 'unpriced' : parts.join(' / ')
}

const STEP_NAMES: Record<AdviceStep, string> = { now: 'continue', 'after-change': 'wait for next change', fresh: 'fresh session', compact: '/compact' }

type ToolBudgetView = NonNullable<AdviseToolPayload['budget']>

/** Budget detail: steps that fit, steps that could not be judged in the budget currency, and omitted USD tool fees. */
function budgetDetail(budget: ToolBudgetView): string {
  const parts: string[] = []
  if (budget.stepsWithinBudget.length > 0) parts.push(` Fits: ${budget.stepsWithinBudget.map(step => STEP_NAMES[step]).join(', ')}.`)
  else if (budget.level !== 'ok' && (budget.stepsUnknown ?? []).length === 0) parts.push(' No step fits the remaining budget.')
  if ((budget.stepsUnknown ?? []).length > 0) {
    parts.push(` Some steps can't be judged in the ${budget.currency} budget (priced in the other currency, no usdToCny): ${budget.stepsUnknown!.map(step => STEP_NAMES[step]).join(', ')}.`)
  }
  if (budget.toolFeeExcluded === true) parts.push(' CNY step amounts leave out an unconverted USD Search/Fetch fee.')
  return parts.join('')
}

function formatStep(label: string, estimate: AdviseEstimateView | undefined, cheapest?: AdviceStep, step?: AdviceStep): string {
  if (estimate === undefined) return `${label}: n/a`
  const best = cheapest !== undefined && cheapest === step ? ' (cheapest)' : ''
  return `${label}${best}: ${estimate.provider}/${estimate.model} · ${estimate.period} · ${formatCost(estimate)} · ${estimate.pricingVersion}`
}

/** Concise model-facing text for the four-way estimate. Does not invent prices. */
export function renderAdviseToolText(payload: AdviseToolPayload): string {
  const lines: string[] = [
    'Read-only next-turn estimates for the current session. This is not a bill and does not compact or switch models.',
    `Session ${payload.sessionId}. Current period: ${payload.currentPeriod}. Sample ${payload.sampleSize}/${payload.sampleLimit}. Coverage: ${payload.coverage.status} (${payload.coverage.pricedRequests} priced / ${payload.coverage.requests} requests).`,
  ]
  if (payload.current !== undefined) lines.push(`Current model: ${payload.current.provider}/${payload.current.model}.`)
  if (payload.cheapest !== undefined) {
    const note = payload.cheapestExcludesToolFee === true ? ' (compared CNY token costs; an unconverted USD Search/Fetch fee is left out)' : ''
    lines.push(`Cheapest step: ${payload.cheapest}${note}.`)
  }
  lines.push(formatStep('Continue now', payload.now, payload.cheapest, 'now'))
  lines.push(formatStep('Wait for off-peak / next change', payload.afterChange, payload.cheapest, 'after-change'))
  lines.push(formatStep('Fresh session', payload.fresh, payload.cheapest, 'fresh'))
  lines.push(formatStep('/compact now', payload.compact, payload.cheapest, 'compact'))
  if (payload.alternatives.length > 0) {
    const fee = payload.typicalToolFeeUsd !== undefined && payload.typicalToolFeeUsd > 0
      ? ` (each includes the typical per-turn Search/Fetch fee USD ${payload.typicalToolFeeUsd}, like continue now)`
      : ''
    lines.push(`Compared models, next continue-turn on another model${fee}:`)
    for (const item of payload.alternatives) {
      lines.push(`- ${item.provider}/${item.model} · ${item.period} · ${formatCost(item)} · ${item.pricingVersion}`)
    }
  }
  for (const note of payload.compareNotes ?? []) lines.push(`Compare note: ${note}`)
  if (payload.budget !== undefined) {
    const suggested = payload.budget.suggested === undefined ? '' : ` Suggested: ${payload.budget.suggested}.`
    const balance = payload.budget.remaining < 0 ? `over by ${roundText(-payload.budget.remaining)}` : `remaining ${payload.budget.remaining}`
    lines.push(`Budget ${payload.budget.currency} ${payload.budget.spent} / ${payload.budget.limit} (${payload.budget.level}), ${balance}.${suggested}${budgetDetail(payload.budget)}`)
  }
  if (payload.dailyBudget !== undefined) {
    const daily = payload.dailyBudget
    const suggested = daily.suggested === undefined ? '' : ` Suggested: ${daily.suggested}.`
    const skipped = daily.skippedSessions > 0 ? ` ${daily.skippedSessions} session(s) could not be read.` : ''
    const balance = daily.remaining < 0 ? `over by ${roundText(-daily.remaining)}` : `remaining ${daily.remaining}`
    lines.push(`Daily budget across all sessions (${daily.date}, ${daily.timeZone}) ${daily.currency} ${daily.spent} / ${daily.limit} (${daily.level}), ${balance}.${suggested}${skipped}${budgetDetail(daily)}`)
  }
  if (payload.caveats.length > 0) lines.push(`Caveats: ${payload.caveats.join(', ')}.`)
  return lines.join('\n')
}

export function presentAdviseCall(): GenericCallView {
  return {
    card: 'generic',
    kind: 'read',
    title: 'Next-turn cost estimate',
    content: [{ type: 'text', text: 'Read-only four-way estimates for the current session. The tool does not compact or switch models.' }],
  }
}

export function presentAdviseResult(_args: unknown, result: ToolResult): GenericResultView {
  if (result.isError) {
    return {
      card: 'generic',
      title: 'Next-turn estimate failed',
      content: result.content,
    }
  }
  return {
    card: 'generic',
    title: 'Next-turn cost estimate',
    content: result.content,
  }
}

/** Resolve the calling agent's session id. Never accepts a model-supplied session id. */
export function sessionIdFromExec(exec: AdviseToolExec): string {
  const agent = exec.agent
  if (agent === undefined) throw new Error(MISSING_AGENT_ERROR)
  const sessionId = String(agent.session?.id ?? '').trim()
  if (sessionId.length === 0) throw new Error(MISSING_AGENT_ERROR)
  return sessionId
}

/** Use the agent's current model selection when it names both provider and model. */
export function currentModelFromAgent(agent: AdviseToolAgent): { provider: string; model: string } | undefined {
  const current = agent.model?.current?.()
  if (current === undefined || current === null) return undefined
  const provider = typeof current.provider === 'string' ? current.provider.trim() : ''
  const model = typeof current.model === 'string' ? current.model.trim() : ''
  if (provider.length === 0 || model.length === 0) return undefined
  return { provider, model }
}

const OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['ok', 'estimateOnly', 'sessionId', 'fetchedAt', 'currentPeriod', 'nextChangeAt', 'sampleSize', 'sampleLimit', 'tokenShape', 'coverage', 'caveats'],
  properties: {
    ok: { type: 'boolean', const: true },
    estimateOnly: { type: 'boolean', const: true },
    sessionId: { type: 'string' },
    fetchedAt: { type: 'string' },
    currentPeriod: { type: 'string', enum: ['peak', 'off-peak', 'standard'] },
    nextChangeAt: { type: ['string', 'null'] },
    sampleSize: { type: 'integer' },
    sampleLimit: { type: 'integer' },
    tokenShape: { type: ['object', 'null'], additionalProperties: true },
    current: { type: 'object', additionalProperties: false, properties: { provider: { type: 'string' }, model: { type: 'string' } } },
    cheapest: { type: 'string', enum: ['now', 'after-change', 'fresh', 'compact'] },
    cheapestExcludesToolFee: { type: 'boolean', const: true },
    now: { type: 'object', additionalProperties: true },
    afterChange: { type: 'object', additionalProperties: true },
    fresh: { type: 'object', additionalProperties: true },
    compact: { type: 'object', additionalProperties: true },
    alternatives: { type: 'array', items: { type: 'object', additionalProperties: true } },
    typicalToolFeeUsd: { type: 'number' },
    compareNotes: { type: 'array', items: { type: 'string' } },
    coverage: { type: 'object', additionalProperties: true },
    budget: { type: 'object', additionalProperties: true },
    dailyBudget: { type: 'object', additionalProperties: true },
    caveats: { type: 'array', items: { type: 'string' } },
  },
}

/** Registry-ready definition; no runtime import of `@deepseek-ai/dsh-tools`. */
export function createAdviseTool(lookup: AdviseToolLookup): AdviseToolDefinition {
  return {
    name: ADVISE_TOOL_NAME,
    description: ADVISE_TOOL_DESCRIPTION,
    parameters: {
      type: 'object',
      properties: {
        compare: {
          type: 'array',
          items: { type: 'string' },
          description: `Optional models to compare as the next continue-turn on another model, each "provider:model" (for example "deepseek:deepseek-v4-pro" or "stepfun:step-3.5-flash"). Invalid entries are ignored and listed in compareNotes. Never pass a session id; the current session is always used. At most ${ADVISE_TOOL_COMPARE_LIMIT} entries.`,
        },
      },
      additionalProperties: true,
    },
    output: {
      schema: OUTPUT_SCHEMA,
      render(_args, value) {
        return [{ type: 'text', text: renderAdviseToolText(value) }]
      },
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const sessionId = sessionIdFromExec(exec)
      const parsed = parseAdviseToolCompare(args)
      const current = exec.agent === undefined ? undefined : currentModelFromAgent(exec.agent)
      const result = await buildAdviceForSession({
        ...lookup,
        sessionId,
        ...(current === undefined ? {} : { current }),
        ...(parsed.compare.length > 0 ? { compare: parsed.compare } : {}),
        signal: exec.signal,
      })
      if (result.ok) return toAdviseToolPayload(result, parsed.notes)
      if (result.code === 'SESSION_NOT_FOUND') throw new Error(SESSION_MISSING_ERROR)
      throw new Error(SESSION_UNAVAILABLE_ERROR)
    },
    presentCall: presentAdviseCall,
    presentResult: presentAdviseResult,
  }
}

export interface ToolsRegistry {
  register(definition: unknown): () => void
}

/** Register the tool on a host tools service when one is present. */
export function registerAdviseTool(tools: ToolsRegistry, lookup: AdviseToolLookup): () => void {
  return tools.register(createAdviseTool(lookup))
}
