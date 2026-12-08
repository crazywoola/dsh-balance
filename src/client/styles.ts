export const balanceStyles = `
.dsh-deepseek-panel, .dsh-usage-content, .dsh-billing-view {
  --ledger-ink: var(--dsw-alias-label-primary, #202124);
  --ledger-muted: var(--dsw-alias-label-secondary, #686b70);
  --ledger-line: var(--dsw-alias-border-l3, var(--dsw-alias-border-l2, #e3e4e7));
  --ledger-paper: var(--dsw-alias-bg-layer-3, #fafafa);
  color: var(--ledger-ink);
  min-width: 0;
  container-type: inline-size;
}
.dsh-deepseek-panel { display: flex; flex-direction: column; gap: 24px; max-width: 1040px; }
.dsh-deepseek-panel *, .dsh-usage-page *, .dsh-billing-view * { box-sizing: border-box; }
.dsh-usage-page { height: 100%; min-height: 0; overflow: auto; padding: 32px 24px; padding-top: max(32px, var(--dsh-frame-top-clearance, 0px)); padding-left: max(24px, var(--dsh-frame-leading-clearance, 0px)); }
.dsh-billing-view { box-sizing: border-box; width: 100%; max-width: 1088px; margin: 0 auto; padding: 24px 24px calc(var(--dsh-composer-height, 152px) + 24px); }
.dsh-usage-content { max-width: 1040px; margin: 0 auto; }
.dsh-ledger-header h1 { margin: 0; font-size: 22px; line-height: 1.4; font-weight: 600; }
.dsh-ledger-section-label { display: flex; justify-content: space-between; gap: 16px; color: var(--ledger-muted); font-size: 13px; border-top: 1px solid var(--ledger-line); padding-top: 20px; }
.dsh-ledger-kicker { margin: 0 0 8px; font-size: 12px; color: var(--ledger-muted); }
.dsh-provider-switch { display: flex; gap: 8px; flex-wrap: wrap; }
.dsh-provider-switch button { min-height: 34px; padding: 6px 16px; border: 1px solid transparent; border-radius: var(--dsw-radius-md, 8px); color: var(--ledger-muted); background: transparent; font: inherit; font-size: 13px; cursor: pointer; }
.dsh-provider-switch button:hover, .dsh-provider-switch button[aria-pressed='true'] { background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 6%, transparent)); color: var(--ledger-ink); }
.dsh-provider-switch button[aria-pressed='true'] { border-color: var(--ledger-line); }
.dsh-balance-section, .dsh-models-section, .dsh-billing-section, .dsh-billing-view { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.dsh-balance-summary { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 16px; }
.dsh-balance-heading { margin: 0; font-size: 18px; font-weight: 600; line-height: 1.4; }
.dsh-balance-copy { margin: 6px 0 0; color: var(--ledger-muted); font-size: 13px; line-height: 1.6; }
.dsh-balance-refresh { flex: none; border: .5px solid var(--ledger-line); border-radius: var(--dsw-radius-md, 8px); min-height: 32px; padding: 0 12px; background: transparent; color: var(--ledger-ink); font: inherit; font-size: 13px; cursor: pointer; }
.dsh-balance-refresh:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 6%, transparent)); }
.dsh-balance-refresh:disabled { cursor: default; opacity: .55; }
.dsh-balance-refresh:focus-visible, .dsh-provider-switch button:focus-visible, .dsh-usage-select:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe); outline-offset: 2px; }
.dsh-balance-status, .dsh-balance-error { margin: 0; border: .5px solid var(--ledger-line); border-radius: var(--dsw-radius-lg, 12px); padding: 20px; background: var(--ledger-paper); color: var(--ledger-muted); font-size: 13px; line-height: 1.6; }
.dsh-balance-error { border-left: 3px solid var(--dsw-alias-state-error-primary, #c33); }
.dsh-billing-coverage { border-left: 3px solid var(--dsw-alias-state-warn-primary, #d99525); }
.dsh-balance-error strong { color: var(--dsw-alias-state-error-primary, #c33); }
.dsh-balance-error p { margin: 10px 0 0; }
.dsh-balance-availability { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--ledger-muted); }
.dsh-balance-dot { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-state-error-primary, #c33); }
.dsh-balance-availability[data-available='true'] .dsh-balance-dot { background: var(--dsw-alias-state-success-primary, #35a16b); }
.dsh-balance-availability[data-available='null'] .dsh-balance-dot { background: var(--ledger-muted); }
.dsh-balance-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); gap: 12px; }
.dsh-balance-card { min-width: 0; border: .5px solid var(--ledger-line); border-radius: var(--dsw-radius-lg, 12px); padding: 20px; background: var(--ledger-paper); }
.dsh-balance-card-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 13px; color: var(--ledger-muted); }
.dsh-balance-currency { font-size: 12px; padding: 3px 6px; border: .5px solid var(--ledger-line); border-radius: 4px; }
.dsh-balance-total { margin: 20px 0; font-size: 36px; font-weight: 600; line-height: 1.2; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.dsh-balance-sparkline { display: block; width: 100%; height: 28px; margin-top: 12px; }
.dsh-balance-sparkline polyline { fill: none; stroke: var(--dsw-alias-state-business-primary, #4d6bfe); stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
.dsh-balance-sparkline circle { fill: var(--dsw-alias-state-business-primary, #4d6bfe); }
.dsh-balance-runway { margin: 8px 0 0; font-size: 12px; line-height: 1.5; color: var(--ledger-muted); }
.dsh-balance-runway p { margin: 0; }
.dsh-balance-runway-period { margin-top: 2px; }
.dsh-balance-runway[data-runway-status='ok'] { color: var(--dsw-alias-text-primary, inherit); }
.dsh-billing-coverage strong { color: var(--dsw-alias-state-warn-primary, #d99525); }
.dsh-balance-breakdown { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; margin: 0; padding-top: 16px; border-top: 1px solid var(--ledger-line); }
.dsh-balance-breakdown dt { font-size: 12px; color: var(--ledger-muted); line-height: 1.5; }
.dsh-balance-breakdown dd { margin: 6px 0 0; font-size: 16px; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.dsh-balance-meta, .dsh-balance-footer { margin: 0; color: var(--ledger-muted); font-size: 11px; line-height: 1.6; }
.dsh-balance-footer { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; }
.dsh-balance-skeleton { min-height: 180px; display: flex; flex-direction: column; gap: 24px; padding: 20px; border: .5px solid var(--ledger-line); border-radius: 12px; background: var(--ledger-paper); font-size: 12px; color: var(--ledger-muted); }
.dsh-balance-skeleton i { width: 60%; height: 32px; border-radius: 4px; background: var(--ledger-line); }
.dsh-balance-skeleton i:last-child { width: 35%; height: 16px; }
@container (max-width: 700px) { .dsh-billing-card-grid { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; } }
@container (max-width: 480px) {
  .dsh-billing-request-row { align-items: flex-start; flex-direction: column; }
  .dsh-billing-request-row > div:last-child { align-items: flex-start; text-align: left; }
  .dsh-billing-card-grid, .dsh-model-grid { grid-template-columns: 1fr !important; }
  .dsh-billing-list-row { flex-wrap: wrap; }
  .dsh-billing-list-value { text-align: left; align-items: flex-start; }
}
.dsh-billing-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
.dsh-billing-dates { display: inline-flex; align-items: center; gap: 6px; }
.dsh-billing-dates input { min-height: 32px; border: .5px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md, 8px); padding: 0 8px; background: transparent; color: var(--ledger-ink); font: inherit; font-size: 13px; }
.dsh-billing-dates input:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe); outline-offset: 2px; }
.dsh-billing-compare { color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 1.35; }
.dsh-usage-select { display: inline-flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 34px; padding: 6px 12px; border: 1px solid var(--dsw-alias-border-l2, #e3e4e7); border-radius: var(--dsw-radius-md, 8px); background: var(--dsw-alias-bg-layer-3, #fafafa); color: var(--dsw-alias-label-primary, #202124); font: inherit; font-size: 13px; cursor: pointer; }
.dsh-usage-select:hover, .dsh-usage-select[aria-expanded='true'] { background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 6%, transparent)); }
.dsh-usage-select { min-width: 0; max-width: 100%; }
.dsh-usage-select > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-usage-select svg { flex: none; color: var(--dsw-alias-label-tertiary, #8b8e94); transition: transform .15s ease; }
.dsh-usage-select[aria-expanded='true'] svg { transform: rotate(180deg); }
.dsh-usage-select:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe); outline-offset: 2px; }
.dsh-usage-select-menu { position: fixed; z-index: 1100; padding: 6px; box-sizing: border-box; border: 1px solid var(--dsw-alias-border-l2, #e3e4e7); border-radius: var(--dsw-radius-lg, 12px); background: var(--dsw-specific-menu, var(--dsw-alias-bg-layer-3, #fafafa)); color: var(--dsw-alias-label-primary, #202124); box-shadow: var(--dsw-elevation-prominent, 0 8px 32px #0002); backdrop-filter: var(--dsw-menu-backdrop-filter, none); overflow-y: auto; overscroll-behavior: contain; font-family: inherit; }
.dsh-usage-select-option { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 36px; box-sizing: border-box; border-radius: var(--dsw-radius-md, 8px); padding: 6px 10px; font-size: 13px; line-height: 24px; cursor: pointer; }
.dsh-usage-select-option > span { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; min-width: 0; overflow: hidden; overflow-wrap: anywhere; line-height: 20px; }
.dsh-usage-select-option svg { flex: none; }
.dsh-usage-select-option[data-active='true'] { background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 6%, transparent)); }
.dsh-usage-select-option[aria-selected='true'] { font-weight: 500; }
@media (prefers-reduced-motion: reduce) { .dsh-usage-select svg { transition: none; } }
.dsh-punchcard { min-width: 0; padding: 20px; border: .5px solid var(--ledger-line); border-radius: var(--dsw-radius-lg, 12px); background: var(--ledger-paper); }
.dsh-punchcard-header { display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; }
.dsh-punchcard-header h3 { margin: 0; font-size: 14px; font-weight: 600; }
.dsh-punchcard-header p { margin: 6px 0 0; color: var(--ledger-muted); font-size: 12px; line-height: 1.5; }
.dsh-punchcard-legend { display: flex; align-items: center; gap: 8px; color: var(--ledger-muted); font-size: 11px; }
.dsh-punchcard-legend i { width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-state-success-primary, #35a16b); }
.dsh-punchcard-legend i:nth-of-type(2) { width: 10px; height: 10px; }
.dsh-punchcard-legend i:nth-of-type(3) { width: 16px; height: 16px; }
.dsh-punchcard-scroll { overflow-x: auto; margin-top: 8px; }
.dsh-punchcard-scroll:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 2px; }
.dsh-punchcard-chart { display: block; width: 100%; min-width: min(700px, 100%); overflow: visible; }
.dsh-punchcard-label { fill: var(--ledger-muted); font-size: 11px; font-family: inherit; }
.dsh-punchcard-line { stroke: var(--ledger-line); stroke-dasharray: 2 6; opacity: .5; }
.dsh-punchcard-dot { fill: var(--dsw-alias-state-success-primary, #35a16b); outline: none; }
.dsh-punchcard-dot[data-empty='true'] { fill: var(--ledger-line); }
.dsh-punchcard-dot[data-active='true'], .dsh-punchcard-dot:focus-visible { stroke: var(--ledger-ink); stroke-width: 2; }
.dsh-punchcard-footer { display: flex; justify-content: space-between; gap: 8px 20px; flex-wrap: wrap; min-height: 20px; color: var(--ledger-muted); font-size: 11px; line-height: 1.6; }
@media (max-width: 480px) { .dsh-punchcard { padding: 16px; } }
.dsh-billing-card-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
.dsh-billing-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 104px;
  border: .5px solid var(--dsw-alias-border-l2);
  border-radius: 12px;
  padding: 16px;
  background: var(--dsw-alias-bg-layer-3);
}
.dsh-billing-card > span,
.dsh-billing-card > small { color: var(--dsw-alias-label-tertiary); font-size: 12px; }
.dsh-billing-card > small { margin-top: auto; line-height: 1.45; }
.dsh-billing-card-primary { border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 20%, var(--dsw-alias-border-l2)); }
.dsh-billing-card[data-warning='true'] { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #d99525) 35%, var(--dsw-alias-border-l2)); }
.dsh-billing-card > strong { font-size: 22px; font-weight: 650; line-height: 1.2; font-variant-numeric: tabular-nums; }
.dsh-billing-cost-value { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.dsh-billing-cost-value strong { font-size: 20px; font-weight: 650; line-height: 1.2; font-variant-numeric: tabular-nums; }
.dsh-billing-cost-value small, .dsh-billing-cost-value span { color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 1.35; }
.dsh-billing-list { display: flex; flex-direction: column; gap: 2px; }
.dsh-billing-list-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-height: 54px;
  border-bottom: 1px solid var(--dsw-alias-border-l2);
  padding: 9px 0;
}
.dsh-billing-list-row:last-child { border-bottom: 0; }
.dsh-billing-list-row > div:first-child { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.dsh-billing-list-row code { color: var(--dsw-alias-label-primary); font-size: 12px; overflow-wrap: anywhere; }
.dsh-billing-secondary { color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 1.35; }
.dsh-billing-list-value { display: flex; flex: none; flex-direction: column; align-items: flex-end; gap: 3px; text-align: right; }
.dsh-billing-list-value .dsh-billing-cost-value strong { font-size: 16px; overflow-wrap: anywhere; }
.dsh-billing-list-value > small { color: var(--dsw-alias-label-tertiary); font-size: 11px; }
.dsh-billing-session-title { overflow: hidden; color: var(--dsw-alias-label-primary); font-size: 13px; text-overflow: ellipsis; white-space: nowrap; }
.dsh-billing-request-list { display: flex; flex-direction: column; }
.dsh-billing-request-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  border-bottom: 1px solid var(--dsw-alias-border-l2);
  padding: 11px 0;
  font-size: 12px;
}
.dsh-billing-request-row:last-child { border-bottom: 0; }
.dsh-billing-request-row > div { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.dsh-billing-request-row > div:last-child { align-items: flex-end; text-align: right; }
.dsh-billing-request-row span { color: var(--dsw-alias-label-tertiary); }
.dsh-billing-request-row code { color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.dsh-billing-request-row strong { font-variant-numeric: tabular-nums; }
.dsh-billing-request-row[data-billing-status='free'] strong { color: var(--dsw-alias-state-success-primary); }
.dsh-billing-request-row[data-billing-status='unpriced'] strong { color: var(--dsw-alias-state-warn-primary); }
.dsh-billing-detail-panel { min-width: 0; border: .5px solid var(--ledger-line); border-radius: var(--dsw-radius-lg, 12px); background: var(--ledger-paper); }
.dsh-billing-detail-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 0 16px; border-bottom: 1px solid var(--ledger-line); }
.dsh-billing-detail-tabs { display: flex; gap: 20px; min-width: 0; }
.dsh-billing-detail-tabs > button { display: inline-flex; align-items: center; gap: 7px; min-height: 54px; margin-bottom: -1px; padding: 10px 2px; border: 0; border-bottom: 2px solid transparent; background: transparent; color: var(--ledger-muted); font: inherit; font-size: 13px; white-space: nowrap; cursor: pointer; }
.dsh-billing-detail-tabs > button:hover { color: var(--ledger-ink); }
.dsh-billing-detail-tabs > button[aria-selected='true'] { border-bottom-color: var(--dsw-alias-state-business-primary, #4d6bfe); color: var(--dsw-alias-state-business-primary, #4d6bfe); font-weight: 600; }
.dsh-billing-tab-count { min-width: 19px; padding: 2px 5px; border-radius: 5px; background: var(--dsw-alias-interactive-bg-hover, #00000006); color: var(--ledger-muted); font-size: 10px; line-height: 1.4; font-variant-numeric: tabular-nums; }
.dsh-billing-detail-tabs > button[aria-selected='true'] .dsh-billing-tab-count { color: inherit; background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 8%, transparent); }
.dsh-billing-detail-mobile { display: none; min-width: 0; }
.dsh-billing-detail-tools { display: flex; min-width: 0; max-width: 300px; }
.dsh-billing-detail-body { min-width: 0; padding: 4px 16px 0; border-radius: 0 0 12px 12px; }
.dsh-billing-detail-body:focus-visible, .dsh-billing-detail-tabs > button:focus-visible, .dsh-billing-page-button:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe); outline-offset: 2px; }
.dsh-billing-detail-body .dsh-balance-status { border: 0; background: transparent; padding: 32px 12px; text-align: center; }
.dsh-billing-list-row > div:first-child, .dsh-billing-request-row > div:first-child { flex: 1; min-width: 0; }
.dsh-billing-row-title { display: flex; align-items: center; gap: 8px; min-width: 0; }
.dsh-billing-list-row .dsh-billing-name, .dsh-billing-request-row .dsh-billing-name { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-billing-provider-tag { flex: none; max-width: 120px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 2px 6px; border-radius: 4px; background: var(--dsw-alias-interactive-bg-hover, #00000006); color: var(--ledger-muted); font-size: 10px; line-height: 1.4; }
.dsh-billing-token-caption { display: flex; gap: 4px 14px; flex-wrap: wrap; color: var(--ledger-muted); font-size: 11px; line-height: 1.6; }
.dsh-billing-token-caption > span { white-space: nowrap; }
.dsh-billing-token-caption b { font-weight: 400; font-variant-numeric: tabular-nums; }
.dsh-billing-marker { display: inline-block; margin-top: 4px; padding: 1px 6px; border-radius: 4px; font-size: 10px; line-height: 1.5; background: var(--dsw-alias-interactive-bg-hover, #00000006); color: var(--ledger-muted); }
.dsh-billing-marker[data-turn-marker="cache-break"] { color: #b45309; background: #f59e0b1f; }
.dsh-billing-marker[data-search-fee="billed"] { color: #b45309; background: #f59e0b1f; }
.dsh-billing-marker[data-search-fee="free"] { color: var(--dsw-alias-state-success-primary, #35a16b); }
.dsh-billing-search-fees strong, .dsh-advice-search-fees { font-variant-numeric: tabular-nums; }
.dsh-advice-budget[data-budget-level='near'] strong, .dsh-balance-dock-budget[data-budget-level='near'] { color: var(--dsw-alias-state-warn-primary, #d99525); }
.dsh-advice-budget[data-budget-level='over'] strong, .dsh-balance-dock-budget[data-budget-level='over'] { color: var(--dsw-alias-state-error-primary, #cf222e); }
.dsh-advice-budget[data-budget-level='ok'] strong { color: var(--dsw-alias-label-success, #1a7f37); }
.dsh-advice-backtest[data-backtest-band="poor"] { color: #b45309; }
.dsh-billing-request-meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsh-billing-request-row > div:last-child { flex: 0 1 50%; }
.dsh-billing-request-row > div:last-child .dsh-billing-token-caption { justify-content: flex-end; }
.dsh-billing-pagination { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-top: 8px; padding: 12px 0; border-top: 1px solid var(--ledger-line); color: var(--ledger-muted); font-size: 11px; font-variant-numeric: tabular-nums; }
.dsh-billing-pagination-actions { display: flex; align-items: center; gap: 6px; }
.dsh-billing-pagination-actions .dsh-usage-select { min-height: 30px; font-size: 11px; }
.dsh-billing-page-button { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 30px; height: 30px; padding: 0; border: .5px solid var(--ledger-line); border-radius: var(--dsw-radius-md, 8px); background: transparent; color: var(--ledger-ink); cursor: pointer; }
.dsh-billing-page-button:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, #00000006); }
.dsh-billing-page-button:disabled { opacity: .35; cursor: default; }
@container (max-width: 560px) {
  .dsh-billing-detail-tabs { display: none; }
  .dsh-billing-detail-mobile { display: block; flex: 1; }
  .dsh-billing-detail-mobile .dsh-usage-select { width: 100%; }
  .dsh-billing-detail-header { padding: 12px; flex-wrap: wrap; }
  .dsh-billing-detail-tools { flex: 1; max-width: 100%; }
  .dsh-billing-detail-tools .dsh-usage-select { width: 100%; }
}
@container (max-width: 480px) {
  .dsh-billing-list-row { gap: 8px; }
  .dsh-billing-list-row > div:first-child { flex-basis: 100%; }
  .dsh-billing-request-row > div:first-child, .dsh-billing-request-row > div:last-child { flex: none; width: 100%; }
  .dsh-billing-request-row > div:last-child .dsh-billing-token-caption { justify-content: flex-start; }
  .dsh-billing-detail-body { padding-inline: 12px; }
  .dsh-billing-pagination-actions { margin-left: auto; }
}
.dsh-model-count { display: flex; align-items: center; gap: 8px; font-size: 13px; }
.dsh-model-count .dsh-balance-dot { background: var(--dsw-alias-state-success-primary); }
.dsh-model-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); gap: 12px; }
.dsh-model-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  border: .5px solid var(--dsw-alias-border-l2);
  border-radius: 12px;
  padding: 16px;
  background: var(--dsw-alias-bg-layer-3);
}
.dsh-model-id {
  color: var(--dsw-alias-label-primary);
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace);
  font-size: 15px;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.dsh-model-owner { color: var(--dsw-alias-label-tertiary); font-size: 12px; }
.dsh-model-price { color: var(--dsw-alias-label-tertiary); font-size: 12px; }
.dsh-billing-session-action { border: 0; padding: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; text-decoration: underline dotted; text-underline-offset: 3px; }
.dsh-billing-session-action:hover { color: var(--dsw-alias-state-business-primary, #4d6bfe); }
.dsh-billing-session-action:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe); outline-offset: 2px; border-radius: 4px; }
.dsh-billing-rate { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--ledger-muted); white-space: nowrap; }
.dsh-billing-rate input { width: 76px; min-height: 32px; border: .5px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md, 8px); padding: 0 8px; background: transparent; color: var(--ledger-ink); font: inherit; font-size: 13px; }
.dsh-billing-rate input:disabled { opacity: .55; }
.dsh-billing-rate input[data-invalid='true'] { border-color: var(--dsw-alias-state-error-primary, #c33); }
.dsh-advice-budget-rate { margin: 0; font-size: 12px; color: var(--ledger-muted); display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 4px; }
.dsh-advice-budget-rate input { width: 76px; min-height: 28px; border: .5px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md, 8px); padding: 0 8px; background: transparent; color: var(--ledger-ink); font: inherit; font-size: 12px; }
.dsh-advice-budget-rate input[data-invalid='true'] { border-color: var(--dsw-alias-state-error-primary, #c33); }
.dsh-advice-budget-rate input:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe); outline-offset: 2px; }
.dsh-advice-budget-rate-error { color: var(--dsw-alias-state-error-primary, #c33); }
.dsh-billing-rate input:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe); outline-offset: 2px; }
.dsh-model-price[data-known='false'] { font-style: italic; opacity: .75; }
.dsh-balance-dock-shell {
  box-sizing: border-box;
  display: block;
  /* Content-sized: this entry shares conversation.composer.dock with the
     shipped stats pills and the context meter, so claiming the full row width
     squeezed them until they ellipsized. The optional next-turn expansion
     stays in this shell and must not stretch the dock. */
  width: auto;
  max-width: var(--dsh-chat-content-width);
  margin: 0 auto;
  padding: 4px calc(var(--dsh-composer-side-clearance, 0px) + 16px) 0;
  text-align: center;
}
.dsh-balance-dock {
  box-sizing: border-box;
  display: inline-block;
  width: auto;
  max-width: 100%;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 20px;
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  vertical-align: middle;
}
.dsh-balance-dock-advice-toggle {
  display: inline-block;
  margin-left: 10px;
  border: 0;
  padding: 0;
  background: none;
  color: var(--dsw-alias-label-tertiary);
  font: inherit;
  font-size: 11px;
  line-height: 20px;
  cursor: pointer;
  text-decoration: underline dotted;
  text-underline-offset: 2px;
  vertical-align: middle;
}
.dsh-balance-dock-advice-toggle[data-cache-break='true'] .dsh-balance-dock-break { color: var(--dsw-alias-state-warn-primary, #d99525); }
.dsh-billing-gaps { display: grid; gap: 6px; padding: 10px 12px; border-left: 3px solid var(--dsw-alias-state-warn-primary, #d99525); border-radius: 6px; background: var(--dsw-alias-bg-secondary, transparent); }
.dsh-billing-gaps h4 { margin: 0; font-size: 12px; }
.dsh-billing-gaps ul { margin: 0; padding-left: 18px; font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; }
.dsh-billing-template summary { cursor: pointer; font-size: 11px; }
.dsh-billing-template pre { margin: 6px 0; padding: 8px; overflow-x: auto; font-size: 11px; border-radius: 4px; background: var(--dsw-alias-bg-tertiary, rgba(127,127,127,.12)); }
.dsh-billing-coverage-panel { display: grid; gap: 6px; padding: 10px 12px; border-left: 3px solid var(--dsw-alias-state-business-primary, #4d6bfe); border-radius: 6px; background: var(--dsw-alias-bg-secondary, transparent); }
.dsh-billing-coverage-panel h4 { margin: 0; font-size: 12px; }
.dsh-billing-coverage-panel ul { margin: 0; padding-left: 18px; font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; }
.dsh-billing-coverage-panel li div { font-size: 11px; color: var(--ledger-muted, inherit); }
.dsh-billing-gaps p { margin: 0; font-size: 11px; color: var(--ledger-muted, inherit); }
.dsh-balance-dock-advice-toggle:hover { color: var(--dsw-alias-label-secondary); }
.dsh-balance-dock-advice-toggle:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe); outline-offset: 2px; border-radius: 4px; }
.dsh-advice-dock { margin-top: 4px; color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 18px; white-space: normal; }
.dsh-advice-guidance { display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
.dsh-advice-guidance p { margin: 0; }
.dsh-advice-hint { color: var(--ledger-muted, var(--dsw-alias-label-secondary, #686b70)); }
.dsh-advice-dock.dsh-advice-guidance { gap: 4px; }
.dsh-advice-dock .dsh-balance-refresh { min-height: 28px; padding: 0 8px; font-size: 11px; }
.dsh-advice-note { color: var(--dsw-alias-label-dimmed, var(--dsw-alias-label-tertiary)); font-size: 10px; }
.dsh-advice-tool-hint { margin: 0; line-height: 1.5; overflow-wrap: anywhere; }
.dsh-advice-card { min-width: 0; border: .5px solid var(--ledger-line); border-radius: var(--dsw-radius-lg, 12px); padding: 20px; background: var(--ledger-paper); display: flex; flex-direction: column; gap: 10px; }
.dsh-advice-card-head .dsh-balance-heading { font-size: 16px; }
.dsh-advice-meta { margin: 0; color: var(--ledger-muted); font-size: 12px; line-height: 1.6; }
.dsh-advice-row { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 12px; font-size: 13px; }
.dsh-advice-row strong { font-variant-numeric: tabular-nums; min-width: 0; }
.dsh-advice-amount { display: inline-block; max-width: 100%; overflow-wrap: anywhere; white-space: nowrap; }
.dsh-advice-dock .dsh-advice-cost { font-variant-numeric: tabular-nums; }
.dsh-advice-row > span:first-child { min-width: 0; overflow-wrap: anywhere; }
.dsh-advice-meta, .dsh-advice-caveats li { overflow-wrap: anywhere; }
.dsh-advice-row small { flex-basis: 100%; color: var(--ledger-muted); font-size: 11px; }
.dsh-advice-breaks { display: flex; flex-direction: column; gap: 4px; padding-top: 8px; border-top: 1px solid var(--ledger-line); }
.dsh-advice-break { overflow-wrap: anywhere; }
.dsh-advice-best { color: var(--dsw-alias-label-success, #1a7f37); font-size: 11px; font-weight: 600; white-space: nowrap; }
.dsh-advice-alternatives { display: flex; flex-direction: column; gap: 8px; padding-top: 8px; border-top: 1px solid var(--ledger-line); }
.dsh-advice-caveats { margin: 0; padding-left: 18px; color: var(--ledger-muted); font-size: 11px; line-height: 1.6; }
.dsh-balance-dock-model { display: inline-block; max-width: 40%; margin-left: 8px; font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; vertical-align: bottom; }
.dsh-balance-dock-dot {
  display: inline-block;
  width: 6px;
  height: 6px;
  margin-right: 6px;
  border-radius: 999px;
  background: var(--dsw-alias-label-dimmed);
  vertical-align: 1px;
}
.dsh-balance-dock-dot[data-state='available'] { background: var(--dsw-alias-state-success-primary); }
.dsh-balance-dock-dot[data-state='available'][data-peak='true'] { background: var(--dsw-alias-state-warn-primary); }
.dsh-balance-dock-dot[data-state='empty'],
.dsh-balance-dock-dot[data-state='error'] { background: var(--dsw-alias-state-error-primary); }
.dsh-balance-dock-dot[data-low='true'] { background: var(--dsw-alias-state-warn-primary); }
.dsh-balance-dock-separator {
  margin: 0 10px;
  color: var(--dsw-alias-separator-primary);
}
.dsh-balance-dock-value {
  display: inline-block;
  color: var(--dsw-alias-label-secondary);
  font-variant-numeric: tabular-nums;
}
@media (max-width: 640px) {
  .dsh-billing-view { padding: 20px 16px calc(var(--dsh-composer-height, 152px) + 20px); }
  .dsh-balance-dock, .dsh-balance-dock-shell { white-space: normal; }
  .dsh-balance-dock-model, .dsh-balance-dock-value { max-width: 100%; }
  .dsh-balance-summary { align-items: flex-start; }
  .dsh-balance-grid,
  .dsh-model-grid,
  .dsh-billing-card-grid,
  .dsh-billing-table-grid { grid-template-columns: 1fr; }
  .dsh-billing-list-wide { grid-column: auto; }
  .dsh-billing-actions { justify-content: flex-start; }
  .dsh-billing-request-row { align-items: flex-start; flex-direction: column; }
  .dsh-billing-request-row > div:last-child { align-items: flex-start; text-align: left; }
}
`
