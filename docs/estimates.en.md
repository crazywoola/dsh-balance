# How estimates are computed

The next-turn advisor compares four next steps: continue in the current period, wait for the next peak/off-peak change, run `/compact` now, or start a fresh session. The figures are published-rate estimates, **not an official bill**. The plugin never switches models or runs `/compact` on its own, and session text never leaves this machine.

For the shorter product summary see the [README](../README_EN.md#next-turn-estimates). 简体中文版见 [估算是怎么算的](./estimates.md).

## Sampling and token shape

Estimates use only this session’s **most recent 8 priced requests** (or all of them if there are fewer). The advisor takes a median for each usage bucket and prices that shape through the same billing engines as the usage totals — not a second pricing path:

- uncached input
- cache read (hit)
- cache write
- output

The four medians are independent, so the synthetic “typical turn” may not match any single historical request. The next turn may also differ after compaction, a large paste, or vision input.

If the session has no priced requests, the current model cannot be priced, or the estimate fails to load, the card and the composer dock explain why and suggest refreshing or opening Usage. They do not show $0.

## The four next steps

| Option | How it is priced |
| --- | --- |
| Continue in the current period | The median usage, priced at **now** (peak, off-peak, or the provider’s standard rate). |
| Wait for the next peak change | The same usage, priced at the next peak↔off-peak switch. Official DeepSeek rates, and Tokener models that publish official off-peak prices (such as `deepseek-flash` and `deepseek-v4-pro`), show this row. StepFun and other flat-rate Tokener models do not use DeepSeek's 2× multiplier, so the row is omitted. |
| Compact now | Cost of the **summarizer request** plus the **first turn after compaction**. The summarizer reads the whole history (the already-cached prefix still hits) and is assumed to write about 4,000 output tokens, capped at one quarter of the history. After compaction, only the **smallest cache-hit prefix** seen in the session still hits; the summary and the new input miss. Output stays at the median. Actual summary length and the model used to compact may differ. |
| Fresh session | Cache reads are treated as cache misses; output and cache writes are unchanged. This simulates a new session with no reusable prefix. |

“Saved by continuing this session vs starting over” is the difference between the fresh-session estimate and the current-period estimate. The card may also compare other official models already configured in this Harness that can actually be priced (same median usage, current period). Unpriced models are omitted rather than shown as $0. Tokener models are compared only when they are already in the session or current selection; they are not expanded from a built-in alternative catalog.


## Search and Fetch per-call fees

The DeepSeek Search / Fetch APIs are billed per successful request at $0.75 per 1,000 (the official CNY list price is CNY 5 per 1,000; this plugin records only the USD fee so a configured `usdToCny` does not double-count). A call is billed only on HTTP 200 with a result; failures, empty searches, timeouts and 404s are free. From 12:00 on 2026-11-18 Beijing time, server-side search and web fetch triggered when calling the model are no longer billed per use — results are billed as model tokens. Direct Search/Fetch API calls remain billed, including Harness when "Web search provider" is "DeepSeek Search API". If the log does not record that setting, DeepSeek-routed models after that cutoff default to server-side search, and other models default to the Search API; the card notes that assumption.

When the recent priced sample includes such calls, **continue**, **wait for off-peak** and **other configured models** (alternatives: the next continue-turn on another model, so they compare like for like with continue) add the sample's median per-turn tool fee (including $0 turns, with no peak multiplier). **Compact now** and a **fresh session** do not assume Search/Fetch will still run, so that fee is omitted. Already-billed per-call fees count toward the session budget.

## Prices, peak hours, and limits

- **DeepSeek**: [official USD rates](https://api-docs.deepseek.com/quick_start/pricing/) with Beijing-time peak hours. Peak is Monday–Friday 09:00–12:00 and 14:00–18:00, excluding Chinese public holidays; weekends and those holidays are all-day off-peak. The built-in holiday calendar currently runs through 2027; later dates are estimated as ordinary weekdays and the card says so.
- **StepFun**: official standard CNY rates. The standard `step-5-preview` cache-hit rate is 0.70 CNY per million tokens from 2026-10-14; accounts that had already used the pay-as-you-go API before then may still be grandfathered at 0.35. The plugin cannot detect that, so it applies the standard effective-from date and notes the limitation.
- **Tokener**: USD reference rates from the 2026-12-05 public catalog, without vendor rates or DeepSeek's 2× peak multiplier. Official off-peak and context-tier rates are applied where the catalog publishes them. A turn that includes an unpublished cache-write price (or an unpublished cache-read price on an embedding model) is omitted from the estimate.
- `pricingOverrides` are shared with usage accounting. A combined CNY total appears only when `usdToCny` is configured (or a display rate is entered on the usage page), and it is labeled as a fixed-rate conversion.

Plans, discounts, account-specific rates, or unrecorded historical price changes can make the actual charge differ from the estimate.

## Where to find it

- The current session’s Usage tab, and the usage-page drill-down after you click a session name, both show the full estimate card.
- The balance dock under the composer can expand the same estimate on demand; it stays collapsed by default. The tab remembers the open/closed state while you navigate; a refresh or closing the tab returns to the default.
- Local read-only API: `GET /dsh-balance/api/advice?session=…` (`sessionId` is also accepted; optional `provider`, `model`, `refresh=1`, and repeated `compare=provider:model`). Loopback only; the payload never includes prompt or session text.

## Cache breaks

The card compares each priced request with the previous one. When the previous request hit at least 50% of its prompt, this prompt has at least 2,000 tokens, and the hit share fell by at least 40 percentage points, it is recorded as a **cache break**; the latest three are shown. The cause is a heuristic: a different model or provider → model switched; a prompt under 60% of the previous size → context shrank (possibly a compaction); anything else → prefix changed. Extra cost is the difference between this request's actual usage and a counterfactual that keeps the previous hit share — still an estimate. Only a *prefix changed* break reports extra cost and raises the “cache just broke” flag on the collapsed dock row: model switches and compactions reset the cache by design, so they are not avoidable losses.

## Compaction payback

When the prompt on the same model shrinks below 60% of the previous one (which had at least 2,000 tokens), the card records a compaction and shows **Compaction payback**: the premium the cold-cache turn cost over the following turn, how much each later turn saves versus before the compaction, and roughly how many turns it takes to pay back. With no later turn yet it says it is waiting; if later turns are not cheaper it says there is no payback yet. The matching entry is not repeated under cache breaks. Figures come from logged token shapes — the summarizer request itself is not in the log — so they remain estimates.

The model can also call the read-only agent tool `dsh_balance_advise` for the same four-way estimates on the **current session**. An optional `compare` argument, an array of `"provider:model"` strings (same format as the HTTP `compare=provider:model` query), adds those models as “next continue-turn on another model”. Invalid entries are ignored and listed in `compareNotes`; at most 10 entries are used. The tool always reads the current session, and a session id argument is ignored. The output's `alternatives` lists the compared models with provider/model and cost, and like *continue* they include the typical per-turn Search/Fetch fee. The tool estimates only and never acts: it does not compact or switch models, and it never reads or returns prompt or session text. It cannot query other sessions. The UI and the local HTTP route above remain available.

Local preview (no credentials):

```bash
pnpm preview
```

Then open `?page=session` for the conversation usage view and advisor card, or `?page=usage` for the statistics overview and session drill-down. Add `&lang=en`, `&lang=zh-tw`, or `&theme=dark` as needed. Empty and error guidance: `&advice=empty`, `&advice=unpriced`, or `&advice=error`.

## Session budget

With `sessionBudget` configured (`currency` USD or CNY, `amount` the limit), `/dsh-balance/api/advice` returns `budget`: spent, remaining, `level` (`ok` / `near` / `over`), `stepsWithinBudget` and, when the level is not `ok`, the cheapest `suggested` step.

Each next-step estimate is converted into the budget currency before it is judged; no exchange rate is invented. An estimate with `costCny` is CNY-native (for example StepFun), and any `costUsd` on it is only a USD Search/Fetch fee; an estimate without `costCny` is USD-native. CNY budget: `combinedCny` when present, else `costCny` for CNY-native steps; USD-native steps are converted as `costUsd × usdToCny` only when `usdToCny` is set. USD budget: `costUsd` for USD-native steps; CNY-native steps are converted as `(costUsd ?? 0) + costCny / usdToCny` only when `usdToCny` is set. Steps that cannot be converted are not dropped silently: they are listed in `stepsUnknown`, and the card and composer-dock advisor say “Some steps can't be judged in the budget currency: …”. In that case the budget note also offers an inline USD→CNY input: the rate is stored in this browser (the same display rate as the usage page) and sent as `usdToCny` on the advice request, where it applies only if the plugin config has no `usdToCny`. The response echoes the rate used as `usdToCny` and its origin as `usdToCnySource` (`config` or `request`). If none of the judged steps fits, the line says “None of the steps that could be judged fits…” instead of “No step fits…”. When a CNY budget compares CNY-native steps that carry an unconverted USD Search/Fetch fee, it sets `toolFeeExcluded` and shows a note. The “Cheapest” badge for the current model's four steps works the same way: `combinedCny` when every step has it, else `costCny` when every step is CNY-native, else `costUsd` when every step is USD-native; with mixed native currencies and no rate there is no winner. When the comparison used CNY token costs and left out a USD tool fee, the response sets `cheapestExcludesToolFee` and a short note is shown. `near` means 80% used or that *continue* would cross the remaining budget; `over` means spent has reached the limit. It is a hint only and never blocks a request.

With `dailyBudget` configured (`currency`, `amount`, optional `timeZone`, default `Asia/Shanghai`), the same response also returns `dailyBudget` for today's spend across all stored sessions. “Today” is the calendar day of the response time in `timeZone`, so a request at 01:00 Beijing time counts toward that Beijing day even though it is still the previous day in UTC. Forked sessions do not count inherited requests twice. Sessions that cannot be read are reported in `skippedSessions` rather than failing the estimate.

## Back-test

For every priced request the card estimates its cost from the median token shape of up to 8 earlier requests on the same model, then compares that with what it actually cost (it needs 3 same-model predecessors and 3 comparable turns). It shows the median absolute error over the last 20 turns, the share within ±25%, and the direction of the bias (a median bias within ±5% reads as no clear bias). A median error of 15% or less is “reliable”, up to 35% “fair”, anything larger is flagged as rough. Relative errors make USD and CNY sessions comparable. A back-test only reflects how the method did earlier in this session; it does not guarantee the next turn.

## Request list markers

The session drill-down's request list tags turns with a *prefix changed* cache break as **Cache break**, turns on a different model as **Model switch**, and the turn after a compaction as **Compaction**. The rules are the same as above and are computed over the whole session, so a model filter or page does not hide them.
