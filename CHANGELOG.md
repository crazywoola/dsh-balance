# Changelog

All notable changes to `@pinkbanana/dsh-balance` are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project uses [Semantic Versioning](https://semver.org/) (0.x: minor
for features, patch for fixes). Full notes for each version are on the
[GitHub releases page](https://github.com/crazywoola/dsh-balance/releases).

## [Unreleased]

## [0.30.0] - 2026-12-08

### Added
- [Feature] The read-only agent tool `dsh_balance_advise` is now registered through an optional `ctx.inject(['tools'])` scope instead of a one-time check at start-up. If the Host's `tools` service is provided after this plugin starts (Cordis loads sibling plugins concurrently), the tool is registered as soon as the service is active; if the service is unloaded, the tool is unregistered, and it is registered again if the service returns. Profiles without a tools service still load the plugin unchanged.

### Changed
- [UX] When a session or daily budget could not judge or convert something because no USD→CNY rate exists (`stepsUnknown`, `spentPartial`, or `toolFeeExcluded`), the budget note on the advisor card and composer dock now offers an inline “Set a USD→CNY rate here” input (zh / zh-TW / en). It saves the same browser display rate as the Usage page, and the advisor sends it as `usdToCny` on `/dsh-balance/api/advice`, where it applies only when the plugin config has no `usdToCny`. The response reports the rate used (`usdToCny`) and its origin (`usdToCnySource`: `config` or `request`); when a browser rate was applied, the note says so. The browser rate is shared live between the Usage page, the advisor card and the dock.
- [Stability] Tokener catalog re-checked on 2026-12-08: `minimax-m4` has left the public catalog (catalogRevision `sha256:da605a12…`). Its last verified 2026-12-05 rates (0.80 / 0.05 / 3.10 USD per million) are kept for historical sessions, and `pnpm check-prices` is back to `ok`.

### Fixed
- [Bugfix] `selectEffectivePrice` (used by `resolveBillingPrice`) and `findBillingPrice` ordered price rows by `effectiveFrom` as ISO text, and `effectivePrices` compared `effectiveFrom` as text, so rows written with different UTC offsets could pick an older price. They now order by instant with the shared `compareTime` comparator (regression tests added). Configured `pricingOverrides` are normalized to UTC when the plugin loads, so this affected only callers passing un-normalized rows.

## [0.29.0] - 2026-12-08

### Added
- [Feature] Optional `compare` argument on the read-only agent tool `dsh_balance_advise`: an array of `"provider:model"` strings, parsed like the HTTP `compare=provider:model` query, passed to `buildAdviceForSession`. Invalid entries are ignored and listed in a new `compareNotes` field instead of failing the call, at most 10 entries are used, and a session id argument is ignored (the tool always uses the calling agent's session). The tool payload and text now include `alternatives` (provider/model, period, cost, pricing version) and `typicalToolFeeUsd`, plus the budget fields `stepsWithinBudget`, `stepsUnknown` and `toolFeeExcluded`; `OUTPUT_SCHEMA` and the tool description are updated. Still read-only and free of prompt or session text.

### Changed
- [UX] When some next steps cannot be expressed in the budget currency (other-currency cost and no `usdToCny`), the budget line on the advisor card and composer dock now says which steps could not be judged (“Some steps can't be judged in the budget currency: …” / 「部分步骤无法按预算币种判断：…」), and says “None of the steps that could be judged fits…” instead of “No step fits…” when only unjudged steps remain. When the cheapest or budget comparison of CNY-native steps leaves out an unconverted USD Search/Fetch fee, a short note says so (`cheapestExcludesToolFee`, `toolFeeExcluded`). The `dsh_balance_advise` text lists the compared models and the same budget caveats. zh / zh-TW / en in sync; README and `docs/estimates*.md` updated.

### Fixed
- [Bugfix] A CNY-native next-step estimate (one with `costCny`, for example StepFun `step-5`) that carried a USD Search/Fetch fee was treated as mixed-currency. `cheapest` disappeared although continuing was clearly cheaper than `/compact`; a CNY session or daily budget dropped *continue* and suggested `/compact`; a USD budget judged the step by its USD fee alone (or dropped CNY-only steps even when `usdToCny` was set). Estimates are now CNY-native when `costCny` is defined and USD-native otherwise. CNY budgets use `combinedCny`, else `costCny`, else `costUsd × usdToCny`; USD budgets use `costUsd` for USD-native steps and `(costUsd ?? 0) + costCny / usdToCny` for CNY-native steps when a rate exists; otherwise the step is unknown and listed in `stepsUnknown`. `cheapest` prefers `combinedCny` when every step has it, else `costCny` when all are CNY-native, else `costUsd` when all are USD-native. No exchange rate is invented (regression tests added).
- [Bugfix] Alternative models in the advisor (the next continue-turn on another model, same token shape as *continue*) did not include the typical per-turn Search/Fetch fee that *continue* and *wait* include, so comparing them was not like for like. Alternatives now include the same typical fee (`toolFeeUsd`).

## [0.28.0] - 2026-12-08

### Added
- [Feature] Daily budget across sessions. Set `dailyBudget: { currency: USD | CNY, amount, timeZone? }` and the advisor reports today's spend across all stored sessions: spent / remaining, `ok` / `near` / `over`, the steps that still fit, and the cheapest step, plus the `date`, `timeZone`, sessions read and sessions skipped. “Today” is the calendar day in `timeZone`, which defaults to `Asia/Shanghai` (Beijing time, the same calendar as DeepSeek peak hours). Mixed-currency spend is converted only with a configured `usdToCny`. Returned as `dailyBudget` by `/dsh-balance/api/advice` and by the read-only `dsh_balance_advise` tool; advice only, nothing is blocked. The per-session `sessionBudget` is unchanged.

### Changed
- [UX] An exceeded session or daily budget now says how far over the limit it is (“over by $0.12” / 「超出 US$0.12」) instead of “$0.00 left”, which hid the overage. The daily-budget line names its date and timezone, and notes sessions that could not be read. The collapsed composer-dock toggle flags the more severe of the two budgets, labelled “near daily budget” / “over daily budget” when the daily one raised it (zh / zh-TW / en).

### Fixed
- [Bugfix] Billed Search/Fetch calls disappeared from usage totals, session spend, budgets and advice after a compaction. Compaction writes a `user/message` checkpoint whose `surfaceOp: replace` shadows the older range, and Search/Fetch extraction treated every shadowed tool result as deleted, although the calls had already run and been billed. Only a later `tool/result` replacement that is itself a recorded Search/Fetch result (a rewritten result) now supersedes the earlier one, and the shadowed nodes come from the replacement's cited `sourceEventSeqs` when present (regression tests added).

## [0.27.0] - 2026-12-07

### Added
- [Feature] Persisted balance history and runway. Live balance snapshots are stored under `$DSH_HOME/dsh-balance/balance-history.json` (last 90 days, at most 400 points) so the Settings trend survives a Host restart. When the balance has dropped over at least an hour, the card and composer dock estimate about how many days of balance remain at the recent burn rate. DeepSeek accounts also show a peak-hour vs off-peak rate (peak spend is attributed with the official 2× multiplier across mixed windows). Top-up intervals are skipped so a deposit does not look like negative spend. Estimates are omitted when the window is too short, the balance is flat, or only a top-up was seen (zh / zh-TW / en).

### Changed
- [UX] The balance card states the runway in plain language, including “less than a day” / “more than 90 days”, a peak vs off-peak line when both rates exist, and a short hint when history is not enough to estimate. The composer dock appends the same day count next to each currency. Empty, error, and no-spend states stay in sync across locales.

### Fixed
- [Bugfix] The Settings sparkline treated observations as evenly spaced, so a drop over a week looked the same as two queries minutes apart. It now plots X by wall-clock time. Currency matching on the series is case-insensitive, matching the low-balance thresholds.

## [0.26.0] - 2026-12-07

### Added
- [Feature] Search and Fetch per-call fees. Successful DeepSeek Search/Fetch API calls in the session log are billed at the official USD $0.75 per 1,000 rate ($0.00075 each) and added to request `costUsd`, usage totals, session spend / soft budget, CSV/JSON exports, and next-turn estimates. Official CNY 5 per 1,000 is documented but not mixed into the same total, so a configured `usdToCny` does not double-count. A call is billed only on HTTP 200 with a result (non-empty search sources, or a fetch with status 200 and page content); errors, empty searches and 404s are free. After 2026-11-18 12:00 Beijing time, server-side search and web fetch triggered when calling the model are free per call (billed as tokens only); direct Search/Fetch API calls remain billed. Before 2026-11-01 00:00 Beijing time, Harness tool calls were free; between those instants even server-side calls were billed when successful. When the log does not record a Web search provider, DeepSeek-routed models after the 2026-11-18 cutoff default to server-side search, and other models default to the Search API. Continue and wait-for-off-peak estimates include the sample median per-turn tool fee (no peak multiplier); `/compact` and a fresh session omit it unless a later turn would clearly still make such calls.

### Changed
- [UX] The usage summary and session drill-down show a Search & Fetch line (billed / free / total calls and cost) only when the range has such calls, plus a short note when every call was free server-side (billed as tokens, not per call). Request rows mark turns that used `web_search` / `web_fetch` (billed vs free). The advisor card and composer dock show a compact cost line or the tokens-only note. zh, zh-TW and en stay in sync.
- [Stability] `pnpm check-prices` also asserts official Search/Fetch rates ($0.75 and CNY 5 per 1,000) from the DeepSeek pricing pages.

### Fixed
- [Bugfix] A USD `sessionBudget` ignored already-priced CNY spend even when `usdToCny` was configured, so mixed-currency sessions under-reported spend and could stay `ok` when they were near or over the limit. CNY spend is now converted with the same fixed rate used in the other direction (regression test added). Request rows that have both USD and CNY amounts (for example a StepFun turn with a Search API fee) now show both, instead of only the CNY token cost.

## [0.25.0] - 2026-12-07

### Added
- [Feature] Read-only agent tool `dsh_balance_advise`. The model can ask for the current session's four-way next-turn estimate (continue / wait for off-peak / `/compact` / fresh) without being able to compact, switch models, or query another session. The payload never includes prompt or session text, and the tool is registered only when the Host `tools` service is present (`@deepseek-ai/dsh-tools` is an optional peer). The HTTP route `GET /dsh-balance/api/advice` is unchanged and shares the same advice helper.

### Changed
- [UX] The advisor card and compact composer dock mention that the model can call `dsh_balance_advise` for the same estimates, and that the tool never acts on its own (zh / zh-TW / en). README and `docs/estimates.md` (zh/en) now document the shipped tool instead of leaving it on the roadmap.

### Fixed
- [Bugfix] The Usage page session drill-down and the conversation Usage tab ignored the session's current model, so after a pending model switch they estimated the last billed request while the composer dock already used the new selection. Both views now read the same model directory as the dock when it is available.
- [Stability] The plugin still loads in profiles that do not provide the tools service; the agent tool is simply not registered.

## [0.24.0] - 2026-12-05

### Added
- [Feature] Robust provider aliases for billing: custom and typo provider ids such as `deepseek-account`, `tokener-claude`, and `tokner` (plus case and punctuation variants, and a single-character typo of a canonical id) resolve to the DeepSeek or Tokener catalog instead of being treated as unknown providers. Tests cover these ids. They are not registered as separate providers.
- [Feature] Tokener public catalog refreshed on 2026-12-05 (revision `sha256:ea293fd10e7c09510387daadae920f07fdeefb995c60f1e77639646f6405f61a`). Newly listed official rates: `minimax-m4` at $0.80 / $0.05 / $3.10 per million tokens (input / cache read / output), plus `glm-5.3-flash`, `glm-5.3-fireflash` (currently $0), and `stealth-amber` (currently $0). Models that left the public catalog keep their last verified rates for historical sessions (`grok-4.3` keeps the 2026-11-28 reprice). Cache-write pricing is still unpublished. DeepSeek and StepFun official list prices were re-checked the same day and are unchanged; `water18` / `water18-0910` are still not on the official StepFun table, so they stay unpriced.

### Changed
- [UX] Pricing gaps and the coverage panel show the canonical provider name together with the original session-log id when a request was recognized through an alias (zh / zh-TW / en). The unpublished cache-write, unpublished cache-read, and missing-usage reasons now say why the request could not be priced, without suggesting a guessed rate.

### Fixed
- [Bugfix] Custom or typo provider ids (`tokner`, `tokener-claude`, `deepseek-account`, and similar) were listed as separate unknown catalogs with `catalogVerified: unknown`, so already-priced models on those ids (including official DeepSeek `deepseek-v4-pro` and Tokener Claude models) appeared as “unknown provider”. Usage, gaps and coverage now merge into the canonical provider and keep the original ids for display.

## [0.23.0] - 2026-12-04

### Added
- [Feature] Soft session budget. Set `sessionBudget: { currency: USD | CNY, amount }` and the advisor reports spent / remaining, a `near` (80% used or the next turn would cross the limit) or `over` level, the steps that still fit, and the cheapest step. Returned as `budget` by `/dsh-balance/api/advice`; advice only, nothing is blocked or switched.

### Changed
- [UX] The advisor card shows the budget line with the steps that still fit, and the collapsed composer-dock toggle shows “near budget / over budget” so you see it without expanding (zh/zh-TW/en).
- [UI] Budget levels use the host's warn/error/success colours; the preview supports `&budget=over` and `&budget=off`.

### Fixed
- [Bugfix] Records with an unparseable timestamp made the time comparator non-transitive (text comparison against ISO instants), so the advisor sample, cache-break, compaction and back-test ordering could scramble for the whole session. Unparseable times now sort first consistently and `seq` breaks ties (regression test added).
- [Stability] An invalid `sessionBudget` (unknown currency, non-positive amount) fails at start-up with a clear message instead of producing nonsense hints.

## [0.22.0] - 2026-12-04

### Added
- [Feature] Advisor back-test: `buildAdvice` now returns `backtest` (median error, bias, share within ±25%, reliability band), replaying the session's earlier turns with the same median-shape method. The advisor card shows it as one line; zh, zh-TW and en stay in sync.

### Changed
- [UX] The session drill-down request list marks the turns that were a cache break, a model switch or a compaction (computed over the whole session, so model filters and paging do not hide them), with an explanatory tooltip.
- [UI] The back-test line and markers follow the host theme; a poor-reliability back-test and a cache-break marker use a warm accent.

### Fixed
- [Bugfix] The advisor's request sample was ordered by ISO text, so timestamps written with different UTC offsets could select the wrong "latest" requests and the wrong current model. It now orders by instant, sharing one comparator with cache-break and compaction detection (regression test added).

## [0.21.0] - 2026-12-04

### Added
- [Feature] Compaction payback. When a session's prompt shrinks sharply on the same model, the advisor card lists the compaction with the cold-cache premium it cost, what each later turn saves, and about how many turns it takes to pay back (or that it is still pending / has not paid back). Also returned as `compactions` by `/dsh-balance/api/advice`.

### Changed
- [UX] A context shrink that is explained by a listed compaction is no longer repeated under “Cache breaks”, and the compaction line states payback in plain turns (zh/zh-TW/en).
- [UI] The advisor card gains a compact “Compaction payback” list above cache breaks; the preview fixture includes one.

### Fixed
- [Bugfix] Model switches and compactions reset the cache by design, yet they were reported with an “extra cost” and raised the dock's “cache just broke” flag. Only a genuine prefix change now reports extra cost and triggers the flag (`CacheBreak.avoidable`).

## [0.20.0] - 2026-12-03

### Added
- [Feature] Pricing coverage panel: the usage summary now carries `pricingCoverage`, and the Usage page shows per provider the date the built-in catalog was last checked against the official source, priced vs. unpriced model counts, active `pricingOverrides` (marking ones unused in the range) and the StepFun grandfathered-rate caveat. zh, zh-TW and en stay in sync.

### Changed
- [UX] The Pricing gaps list now includes a collapsible, copy-ready `pricingOverrides` YAML template for the unpriced models (CNY fields for StepFun, USD otherwise) with a Copy button, so closing a gap no longer means hand-writing the config.
- [UI] The coverage panel and template block follow the host theme and wrap at narrow widths.

### Fixed
- [Bugfix] The session drill-down under the all-sessions Usage view rendered the "Pricing gaps" list twice. It now renders once (regression test added).

## [0.19.0] - 2026-12-03

### Added
- [Feature] Pricing-gap report: the usage summary now carries `pricingGaps` (unpriced requests grouped by provider, model and reason). The Usage page and session view show a "Pricing gaps" list naming each unpriced model, why it is unpriced, how many requests are affected, and a pointer to `pricingOverrides` to close the gap. zh, zh-TW and en stay in sync.
- [UX] The collapsed composer-dock advisor toggle now adds an orange "cache just broke" note when the most recent priced request collapsed the cache-hit share, so a cold cache is visible without expanding the card. Cache breaks gained a `latest` flag for this.

### Fixed
- [Bugfix] Cache-break detection ordered requests by ISO text, which misorders records whose timestamps carry different UTC offsets (for example `+08:00` versus `Z`) and could invent or hide breaks. Requests are now ordered by instant.

## [0.18.0] - 2026-12-03

### Added
- [Feature] Cache-break detector: the advice API returns `cacheBreaks` and the advisor card lists the latest three turns where the cache-hit share collapsed (previous hit ≥ 50%, drop ≥ 40 points, prompt ≥ 2,000 tokens), with a likely cause (model switched, context shrank after a compaction, prefix changed) and the estimated extra cost versus keeping the prefix, in the price's own currency. zh, zh-TW and en stay in sync; method documented in `docs/estimates*.md`.

### Changed
- [UX] The collapsed composer-dock toggle now names the cheapest next step (for example “Next-turn estimate · waiting is cheapest”) so the row is useful without expanding. The advisor preloads while collapsed; the toggle keeps the plain label when no step is cheapest or the estimate is unavailable.
- [UI] Cache breaks render as a compact, wrapping list under the card's coverage line, separated by a divider; the preview fixture includes one.

### Fixed
- [Bugfix] StepFun `step-5` is now priced (same standard CNY rates as `step-5-preview`: 7 / 0.70 / 20 per million) and offered as an advisor alternative. `pnpm check-prices` no longer reports it as official-only drift.

### Stability
- [Stability] Price-drift test fixtures now cover a newly listed official model (`step-6`) so unknown-model detection stays tested after `step-5` was tracked.

## [0.17.3] - 2026-12-02

### Fixed
- [Bugfix] When every request in the session is free, the advisor card and composer dock now show a dedicated hint ("requests were free, so there is nothing to estimate") instead of the generic empty hint. zh, zh-TW and en stay in sync.

## [0.17.2] - 2026-12-02

### Changed
- [UX] The composer-dock advisor now remembers whether it was left open or closed in the current tab (`sessionStorage`), so it no longer collapses on every in-tab navigation (including session or provider switches). A refresh or closing the tab returns to the default collapsed state. Docs in zh and en describe the behavior.

## [0.17.1] - 2026-12-02

### Added
- [Stability] Catalog freshness check: `pnpm check-prices` fetches the official DeepSeek (zh/en) and StepFun pricing pages plus Tokener's public catalog, and diffs them against the built-in rate tables. A weekday GitHub Actions workflow opens or updates an issue when models, rates, off-peak windows or holiday dates drift; a Tokener `catalogRevision` hash change alone is reported and does not fail the check.

## [0.17.0] - 2026-12-01

### Added
- [Features] The advisor now marks the cheapest next step for the current model (now / after the next peak change / fresh session / `/compact` now) with a "Cheapest" badge in the card and dock, and returns it as `cheapest` from the advice API. Steps are only compared when their costs are comparable; ties and single-step sessions show no badge. zh, zh-TW and en stay in sync.

## [0.16.4] - 2026-12-01

### Changed
- [UI] The compact composer-dock advisor now renders `now · after · fresh · compact` as separate non-breaking amounts, like the advisor card, so narrow widths (~360px, dark theme) wrap between amounts instead of inside them. No copy changes; zh, zh-TW and en stay in sync.

## [0.16.3] - 2026-12-01

### Fixed
- [Bugfix] The advisor now matches usage billing for Tokener models with an unpublished cache-read rate (embedding models): a sample that reads cache no longer yields a bogus $0 estimate; the model is omitted with the "unpriced omitted" caveat.
- [Bugfix] A session whose requests are all free is no longer reported as "all priced"; coverage has a new `free` status with zh, zh-TW and en copy.

## [0.16.2] - 2026-11-30

### Changed
- [UX] Advisor empty and unavailable states now include a short next step — why estimates are missing, try refresh, or open Usage — plus a refresh button, instead of only a status line. zh, zh-TW, and en stay in sync. Retrying the estimate sends `refresh=1` so the Host re-reads the session.

## [0.16.1] - 2026-11-30

### Fixed
- [Stability] DSH 0.2.3 compatibility pass against `0.2.3-alpha.3`: confirmed existing peer ranges admit this prerelease under standard semver; expanded the React / React DOM peer range to `^18.2.0 || ^19.0.0` so DSH 0.2.3 (React 19) hosts are accepted without dropping DSH 0.2.2 / React 18. Added fixtures so forked, SubAgent, and `/side` sidebar-branch sessions are not double-counted with their parent, and so SQLite-backed snapshots — including idle-archived forks — are still read through `SessionPersistence` with inherited events excluded. Development pins stay on DSH `0.2.2-rc.1` and React 18.

## [0.16.0] - 2026-11-28

### Added
- [Features] Tokener catalog refresh: re-checked the official public catalog on 2026-11-28, added missing models (including context-tier `claude-haiku-5-5`, official off-peak `deepseek-flash` / `deepseek-v4-pro`, and input-only embedding models), and kept the 2026-11-03 snapshot for IDs that left the public catalog.
- [Features] The advisor now offers “wait for off-peak” for Tokener models that publish official off-peak rates, using Tokener's calendar window (2026-01-01 through 2027-12-31).

### Changed
- [Features] Tokener `grok-4.3` and `grok-4.6` rates, and `claude-haiku-5-5` context tiers, follow the 2026-11-28 catalog from 00:00 Beijing time on that day; earlier requests keep the previous snapshot.

## [0.15.4] - 2026-11-27

### Changed
- [UI] Docs screenshots: added narrow (360px) dark-theme captures of the advisor card and the Usage page in zh-TW and en, taken with `pnpm preview`, and embedded them in both READMEs.

## [0.15.3] - 2026-11-27

### Added
- [UX] Docs refresh: current advisor-card and session drill-down screenshots, a short “how estimates are computed” page (zh/en), and README links that document the four next steps, the local advice API, and that the planned `dsh_balance_advise` agent tool is not shipped yet.
- The fixture preview now includes the `/compact` estimate (and its caveat) so screenshots and local checks match the shipped advisor.

## [0.15.2] - 2026-11-27

### Fixed
- [Bugfix] zh-TW terminology review: replaced mainland-only wording with Taiwan usage (供應商, 工作階段, 尖峰/離峰, 權限, 控制台, 存取, 參數, 逾時, 自訂, 清單, 回應, 「」 quotes), fixed “back to overview” (返回總覽); placeholders unchanged. Added a terminology regression test.

## [0.15.1] - 2026-11-26

### Added
- [Stability] GitHub Actions CI: runs `pnpm check` on PRs and `main` (Node 24.22.x and 26.x) and, for `v*` tags, verifies the tag matches the `package.json` version.

## [0.15.0] - 2026-11-26

### Added
- [Features] The advisor now prices `/compact` now (summarizer request over the whole history plus the first post-compact turn, with only the smallest session cache-hit prefix still hitting) next to continue / wait / fresh, in the API, card and dock, zh/zh-TW/en, with an assumptions caveat.
- `ROADMAP.md` with the ranked release backlog.

## [0.14.4] - 2026-11-26

### Fixed
- [UI] The Usage page now forwards the advisor loader, so the next-turn estimate card appears when drilling into a session there (it was only shown in the session tab).
- [UI] Advisor card amounts no longer break inside the "(fixed-rate conversion)" label at narrow widths; long model ids, catalog lines and caveats wrap instead of overflowing.
- [UI] The fixture preview now renders the advisor card/dock and supports `?lang=zh-tw`, so narrow-width and dark-theme checks cover zh-TW and en.

## [0.14.3] - 2026-11-25

### Added
- [UX] Traditional Chinese (zh-TW) locale, registered as the `zh-tw` language (label 繁體中文) that falls back per key to `zh`, then `en`, following DSH locale fallbacks. A test checks it has no missing or extra keys versus zh/en and keeps `{placeholders}` intact.

## [0.14.2] - 2026-11-25

### Fixed
- [Stability] DSH peer ranges now admit `0.2.3-alpha.*`/`0.2.3-rc.*` prereleases under standard semver rules, so npm/pnpm no longer report unmet peers on DSH `0.2.3-alpha.2`. Added regression tests.

## [0.14.1] - 2026-11-25

### Fixed
- [Bugfix] Added the 2027 Chinese public-holiday calendar (国办发明电〔2026〕10号), so weekday holidays from 2027-01-01 are off-peak instead of peak. The advisor now warns when a date is past the last known holiday year.

## [0.14.0] - 2026-11-24

### Added
- Next-turn cost advisor: estimates from the current session's shape, cache savings, peak vs. off-peak and alternative configured models (#10).
- Session drill-down, JSON/CSV usage export, pricing overrides and a display exchange rate.
- Recent balance history and low-balance alerts.

### Fixed
- Install and start on DSH `0.2.1-rc.3` without a version exemption; keeps DSH `0.2.2` prerelease support (#11).
- Retry transient upstream failures; refreshed official DeepSeek Flash and StepFun prices (#9).

## [0.13.1] - 2026-11-06

### Changed
- Broad DSH 0.x compatibility range (`>=0.2.2-rc.1 <1.0.0-0`) for engines and peers.

## [0.13.0] - 2026-11-06

### Fixed
- Support DSH `0.2.2-rc.1`.

## [0.12.1] - 2026-11-03

### Fixed
- Bound usage-statistics memory and share log reads.

## [0.12.0] - 2026-11-03

### Added
- Tokener usage statistics; support DSH `0.2.1-rc.5`.

[Unreleased]: https://github.com/crazywoola/dsh-balance/compare/v0.17.3...HEAD
[0.17.3]: https://github.com/crazywoola/dsh-balance/compare/v0.17.2...v0.17.3
[0.17.2]: https://github.com/crazywoola/dsh-balance/compare/v0.17.1...v0.17.2
[0.17.1]: https://github.com/crazywoola/dsh-balance/compare/v0.17.0...v0.17.1
[0.17.0]: https://github.com/crazywoola/dsh-balance/compare/v0.16.4...v0.17.0
[0.16.4]: https://github.com/crazywoola/dsh-balance/compare/v0.16.3...v0.16.4
[0.16.3]: https://github.com/crazywoola/dsh-balance/compare/v0.16.2...v0.16.3
[0.16.2]: https://github.com/crazywoola/dsh-balance/compare/v0.16.1...v0.16.2
[0.16.1]: https://github.com/crazywoola/dsh-balance/compare/v0.16.0...v0.16.1
[0.16.0]: https://github.com/crazywoola/dsh-balance/compare/v0.15.4...v0.16.0
[0.15.4]: https://github.com/crazywoola/dsh-balance/compare/v0.15.3...v0.15.4
[0.15.3]: https://github.com/crazywoola/dsh-balance/compare/v0.15.2...v0.15.3
[0.15.2]: https://github.com/crazywoola/dsh-balance/compare/v0.15.1...v0.15.2
[0.15.1]: https://github.com/crazywoola/dsh-balance/compare/v0.15.0...v0.15.1
[0.15.0]: https://github.com/crazywoola/dsh-balance/compare/v0.14.4...v0.15.0
[0.14.4]: https://github.com/crazywoola/dsh-balance/compare/v0.14.3...v0.14.4
[0.14.3]: https://github.com/crazywoola/dsh-balance/compare/v0.14.2...v0.14.3
[0.14.2]: https://github.com/crazywoola/dsh-balance/compare/v0.14.1...v0.14.2
[0.14.1]: https://github.com/crazywoola/dsh-balance/compare/v0.14.0...v0.14.1
[0.14.0]: https://github.com/crazywoola/dsh-balance/compare/v0.13.1...v0.14.0
[0.13.1]: https://github.com/crazywoola/dsh-balance/compare/v0.13.0...v0.13.1
[0.13.0]: https://github.com/crazywoola/dsh-balance/compare/v0.12.1...v0.13.0
[0.12.1]: https://github.com/crazywoola/dsh-balance/compare/v0.12.0...v0.12.1
[0.12.0]: https://github.com/crazywoola/dsh-balance/compare/v0.11.0...v0.12.0
