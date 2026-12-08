# Roadmap

Last researched: 2026-12-08. This is the ranked backlog for the automated
evolution routine. Each item is sized to ship as one release in a single run:
implement → `pnpm check` → PR → squash-merge → tag → GitHub release.
Take the highest unchecked item, unless an upstream break or a pricing change
needs a hotfix first. Tick the box and link the PR/release when it ships.

## Positioning

Other DSH cost plugins (notably `dsh-cost-meter`) already cover quotas, peak
countdowns, heatmaps and many providers, and record cost *after* the fact.
Our wedge is **deciding the next step**: what the next turn costs if you
continue, wait for off-peak, `/compact` now, or start fresh — priced from the
session's real uncached/cache-hit/output shape and official peak/holiday
schedules. Estimates only; the plugin never switches models or compacts on
its own.

Out of scope (do not chase): more relay providers or coding-plan quotas, peak
pop-ups/ring clocks, hard balance blocking, encrypted multi-key switching, a
compaction engine or memory service, a Langfuse clone.

## Ranked backlog

Organized by area; ranks within each area are priority order. Pick the area served least recently, then its top unchecked item.

### Stability

1. ~~**DSH 0.2.3 compatibility pass.**~~ _(shipped v0.16.1)_ Peer ranges confirmed to admit `0.2.3-alpha.3`; React peers now include 19 without dropping 18; fixtures cover SubAgent forks, spawned subagents, `/side` sidebar branches, and SQLite-backed (including idle-archived) snapshots so inherited events are not double-counted. Leftover: optional bump of DSH dev pins / React 19 types, and a live GUI install/start check, listed below.  _(was #2, patch fix)_
2. ~~**CI.**~~ _(shipped v0.15.1)_ GitHub Actions workflow running `pnpm check` on PRs and `main` (Node 24.22.x and 26.x), plus a release-tag job that verifies `package.json` version matches the tag.  _(was #3, patch chore)_
3. ~~**Catalog freshness check.**~~ _(shipped v0.17.1)_ `pnpm check-prices` (`scripts/check-prices.mjs`) fetches the official DeepSeek (zh/en) and StepFun pricing pages plus Tokener's public catalog and diffs them against `src/billing.ts` / `src/tokener-pricing.ts`. The weekday `catalog-freshness` workflow opens or updates a `catalog-drift` issue on material drift; a Tokener `catalogRevision` hash change alone is a notice and does not fail. Note (2026-12-08): `minimax-m4` left the public Tokener catalog (revision `sha256:da605a120418a223b94b167ef09c4302621b5162a21b72665c92749289a15ab2`); its 2026-12-05 rates are retained as retired rows in v0.30.0 and `pnpm check-prices` is ok. Note (2026-12-05): live Tokener revision `sha256:ea293fd10e7c09510387daadae920f07fdeefb995c60f1e77639646f6405f61a` adds `minimax-m4`, `glm-5.3-flash`, `glm-5.3-fireflash` and `stealth-amber`, and drops `claude-sonnet-4-5-20250929`, `claude-sonnet-4-6`, `grok-4.3` and `kimi-k3` from the public list (last known rates are retained). Official DeepSeek and StepFun text tables were unchanged that day.  _(was #10, patch chore)_
4. **npm publish on release** (blocked: needs an `NPM_TOKEN` repo secret or npm trusted publishing set up by the owner). Workflow publishes with provenance when a `v*` GitHub release is published.  _(was #16, patch chore)_
5. **Bump DSH development pins to 0.2.3.** Optional follow-up to v0.16.1: move `devDependencies` from `0.2.2-rc.1` / React 18 types to `0.2.3-alpha.3` (or later) and React 19 types once `pnpm check` stays green without dropping 0.2.2 compatibility. A full DSH 0.2.3 GUI install/start check can ride along when a web profile is available.  _(patch chore)_

### Bugfix

0. ~~Usage page ignored the session's current model~~ _(shipped v0.25.0: Usage drill-down and conversation Usage tab now pass the composer directory selection into AdviceCard, matching the dock)_. ~~Unparseable timestamps broke the shared time comparator~~ _(shipped v0.23.0)_. ~~Surface cache breaks and compactions per turn in the session drill-down~~ _(shipped v0.22.0 as request-row markers)_. ~~The balance sparkline spaced observations evenly~~ _(shipped v0.27.0: X follows wall-clock time; currency match is case-insensitive)_. ~~CNY-native next-step estimates carrying a USD Search/Fetch fee were judged by the fee alone or dropped, so budgets suggested `/compact` and `cheapest` disappeared~~ _(shipped v0.29.0, [#43](https://github.com/crazywoola/dsh-balance/pull/43): estimates are CNY-native when `costCny` is defined; budgets convert with `usdToCny` only, and unconvertible steps are listed in `stepsUnknown`)_. ~~Next idea: the same `localeCompare`-on-time sort in other order-sensitive paths (`selectEffectivePrice`)~~ _(shipped v0.30.0: `selectEffectivePrice`, `findBillingPrice` and `effectivePrices` order by instant; configured overrides were already normalized to UTC, so only un-normalized callers were affected)_. ~~Billed Search/Fetch calls vanished after a compaction checkpoint shadowed their tool results~~ _(shipped v0.28.0: only a later Search/Fetch `tool/result` rewrite supersedes an earlier result; compaction/prune `user/message` checkpoints keep the billed calls)_. ~~Skip/de-emphasise cache breaks across a model switch~~ _(shipped v0.21.0: only prefix changes report extra cost and raise the dock flag)_.

1. ~~**zh-TW terminology review.**~~ _(shipped v0.15.2)_ Next idea: have a native reader spot-check advice/billing wording in context.
2. ~~**Tokener unpublished cache-read estimates.**~~ _(shipped v0.16.3)_ `buildAdvice` already omits Tokener shapes with cache writes, but not embedding models whose cache-read rate is unpublished; a sample that includes cache reads can be estimated at $0 while usage billing leaves those requests unpriced. Align the advisor with billing.  _(patch fix)_
3. ~~**Free requests in the advice sample.**~~ _(shipped v0.16.3 as a `free` coverage status; free requests stay out of the sample)_ Zero-cost (`free`) requests are excluded from the next-turn sample, yet coverage can still say the session is fully priced when every request is free. Either include `free` requests that have usage in the sample, or do not label an all-free session as `priced`.  _(patch fix)_
4. ~~**Free-only session hint.**~~ _(shipped v0.17.3)_ When coverage is `free`, show a dedicated card hint ("requests were free, nothing to estimate") instead of the generic empty hint.  _(patch fix)_
5. ~~**StepFun `step-5` list price.**~~ _(shipped v0.18.0)_ Official StepFun text pricing (checked 2026-12-02) lists `step-5` at the same standard CNY rates as `step-5-preview` (7 / 0.70 / 20 per million). The plugin does not estimate it yet; `pnpm check-prices` reports it as official-only drift.  _(patch fix)_

### Features

1. **Four-way next-step advisor.** _(shipped v0.15.0 as `/compact` now: continue / wait / compact / fresh; v0.17.0 added the "Cheapest" badge.)_ Extend the advisor to continue / wait for off-peak / `/compact` now / fresh session. `/compact` = summarizer request cost (DSH 0.2.3 uses the model that answered last) + post-compact cache shape (system prefix still hits, rewritten history misses).  _(was #4, minor feat)_
2. ~~**Compaction payback and cache-cliff line.**~~ _(shipped v0.21.0: `detectCompactions` finds sharp same-model context shrinks, reports the cold-cache premium, per-turn savings and turns to pay back; the card shows a "Compaction payback" list and no longer duplicates the matching cache break. Leftover: the summarizer request's own cost is not in the log.)_ Detect compaction events in session logs; show what the turn after a compaction actually cost vs. the pre-compaction turn, and after how many turns the compaction pays back.  _(was #5, minor feat)_
3. ~~**Advisor accuracy back-test.**~~ _(shipped v0.22.0: `backtest` on the advice response and a card line with median error, bias and reliability band. Leftover: back-test the other steps (compact/fresh) and show per-turn error in the drill-down.)_  _(was #6, patch feat)_
4. ~~**Read-only `dsh_balance_advise` agent tool.**~~ _(shipped v0.25.0: current-session four-way estimates, no mutation, no prompt text; optional `tools` peer and graceful degrade when the service is missing. Compare-model argument shipped in v0.29.0 ([#43](https://github.com/crazywoola/dsh-balance/pull/43)): optional `compare` array of `provider:model` strings, invalid entries ignored with `compareNotes`. Leftover shipped in v0.30.0: late registration through `ctx.inject(['tools'])`, which also unregisters and re-registers with the service.)_  _(was #7, minor feat)_
5. ~~**Search/Fetch fees.**~~ _(shipped v0.26.0: per-call USD fees in usage, budget and next-turn advice; UI line + request markers; official CNY 5/1000 documented only. Compare-model tool fees shipped in v0.29.0 ([#43](https://github.com/crazywoola/dsh-balance/pull/43)): alternatives include the same typical per-turn Search/Fetch fee as continue. Leftover: a recorded provider when older logs have none.)_ DeepSeek Search/Fetch API is billed per successful call (USD 0.75 / CNY 5 per 1,000); since 2026-11-18 12:00 Beijing time, server-side search triggered by DeepSeek models is free and billed only as tokens (DSH 0.2.2-rc.5 routes DeepSeek models to server-side search, other models to the Search API). Count calls from session events with the effective date.  _(was #8, minor feat)_
6. ~~**Pricing coverage panel.**~~ _(shipped v0.19.0 gaps list + v0.20.0 coverage panel: catalog verification date per provider, priced/unpriced counts, active overrides, StepFun grandfathering note, copy-ready override template.)_ Priced vs. unpriced models, catalog verification date per provider, active overrides, and the StepFun grandfathered-rate limitation, in one place on the Usage page.  _(was #9, patch feat)_
7. ~~**Persisted balance history and runway.**~~ _(shipped v0.27.0: snapshots persist under `$DSH_HOME`, sparkline + days-left on the card and dock, DeepSeek peak/off-peak rates. Leftover: a fuller chart than the sparkline, and a runway that can mix observed usage-by-period when snapshot spacing is coarse.)_ Store balance snapshots locally, chart them, and estimate days left from recent burn rate (peak vs. off-peak aware).  _(was #11, minor feat)_
8. ~~**Soft budget hints.**~~ _(shipped v0.23.0 as a per-session `sessionBudget`: spent/remaining, near/over level, steps that still fit, cheapest step, dock chip. Shipped the leftover daily budget across sessions in v0.28.0: `dailyBudget` with `timeZone` default `Asia/Shanghai`.)_ **Soft budget hints.** Daily/session budget in settings; when near the limit, the advisor highlights the cheapest next step (off-peak wait, compact, cheaper configured model). Advice only, never blocks.  _(was #12, minor feat)_
9. ~~**Cache-break detector.**~~ _(shipped v0.18.0: advisor card lists the latest 3 breaks with cause and extra cost; follow-up idea: surface breaks per turn in the session drill-down and flag the dock when the latest turn broke the cache.)_ Flag turns where cache-hit ratio collapses unexpectedly (prefix change, model switch, compaction) and estimate what the break cost.  _(was #13, patch feat)_
10. **Official DeepSeek CNY list prices.** The Chinese official pricing page publishes CNY rates that do not match official USD times a single FX rate (Flash implies about 6.67, Pro about 6.82). The plugin today uses official USD plus optional `usdToCny`. Offer official CNY DeepSeek estimates for accounts billed in CNY, without inventing a rate for mixed-currency totals.  _(patch feat; product decision on when to use CNY vs USD)_

### UX

0. ~~**Over-budget line shows the overage.**~~ _(shipped v0.28.0: “over by …” instead of “$0.00 left”, zh / zh-TW / en.)_

0. ~~**Runway copy on the balance card and dock.**~~ _(shipped v0.27.0: days-left, peak/off-peak line, and insufficient/no-spend/top-up hints in zh / zh-TW / en.)_

1. ~~**Docs refresh.**~~ _(shipped v0.15.3)_ Current screenshots (advisor card, session drill-down), advisor docs and the planned-but-unshipped `dsh_balance_advise` note in README/README_EN, plus `docs/estimates.md` (zh/en).
2. ~~**Advisor empty/unavailable guidance.**~~ _(shipped v0.16.2)_ When there is no priced sample, or advice fails to load, the card and dock now include a short next step and a refresh button instead of only a status line.
3. ~~**Remember dock expanded state.**~~ _(shipped v0.17.2)_ Persist the composer-dock advisor open/closed state in the tab (sessionStorage) so it does not collapse on every navigation within a session.  _(patch ux)_
5. ~~**Say which budget steps could not be judged.**~~ _(shipped v0.29.0, [#43](https://github.com/crazywoola/dsh-balance/pull/43))_ The budget line on the card and composer dock names steps that cannot be expressed in the budget currency (`stepsUnknown`) and no longer says “No step fits” when only unjudged steps remain; a short note appears when a CNY comparison leaves out an unconverted USD Search/Fetch fee. ~~Next idea: let the user set `usdToCny` from the budget note itself~~ _(shipped v0.30.0: inline USD→CNY input in the budget note on the card and dock, stored as the browser display rate and sent as `?usdToCny=`; plugin config wins)_.
4. ~~**Collapsed dock names the cheapest step.**~~ _(shipped v0.18.0)_ When an estimate is available, the collapsed toggle could mention the cheapest next step (for example “Next-turn estimate · wait is cheapest”) so the row is useful without expanding. Keep it short; zh, zh-TW and en in sync.  _(patch ux)_

### UI

1. ~~**Dark-theme/narrow screenshot refresh.**~~ _(shipped v0.15.4)_ Re-captured the advisor card and Usage page docs screenshots (zh-TW and en, dark, ≤360px) with `pnpm preview` now that the preview renders the advisor.  _(patch docs)_
2. ~~**Advisor dock polish.**~~ _(shipped v0.16.4)_ The compact composer-dock advisor now wraps `now · after · fresh · compact` between separate non-breaking amounts, like the card.  _(patch fix)_
3. **Script the screenshots.** Add `pnpm shots` to re-capture the narrow dark-theme advisor card and dock images reproducibly, and include the dock at ~360px.  _(patch docs)_

Hotfixes (upstream DSH breaking a plugin API, official price changes) jump the
queue and ship as patch releases.

## Done

- [x] v0.30.0 — [Feature] `dsh_balance_advise` registers late when the `tools` service appears after the plugin (and follows its lifecycle), [UX] inline USD→CNY rate input in the budget note (browser display rate sent as `?usdToCny=`, config wins), [Bugfix] price rows ordered by instant in `selectEffectivePrice` / `findBillingPrice` / `effectivePrices`, [Stability] Tokener `minimax-m4` retired from the public catalog, last rates kept.

- [x] v0.29.0 — [Feature] Optional `compare` argument on the read-only `dsh_balance_advise` tool (compared models listed with provider/model and cost), [UX] budget lines name steps that can't be judged in the budget currency and note omitted USD Search/Fetch fees, [Bugfix] CNY-native steps with USD Search/Fetch fees are judged by their CNY cost (budgets, daily budget, cheapest), and alternatives include the typical tool fee.

- [x] v0.28.0 — [Feature] Daily budget across sessions (`dailyBudget`, “today” in `Asia/Shanghai` by default), [UX] over-budget lines show the overage and the dock names a daily-budget alert, [Bugfix] compaction checkpoints no longer drop billed Search/Fetch fees.

- [x] v0.27.0 — [Feature] Persisted balance history and days-left runway (DeepSeek peak/off-peak aware), [UX] runway copy and empty-state hints on the card and dock, [Bugfix] sparkline X uses wall-clock time and case-insensitive currency matching.

- [x] v0.26.0 — [Feature] Search/Fetch per-call fees, [UX] Search & Fetch line + request markers + advisor note, [Bugfix] USD session budget converts CNY spend when `usdToCny` is set, [Stability] `check-prices` asserts official Search/Fetch rates.

- [x] v0.25.0 — [Feature] Read-only `dsh_balance_advise` agent tool, [UX] advisor card/dock hint plus shipped docs, [Bugfix] Usage page uses the session's current model, [Stability] optional `tools` peer and degrade when the service is missing.

- [x] v0.24.0 — [Feature] Provider aliases + Tokener 2026-12-05 catalog (`minimax-m4` and new GLM / stealth ids), [UX] gaps show canonical name and original id, [Bugfix] typo/custom provider ids no longer split into unknown coverage rows.
- [x] v0.23.0 — [Feature] Soft session budget hints, [UX] budget line on the card + dock chip, [Bugfix] comparator stays transitive for unparseable timestamps, [Stability] `sessionBudget` validated at start-up.

- [x] v0.22.0 — [Feature] Advisor back-test, [UX] cache-break / model-switch / compaction markers on request rows, [Bugfix] advisor sample ordered by instant, not ISO text.

- [x] v0.19.0 — [Feature] pricing-gap report (first slice of the pricing coverage panel); [UX] dock flags a just-broken cache; [Bugfix] cache-break ordering by instant, not ISO text; [UI] pricing-gaps list on Usage.

- [x] v0.18.0 — [Feature] Cache-break detector; [UX] collapsed dock names the cheapest step; [Bugfix] StepFun `step-5` priced; [UI] cache-break list on the card; [Stability] drift fixtures cover unknown models.

- [x] v0.17.3 — [Bugfix] Dedicated free-session hint on the advisor card and composer dock (zh / zh-TW / en).

- [x] v0.17.2 — [UX] Remember composer-dock advisor open/closed state in the tab (`sessionStorage`). Follow-up idea: mention the cheapest step on the collapsed toggle (UX #4).

- [x] v0.17.1 — [Stability] Catalog freshness check (`pnpm check-prices` plus a weekday workflow that opens a catalog-drift issue). Follow-up: add official StepFun `step-5` rates (Bugfix #5).

- [x] v0.17.0 — [Features] Advisor marks the cheapest next step (`cheapest` in the API, badge in card and dock).

- [x] v0.16.4 — [UI] Advisor dock polish: dock amounts wrap as separate non-breaking amounts at narrow widths. Follow-up idea: script the screenshots incl. the dock (`pnpm shots`, UI #3).

- [x] v0.16.3 — [Bugfix] Advisor parity with billing: Tokener unpublished cache-read models omitted; all-free sessions get a `free` coverage status.

- [x] v0.16.2 — [UX] Advisor empty/unavailable guidance (why estimates are missing, try refresh, open Usage) in the card and dock.

- [x] v0.20.0 — [Feature] Pricing coverage panel, [UX] copy-ready `pricingOverrides` template, [Bugfix] duplicate Pricing gaps in the drill-down. Follow-up idea: derive `CATALOG_VERIFIED_ON` from `pnpm check-prices` output instead of a manual constant.

- [x] v0.16.1 — [Stability] DSH 0.2.3-alpha.3 compatibility pass (React 18/19 peers, fork/subagent/`/side` and SQLite usage fixtures). Follow-up: optional 0.2.3 dev-pin bump and live GUI start check (Stability #5).

- [x] v0.16.0 — [Features] Tokener catalog refresh with official off-peak and context tiers.

- [x] v0.15.4 — [UI] Narrow dark-theme advisor/Usage screenshots (zh-TW, en) in READMEs. Follow-up idea: script the screenshots (`pnpm shots`) so they stay reproducible.

- [x] v0.15.3 — [UX] Docs refresh (advisor/session screenshots, estimates guide, README agent-tool note; preview fixture includes /compact).

- [x] v0.15.2 — [Bugfix] zh-TW terminology review (Taiwan wording, regression test).

- [x] v0.15.1 — [Stability] GitHub Actions CI (pnpm check on Node 24.22.x/26.x, tag-version check).

- [x] v0.15.0 — [Features] `/compact` now estimate in the advisor (API, card, dock; zh/zh-TW/en). Follow-up idea: highlight the cheapest of the four steps.

- [x] v0.14.4 — [UI] Advisor card polish: Usage page forwards the advisor loader, amounts wrap cleanly at narrow widths/dark theme, preview renders advisor + zh-TW.
- [x] v0.14.3 — [UX] Traditional Chinese (zh-TW) locale (`zh-tw` language, falls back to `zh` then `en`; key-parity test).
- [x] v0.14.2 — [Stability] DSH `0.2.3-alpha.*` peer ranges under standard semver (peer fix + tests). Remaining part of old #2 (forked-session double-count, SQLite store) stays open as Stability #1.

- [x] v0.14.1 — [Bugfix] 2027 holiday calendar + calendar-horizon caveat.
- [x] v0.14.0 — next-turn cost advisor (#10), DeepSeek/StepFun price refresh (#9), DSH 0.2.1-rc.3 compatibility (#11).
