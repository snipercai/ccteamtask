/**
 * 组件级样式，全部引用 --dsw-alias-* 语义 token，无十六进制硬编码；
 * 不覆盖 :root token。条件格式颜色通过语义 token 派生。
 */
export const CSS = `
.tl-root {
  display: flex; flex-direction: column; height: 100%; overflow: hidden;
  background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary);
}
.tl-tabs { display: flex; align-items: flex-end; gap: 4px; padding: 8px 12px 0; background: var(--dsw-alias-bg-layer-1); border-bottom: 1px solid var(--dsw-alias-border-l1); flex-wrap: wrap; }
.tl-tab {
  position: relative; display: inline-flex; align-items: center; justify-content: center;
  padding: 7px 16px; border: 1px solid transparent; border-radius: 8px 8px 0 0;
  background: transparent; cursor: pointer; color: var(--dsw-alias-label-secondary);
  font-size: 13px; line-height: 1.4;
  transition: background-color .12s ease, color .12s ease, border-color .12s ease;
}
.tl-tab:hover { background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 70%, transparent); color: var(--dsw-alias-label-primary); }
.tl-tab--active {
  z-index: 1; background: var(--dsw-alias-bg-base);
  border-color: color-mix(in srgb, var(--dsw-alias-border-l2) 82%, var(--dsw-alias-label-secondary));
  border-bottom-color: transparent; color: var(--dsw-alias-label-primary); font-weight: 600;
}
.tl-tab--active::after {
  content: ''; position: absolute; left: 0; right: 0; bottom: -1px; height: 1px;
  background: var(--dsw-alias-bg-base);
}
.tl-toolbar { display: flex; flex-wrap: wrap; gap: 8px; padding: 8px 12px; align-items: center; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.tl-grow { flex: 1; }
.tl-btn {
  padding: 5px 10px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 6px;
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); cursor: pointer; font-size: 12px;
  transition: background-color .12s ease, border-color .12s ease;
}
.tl-btn:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); }
.tl-btn:disabled { opacity: .5; cursor: not-allowed; }
.tl-btn--primary { background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); border-color: transparent; }
.tl-btn--primary:not(:disabled):hover { background: var(--dsw-alias-button-primary-hover); }
.tl-btn--primary:disabled { background: var(--dsw-alias-button-primary-dimmed); color: var(--dsw-alias-label-secondary); opacity: 1; }
.tl-input, .tl-select {
  padding: 5px 8px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 6px;
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font-size: 12px;
}
.tl-page { display: flex; flex-direction: column; overflow: hidden; }
.tl-table-wrap { flex: 1; overflow: auto; position: relative; }

.tl-resize-guide { position: fixed; width: 0; border-left: 1px solid var(--dsw-alias-brand-primary); pointer-events: none; z-index: 100; }
table.tl-table { border-collapse: separate; border-spacing: 0; font-size: var(--tl-font-size, 12px); table-layout: fixed; }
.tl-table .tl-select, .tl-table .tl-input, .tl-table .tl-cell-input { font-size: var(--tl-font-size, 12px); }
.tl-root input[type="number"] { -moz-appearance: textfield; appearance: textfield; }
.tl-root input[type="number"]::-webkit-inner-spin-button,
.tl-root input[type="number"]::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
.tl-th {
  position: sticky; top: 0; z-index: 3; background: var(--dsw-alias-bg-layer-1);
  border-bottom: 1px solid var(--dsw-alias-border-l2); border-right: 1px solid var(--dsw-alias-border-l1);
  text-align: left; padding: 6px 8px; box-sizing: border-box;
  color: var(--dsw-alias-label-secondary); font-weight: 600; white-space: nowrap;
}
.tl-sort-btn {
  flex: none; display: inline-flex; align-items: center; justify-content: center;
  width: 16px; height: 16px; padding: 0; border: none; border-radius: 3px;
  background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer;
  font-size: 10px; line-height: 1; opacity: .55;
}
.tl-sort-btn:hover { opacity: 1; background: var(--dsw-alias-bg-layer-2); }
.tl-sort-btn--active { opacity: 1; color: var(--dsw-alias-brand-primary); }
.tl-th--sticky { position: sticky; left: 0; z-index: 5; background: var(--dsw-alias-bg-layer-1); }
.tl-row { --tl-row-bg: var(--dsw-alias-bg-base); background: var(--tl-row-bg); height: var(--tl-row-height, 40px); }
.tl-row:hover { background: var(--dsw-alias-bg-layer-1); }
.tl-row--delayed { --tl-row-bg: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, var(--dsw-alias-bg-base)); }
.tl-row--paused { --tl-row-bg: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, var(--dsw-alias-bg-base)); }
.tl-row--selected .tl-td { border-top: 1px solid var(--dsw-alias-brand-primary); border-bottom-color: var(--dsw-alias-brand-primary); }
.tl-row--selected .tl-td:first-child { border-left: 1px solid var(--dsw-alias-brand-primary); }
.tl-row--selected .tl-td:last-child { border-right: 1px solid var(--dsw-alias-brand-primary); }
.tl-row--ancestor { opacity: .72; }
.tl-td { border-bottom: 1px solid var(--dsw-alias-border-l1); padding: 0 8px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; height: var(--tl-row-height, 40px); box-sizing: border-box; vertical-align: middle; }
.tl-table .tl-td:last-child { border-right: 1px solid var(--dsw-alias-border-l1); }
.tl-td--center { text-align: center; }
.tl-td--center .tl-cell-edit { justify-content: center; }
.tl-td--center .tl-cell-input { text-align: center; }
.tl-td--center .tl-input { text-align: center; }
.tl-td--sticky { position: sticky; left: 0; z-index: 2; background: var(--tl-row-bg, var(--dsw-alias-bg-base)); }
.tl-row:hover .tl-td--sticky { background: var(--dsw-alias-bg-layer-1); }
.tl-cell--error { color: var(--dsw-alias-state-error-primary); }
.tl-cell--warn { color: var(--dsw-alias-state-warn-primary); }
.tl-cell--bold { font-weight: 600; }
.tl-expand { display: inline-flex; width: 16px; height: 16px; align-items: center; justify-content: center; cursor: pointer; margin-right: 2px; color: var(--dsw-alias-label-secondary); }
.tl-cell-edit {
  display: flex; align-items: center; width: calc(100% + 8px); margin: 0 -4px; padding: 0 4px;
  box-sizing: border-box; height: min(calc(var(--tl-font-size, 12px) + 14px), calc(var(--tl-row-height, 40px) - 4px)); min-width: 0; overflow: hidden; cursor: text;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: 6px; background: var(--dsw-alias-bg-layer-1);
}
.tl-cell-edit--flex { flex: 1 1 auto; width: auto; margin: 0; padding: 0 4px; }
.tl-cell-edit--plain { border: none; background: transparent; }
.tl-cell-edit--active { border-color: var(--dsw-alias-brand-primary); }
.tl-cell-input { width: 100%; max-width: 100%; min-width: 0; box-sizing: border-box; padding: 3px 4px; border: 1px solid var(--dsw-alias-brand-primary); border-radius: 4px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-size: var(--tl-font-size, 12px); }
.tl-cell-popover {
  position: fixed; z-index: 90; box-sizing: border-box; margin: 0;
  min-height: 44px; padding: 5px 8px; resize: none; overflow-y: auto;
  border: 1px solid var(--dsw-alias-brand-primary); border-radius: 6px;
  background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary);
  font-family: inherit; line-height: 1.5;
  box-shadow: 0 8px 28px color-mix(in srgb, var(--dsw-alias-bg-overlay) 35%, transparent);
}
.tl-cell-select { width: 100%; box-sizing: border-box; }
.tl-chip {
  display: inline-flex; align-items: center; flex: none; max-width: 100%; height: calc(var(--tl-font-size, 12px) + 12px); padding: 0 6px;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: 6px; box-sizing: border-box;
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary);
  font-size: var(--tl-font-size, 12px); line-height: calc(var(--tl-font-size, 12px) + 10px); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.tl-tone--neutral { background: var(--dsw-alias-bg-layer-2); border-color: var(--dsw-alias-border-l2); color: var(--dsw-alias-label-secondary); }
.tl-tone--brand { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent); border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 32%, transparent); color: var(--dsw-alias-brand-primary); }
.tl-tone--done { background: transparent; border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); }
.tl-tone--warn { background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent); border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 32%, transparent); color: var(--dsw-alias-state-warn-primary); }
.tl-tone--cancel { background: transparent; border-color: var(--dsw-alias-border-l2); color: var(--dsw-alias-label-secondary); }
.tl-select--pill { width: auto; max-width: 100%; border-radius: 999px; padding: 3px 10px; }
.tl-tag-select {
  --tl-tag-font-size: calc(var(--tl-font-size, 12px) * 0.82);
  --tl-tag-chip-height: calc(var(--tl-tag-font-size) + 6px);
  display: flex; flex-wrap: wrap; align-items: center; align-content: center;
  gap: 2px 4px; width: 100%; cursor: pointer;
  max-height: min(calc(var(--tl-row-height, 40px) - 2px), calc(var(--tl-tag-chip-height) * 2 + 2px));
  overflow: hidden;
}
.tl-tag-select .tl-chip {
  height: var(--tl-tag-chip-height); padding: 0 4px; border-radius: 4px;
  font-size: var(--tl-tag-font-size); line-height: calc(var(--tl-tag-font-size) + 4px);
}
.tl-tag-menu {
  position: fixed; z-index: 80; max-height: 240px; overflow: auto; padding: 4px;
  display: flex; flex-direction: column; gap: 2px;
  background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px;
  box-shadow: 0 8px 28px color-mix(in srgb, var(--dsw-alias-bg-overlay) 35%, transparent);
}
.tl-tag-menu-item { display: flex; align-items: center; gap: 6px; padding: 3px 6px; border-radius: 6px; font-size: 12px; color: var(--dsw-alias-label-primary); cursor: pointer; }
.tl-tag-menu-item:hover { background: var(--dsw-alias-bg-layer-2); }
.tl-tag-menu-empty { padding: 4px 6px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.tl-tag-chip { display: inline-flex; align-items: center; gap: 2px; }
.tl-tag-del { padding: 0 4px; border: none; background: transparent; color: var(--dsw-alias-label-secondary); font-size: 12px; cursor: pointer; }
.tl-tag-del:hover { color: var(--dsw-alias-state-error-primary); }
.tl-empty { padding: 40px; text-align: center; color: var(--dsw-alias-label-secondary); }
.tl-drawer-overlay { position: fixed; inset: 0; z-index: 60; background: color-mix(in srgb, var(--dsw-alias-bg-overlay) 40%, transparent); display: flex; justify-content: flex-end; padding: 48px 12px 12px; box-sizing: border-box; }
.tl-drawer { width: 420px; max-width: 100%; height: 100%; background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 12px 40px color-mix(in srgb, var(--dsw-alias-bg-overlay) 40%, transparent); }
.tl-drawer-head { display: flex; align-items: center; padding: 12px 16px; border-bottom: 1px solid var(--dsw-alias-border-l1); gap: 8px; }
.tl-drawer-body { flex: 1; overflow: auto; padding: 16px; }
.tl-field { margin-bottom: 12px; }
.tl-field label { display: block; font-size: 12px; color: var(--dsw-alias-label-secondary); margin-bottom: 4px; }
.tl-field input, .tl-field select, .tl-field textarea { width: 100%; box-sizing: border-box; }
.tl-notice { padding: 8px 12px; border-radius: 6px; font-size: 12px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.tl-notice--error { color: var(--dsw-alias-state-error-primary); }
.tl-grid-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 12px; padding: 16px; }
.tl-card { background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; padding: 14px; }
.tl-card b { display: block; font-size: 22px; }
.tl-card span { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.tl-charts { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 12px; padding: 0 16px 16px; }
.tl-chart { background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; padding: 12px; }
.tl-chart h4 { margin: 0 0 8px; font-size: 13px; color: var(--dsw-alias-label-secondary); }
.tl-chart-box { width: 100%; height: 240px; }
.tl-pre { white-space: pre-wrap; word-break: break-all; background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 12px; font-size: 11px; max-height: 320px; overflow: auto; font-family: ui-monospace, monospace; }
.tl-hint { font-size: 12px; color: var(--dsw-alias-label-secondary); padding: 4px 12px; }
.tl-section { padding: 16px; }
.tl-section h3 { margin: 0 0 4px; font-size: 14px; }
.tl-checkbox { width: 16px; height: 16px; cursor: pointer; }
.tl-field input.tl-checkbox { width: 16px; height: 16px; flex: none; margin: 0; }
.tl-modal-overlay { position: fixed; inset: 0; z-index: 70; background: color-mix(in srgb, var(--dsw-alias-bg-overlay) 40%, transparent); display: flex; align-items: center; justify-content: center; padding: 20px; box-sizing: border-box; }
.tl-modal { width: min(980px, 100%); max-height: 92vh; background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; display: flex; flex-direction: column; box-shadow: 0 12px 40px color-mix(in srgb, var(--dsw-alias-bg-overlay) 40%, transparent); }
.tl-modal-head { display: flex; align-items: center; padding: 14px 18px; border-bottom: 1px solid var(--dsw-alias-border-l1); gap: 8px; }
.tl-modal-body { flex: 1; overflow: auto; padding: 16px 18px; }
.tl-modal-foot { display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding: 12px 18px; border-top: 1px solid var(--dsw-alias-border-l1); }
.tl-modal-foot .tl-btn:first-child { margin-right: auto; }
.tl-log-list { border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; max-height: 62vh; overflow: auto; background: var(--dsw-alias-bg-base); font-family: ui-monospace, monospace; font-size: 11px; }
.tl-log-line { padding: 4px 8px; border-bottom: 1px solid var(--dsw-alias-border-l1); white-space: pre-wrap; word-break: break-all; line-height: 1.5; }
.tl-log-line:last-child { border-bottom: none; }
.tl-log-line--warn { color: var(--dsw-alias-state-warn-primary); }
.tl-log-line--error { color: var(--dsw-alias-state-error-primary); }
.tl-log-meta { color: var(--dsw-alias-label-secondary); }
.tl-log-meta-block { margin: 2px 0 0; white-space: pre-wrap; word-break: break-all; }
.tl-import-steps { display: flex; gap: 4px; align-items: center; flex-wrap: wrap; }
.tl-import-step { display: inline-flex; gap: 5px; align-items: center; font-size: 12px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.tl-import-step b { width: 20px; height: 20px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; background: var(--dsw-alias-bg-layer-2); font-size: 11px; font-weight: 600; }
.tl-import-step--active { color: var(--dsw-alias-label-primary); }
.tl-import-step--active b, .tl-import-step--done b { background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-label-primary-foreground); }
.tl-import-map { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 16px; max-height: 50vh; overflow: auto; }
.tl-import-map-row { display: flex; flex-direction: column; gap: 4px; }
.tl-import-map-label { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.tl-import-summary { display: flex; gap: 16px; align-items: center; font-size: 12px; margin-bottom: 12px; flex-wrap: wrap; }
.tl-import-table-wrap { overflow: auto; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; max-height: 56vh; }
table.tl-import-table { border-collapse: separate; border-spacing: 0; font-size: 12px; width: max-content; min-width: 100%; }
.tl-import-table th { position: sticky; top: 0; z-index: 3; background: var(--dsw-alias-bg-layer-2); padding: 6px 8px; text-align: left; color: var(--dsw-alias-label-secondary); font-weight: 600; white-space: nowrap; border-bottom: 1px solid var(--dsw-alias-border-l2); }
.tl-import-table td { padding: 5px 8px; border-bottom: 1px solid var(--dsw-alias-border-l1); white-space: nowrap; max-width: 260px; overflow: hidden; text-overflow: ellipsis; }
.tl-import-table .--sticky { position: sticky; left: 0; z-index: 2; background: var(--dsw-alias-bg-base); }
.tl-import-table th.--sticky { z-index: 4; background: var(--dsw-alias-bg-layer-2); }
.tl-import-row--error td { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 6%, transparent); }
.tl-import-row--error td.--sticky { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, var(--dsw-alias-bg-base)); }
.tl-check-result { color: var(--dsw-alias-state-error-primary); white-space: normal; word-break: break-all; min-width: 180px; }
.tl-error { padding: 24px; max-width: 860px; margin: 16px auto; background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-state-error-primary); border-radius: 10px; }
.tl-error-title { font-size: 15px; font-weight: 600; color: var(--dsw-alias-state-error-primary); margin-bottom: 8px; }
.tl-error p { font-size: 13px; color: var(--dsw-alias-label-primary); margin: 0 0 12px; word-break: break-all; }
.tl-error-actions { display: flex; gap: 8px; margin-top: 12px; flex-wrap: wrap; }
.tl-viewport { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.tl-viewport > .tl-root { height: auto; flex: 1; min-height: 0; }
.tl-chat {
  flex: 0 0 auto; height: var(--tl-chat-height, clamp(260px, 34vh, 360px)); max-height: calc(100% - 120px);
  display: flex; flex-direction: column; min-height: 0;
  background: var(--dsw-alias-bg-base);
}
.tl-chat--collapsed { height: 38px; }
.tl-chat-resizer {
  flex: none; height: 6px; cursor: row-resize; touch-action: none;
  display: flex; align-items: center; justify-content: center;
}
.tl-chat-resizer::after {
  content: ''; width: 36px; height: 3px; border-radius: 999px;
  background: var(--dsw-alias-border-l2); opacity: .75;
  transition: background-color .12s ease, opacity .12s ease;
}
.tl-chat-resizer:hover::after,
.tl-chat-resizer:focus-visible::after,
.tl-chat-resizer--active::after { opacity: 1; background: var(--dsw-alias-brand-primary); }
.tl-chat-resizer:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-brand-primary)); outline-offset: -2px;
}
.tl-chat-head {
  display: flex; align-items: center; gap: 8px; padding: 4px 16px;
  border-bottom: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-base);
}
.tl-chat-title { font-size: 13px; line-height: 20px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.tl-chat-badge {
  padding: 1px 6px; border-radius: 999px; background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 16px;
}
.tl-chat-head .tl-btn {
  height: 28px; padding: 0 8px; border: none; border-radius: var(--dsw-radius-sm);
  background: transparent; color: var(--dsw-alias-label-secondary); font-size: 13px;
}
.tl-chat-head .tl-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.tl-chat-body {
  flex: 1; min-height: 0; overflow: auto; padding: 12px 16px; display: flex; flex-direction: column; gap: 12px;
  font-size: var(--dsh-content-font-size, 14px); line-height: calc(24px + var(--dsh-content-font-delta, 0px));
}
.tl-chat-body .tl-notice {
  padding: 4px 8px; border-radius: var(--dsw-radius-md); background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; cursor: pointer; word-break: break-word;
}
.tl-chat-body .tl-notice--error {
  background: var(--dsw-alias-interactive-bg-hover-danger, color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent));
  color: var(--dsw-alias-state-error-primary);
}
.tl-chat-empty { padding: 12px 0; font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-tertiary); }
.tl-chat-hint {
  display: flex; align-items: center; gap: 8px; padding: 4px 8px; border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px;
}
.tl-chat-hint .tl-btn {
  margin-left: auto; height: 22px; padding: 0 6px; border: none; border-radius: var(--dsw-radius-sm);
  background: transparent; color: inherit; font-size: 12px;
}
.tl-chat-hint .tl-btn:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); }
.tl-msg {
  min-width: 0; font-size: var(--dsh-content-font-size, 14px);
  line-height: calc(24px + var(--dsh-content-font-delta, 0px)); word-break: break-word;
}
.tl-chat-user-turn { align-self: flex-end; display: flex; flex-direction: column; align-items: flex-end; gap: 4px; max-width: 82%; min-width: 0; }
.tl-msg--user {
  max-width: 100%; padding: 10px 16px; border-radius: var(--dsw-radius-xl);
  background: var(--dsw-specific-bubble); color: var(--dsw-alias-label-primary);
  line-height: calc(22px + var(--dsh-content-font-delta, 0px)); white-space: pre-wrap;
}
.tl-msg--assistant { align-self: stretch; max-width: 100%; padding: 0; background: transparent; color: var(--dsw-alias-label-primary); }
.tl-msg--system {
  align-self: center; max-width: 90%; padding: 2px 8px; font-size: 12px; line-height: 18px;
  color: var(--dsw-alias-label-tertiary); text-align: center;
}
.tl-msg--error { color: var(--dsw-alias-state-error-primary); }
.tl-chat-running {
  display: flex; align-items: center; gap: 8px; min-height: 24px;
  color: var(--dsw-alias-state-business-primary); font-size: 13px; line-height: 20px;
}
.tl-chat-spinner {
  flex: none; width: 14px; height: 14px; border: 1.5px solid currentColor; border-right-color: transparent;
  border-radius: 50%; animation: tl-chat-spin 700ms linear infinite;
}
@keyframes tl-chat-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) {
  .tl-chat-spinner, .tl-model-spinner { animation-duration: 2400ms; }
}
.tl-approval {
  overflow: hidden; display: flex; flex-direction: column; width: 100%; box-sizing: border-box;
  border: 1px solid var(--dsw-alias-state-warn-secondary); border-radius: var(--dsw-radius-xl);
  background: var(--dsw-specific-input-major); box-shadow: var(--dsw-shadow-lv2);
}
.tl-approval-strip {
  display: flex; align-items: center; gap: 8px; padding: 10px 16px;
  background: var(--dsw-alias-state-warn-tertiary); color: var(--dsw-alias-state-warn-primary);
  font-size: 13px; line-height: 18px;
}
.tl-approval-dot { flex: none; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.tl-approval-body { display: flex; flex-direction: column; gap: 6px; padding: 12px 16px 0; min-width: 0; }
.tl-approval-title { font-size: 15px; line-height: 24px; font-weight: 500; color: var(--dsw-alias-label-primary); }
.tl-approval-reason {
  color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 20px;
  white-space: pre-wrap; word-break: break-word;
}
.tl-approval-actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding: 14px 0; }
.tl-composer {
  position: relative; flex: 0 0 auto; display: flex; flex-direction: column; gap: 8px; padding: 0 16px 12px;
  min-width: 0;
}
.tl-composer-card {
  box-sizing: border-box; position: relative; display: flex; flex-direction: column; gap: 12px;
  width: 100%; min-width: 0; padding-top: 8px; border: 0;
  --dsw-elevation-stroke-color: var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-panel); background: var(--dsw-specific-input-major);
  box-shadow: var(--dsw-elevation-soft);
  font-size: var(--dsh-content-font-size, 14px); line-height: calc(24px + var(--dsh-content-font-delta, 0px));
}
.tl-composer-input {
  box-sizing: border-box; display: block; width: 100%; min-height: 36px; max-height: 140px; margin: 0;
  padding: 4px 8px 0 14px; border: none; outline: none; resize: none; background: transparent;
  color: var(--dsw-alias-label-primary); caret-color: var(--dsw-alias-state-business-primary);
  font-family: var(--dsw-font-family); font-size: inherit; line-height: inherit;
  white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere; overflow-y: auto;
}
.tl-composer-input::placeholder { color: var(--dsw-alias-label-caption); }
.tl-composer-input:disabled { opacity: .6; cursor: not-allowed; }
.tl-composer-row {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px;
  min-width: 0; padding: 4px 8px 8px; container-type: inline-size;
}
.tl-composer-tools { display: flex; align-items: center; gap: 8px; min-width: 0; }
.tl-composer-trailing { display: flex; align-items: center; gap: 4px; flex: none; min-width: 0; }
.tl-composer-icon-btn {
  display: grid; place-items: center; flex: none; width: 32px; height: 32px; padding: 0; border: none;
  border-radius: 999px; background: var(--dsw-specific-selector); color: var(--dsw-alias-label-primary); cursor: pointer;
}
.tl-composer-icon-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover-solid); }
.tl-composer-icon-btn:disabled { opacity: .5; cursor: default; }
.tl-composer-chip {
  display: inline-flex; align-items: center; gap: 4px; height: 28px; padding: 0 8px; border: none;
  border-radius: var(--dsw-radius-sm); background: transparent; color: var(--dsw-alias-label-secondary);
  font-family: inherit; font-size: 13px; line-height: 20px; font-weight: 500; white-space: nowrap; cursor: pointer;
}
.tl-composer-chip:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.tl-composer-chip:disabled { opacity: .5; cursor: default; }
.tl-composer-chip--recording {
  color: var(--dsw-alias-state-error-primary);
  background: var(--dsw-alias-interactive-bg-hover-danger, color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent));
}
.tl-composer-send {
  display: grid; place-items: center; flex: none; width: 32px; height: 32px; padding: 0; border: none;
  border-radius: 999px; background: var(--dsw-alias-button-info-fill); color: var(--dsw-alias-label-on-color);
  cursor: pointer; transition: background-color 100ms ease;
}
.tl-composer-send:hover:not(:disabled) { background: var(--dsw-alias-button-info-hover); }
.tl-composer-send:disabled { opacity: .4; cursor: default; }
.tl-model { position: relative; display: flex; align-items: center; min-width: 0; }
.tl-model-trigger {
  display: flex; align-items: center; gap: 4px; min-width: 0; max-width: 240px; height: 28px;
  padding: 0 4px 0 8px; border: none; border-radius: var(--dsw-radius-sm); outline: none;
  background: transparent; color: var(--dsw-alias-label-secondary);
  font-family: inherit; font-size: 13px; line-height: 20px; font-weight: 400; cursor: pointer;
}
.tl-model-trigger:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.tl-model-trigger:focus-visible:not([data-selection-focus]) {
  box-shadow: 0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
}
.tl-model-trigger:disabled { color: var(--dsw-alias-label-dimmed, var(--dsw-alias-label-tertiary)); cursor: default; }
.tl-model-trigger-icon { display: none; flex: none; }
.tl-model-trigger-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tl-model-trigger-effort {
  flex-shrink: 1000; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--dsw-alias-label-caption);
}
@container (max-width: 520px) {
  .tl-model-trigger-label, .tl-model-trigger-effort { display: none; }
  .tl-model-trigger-icon { display: block; }
}
.tl-model-chevron { flex: none; color: var(--dsw-alias-label-caption); transition: transform 120ms ease; }
.tl-model-chevron--open { transform: rotate(180deg); }
.tl-model-spinner {
  flex: none; width: 12px; height: 12px; border: 1.5px solid currentColor; border-right-color: transparent;
  border-radius: 50%; animation: tl-chat-spin 700ms linear infinite;
}
.tl-model-menu {
  box-sizing: border-box; position: absolute; right: 0; bottom: calc(100% + 8px); z-index: 60;
  display: flex; flex-direction: column; width: min(320px, calc(100vw - 48px)); min-width: 240px;
  max-height: min(340px, calc(100vh - 180px)); overflow: hidden; padding: 4px;
  border: 0; --dsw-elevation-stroke-color: var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-lg); background: var(--dsw-menu-surface-fill);
  box-shadow: var(--dsw-elevation-prominent); color: var(--dsw-alias-label-primary);
  font-size: 13px; line-height: 20px;
}
.tl-model-menu--root { width: min(260px, calc(100vw - 48px)); min-width: 220px; }
.tl-model-error, .tl-model-warning {
  display: flex; align-items: flex-start; justify-content: space-between; gap: 6px;
  margin-bottom: 3px; padding: 6px 7px; border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-interactive-bg-hover-danger, color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent));
  color: var(--dsw-alias-state-error-primary); font-size: 11px; line-height: 16px;
}
.tl-model-warning {
  background: var(--dsw-alias-bg-module-platform, var(--dsw-alias-bg-layer-2));
  color: var(--dsw-alias-state-warn-label, var(--dsw-alias-state-warn-primary));
}
.tl-model-retry {
  flex: none; padding: 0; border: none; background: transparent; color: inherit;
  font: inherit; font-weight: 600; cursor: pointer;
}
.tl-model-status { padding: 8px; color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px; }
.tl-model-search-row { position: relative; flex: none; margin: 2px 0 3px; }
.tl-model-search {
  box-sizing: border-box; width: 100%; height: 30px; padding: 5px 30px 5px 7px; border: 0;
  border-radius: var(--dsw-radius-md); outline: none; background: transparent;
  color: var(--dsw-alias-label-primary); font-family: inherit; font-size: 12px; line-height: normal;
}
.tl-model-search::placeholder { color: var(--dsw-alias-label-caption); }
.tl-model-search:focus-visible { background: var(--dsw-alias-interactive-bg-hover); }
.tl-model-search-clear {
  position: absolute; top: 50%; right: 4px; transform: translateY(-50%);
  display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px;
  padding: 0; border: none; border-radius: 50%; background: transparent;
  color: var(--dsw-alias-label-secondary); cursor: pointer;
}
.tl-model-search-clear:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.tl-model-groups:not([hidden]) { min-height: 0; overflow-x: hidden; overflow-y: auto; }
.tl-model-group + .tl-model-group { margin-top: 3px; }
.tl-model-group-title {
  padding: 4px 8px 2px; color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 16px;
}
.tl-model-option, .tl-model-cell {
  box-sizing: border-box; display: flex; align-items: center; gap: 6px; width: 100%;
  border: none; border-radius: var(--dsw-radius-md); outline: none; background: transparent;
  color: inherit; font-family: inherit; text-align: left; cursor: pointer;
}
.tl-model-option { min-height: 34px; padding: 5px 7px; font-size: 13px; line-height: 18px; }
.tl-model-cell { height: 34px; padding: 0 8px; font-size: 13px; line-height: 20px; }
.tl-model-option:hover:not(:disabled), .tl-model-option:focus-visible, .tl-model-option--active,
.tl-model-cell:hover, .tl-model-cell:focus-visible { background: var(--dsw-alias-interactive-bg-hover); }
.tl-model-option:disabled { color: var(--dsw-alias-label-dimmed, var(--dsw-alias-label-tertiary)); cursor: default; }
.tl-model-option-copy { display: flex; flex: 1; align-items: center; gap: 4px; min-width: 0; }
.tl-model-option-name {
  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: 13px; line-height: 18px; font-weight: 400;
}
.tl-model-option-badge {
  flex: none; padding: 0 4px; border-radius: var(--dsw-radius-xs);
  background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-secondary);
  font-size: 10px; line-height: 16px;
}
.tl-model-option-check { display: grid; place-items: center; flex: 0 0 14px; color: var(--dsw-alias-label-primary); }
.tl-model-cell-label { flex: 0 0 auto; white-space: nowrap; }
.tl-model-cell-value {
  flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  text-align: right; color: var(--dsw-alias-label-tertiary);
}
.tl-model-cell-chevron { flex: none; color: var(--dsw-alias-label-caption); }
.tl-chat-files { display: flex; gap: 6px; overflow-x: auto; padding: 2px 10px 0; margin-bottom: -6px; }
.tl-file-chip {
  display: flex; align-items: center; gap: 6px; flex: 0 0 auto; max-width: 260px;
  padding: 4px 8px; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-lg);
  background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-secondary);
  font-size: 12px; line-height: 18px;
}
.tl-file-chip--error { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
.tl-file-name { max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-primary); }
.tl-file-meta { flex: 0 0 auto; }
.tl-chat--dragging { outline: 2px dashed var(--dsw-alias-brand-primary); outline-offset: -4px; }
.tl-skill-menu {
  position: absolute; left: 16px; right: 16px; bottom: calc(100% - 4px); z-index: 50;
  max-height: 220px; overflow-y: auto; padding: 4px;
  border: 0; --dsw-elevation-stroke-color: var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-lg); background: var(--dsw-menu-surface-fill);
  box-shadow: var(--dsw-elevation-prominent);
}
.tl-skill-item {
  display: flex; align-items: center; gap: 8px; width: 100%; min-height: 34px; padding: 5px 7px;
  border: none; border-radius: var(--dsw-radius-md); background: transparent;
  color: var(--dsw-alias-label-primary); font-family: inherit; font-size: 13px; line-height: 18px;
  text-align: left; cursor: pointer;
}
.tl-skill-item--active, .tl-skill-item:hover { background: var(--dsw-alias-interactive-bg-hover); }
.tl-skill-name { flex: 0 0 auto; color: var(--dsw-alias-label-primary); }
.tl-skill-desc {
  flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px;
}
.tl-skill-badge {
  flex: 0 0 auto; padding: 0 4px; border-radius: var(--dsw-radius-xs);
  background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-secondary);
  font-size: 10px; line-height: 16px;
}
.tl-skill-empty { padding: 8px; color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px; }
.tl-file-action {
  height: 20px; padding: 0 4px; border: none; border-radius: var(--dsw-radius-sm);
  background: transparent; color: inherit; font-family: inherit; font-size: 12px; cursor: pointer;
}
.tl-file-action:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover-solid); }
.tl-btn--recording { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
.tl-btn--danger { background: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-label-primary-foreground); border-color: transparent; }
.tl-btn--danger:not(:disabled):hover { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 85%, var(--dsw-alias-bg-overlay)); }
.tl-msg-files { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 4px; }
.tl-msg-file {
  max-width: 100%; padding: 1px 6px; border-radius: var(--dsw-radius-sm); border: 0.5px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-secondary);
  font-size: 11px; line-height: 16px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.tl-md { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.tl-md-paragraph, .tl-md-heading, .tl-md-list, .tl-md-quote, .tl-md-code, .tl-md-table-wrap, .tl-md-hr { margin: 0; }
.tl-md-heading { font-weight: 600; line-height: 1.4; color: var(--dsw-alias-label-primary); }
.tl-md-heading--1 { font-size: 1.35em; }
.tl-md-heading--2 { font-size: 1.25em; }
.tl-md-heading--3 { font-size: 1.15em; }
.tl-md-heading--4, .tl-md-heading--5, .tl-md-heading--6 { font-size: 1.05em; }
.tl-md-list { padding-left: 20px; display: flex; flex-direction: column; gap: 4px; }
.tl-md-inline-code {
  padding: 1px 4px; border-radius: var(--dsw-radius-xs); background: var(--dsw-alias-interactive-bg-hover);
  font-family: var(--ds-font-family-code); font-size: 0.92em;
}
.tl-md-code {
  overflow-x: auto; padding: 10px 12px; border-radius: var(--dsw-radius-lg);
  background: var(--dsw-alias-markdown-code-block); font-family: var(--ds-font-family-code);
  font-size: 12px; line-height: 18px;
}
.tl-md-code code { white-space: pre; }
.tl-md-code-lang {
  display: block; margin-bottom: 6px; color: var(--dsw-alias-label-tertiary);
  font-size: 10px; line-height: 14px; text-transform: uppercase; letter-spacing: .04em;
}
.tl-md-quote {
  padding: 2px 0 2px 10px; border-left: 2px solid var(--dsw-alias-border-l2);
  color: var(--dsw-alias-label-secondary); display: flex; flex-direction: column; gap: 8px;
}
.tl-md-hr { width: 100%; border: none; border-top: 1px solid var(--dsw-alias-border-l1); }
.tl-md-link { color: var(--dsw-alias-state-business-primary); text-decoration: none; }
.tl-md-link:hover { text-decoration: underline; }
.tl-md-table-wrap { overflow-x: auto; }
.tl-md-table { border-collapse: collapse; width: auto; max-width: 100%; font-size: 13px; line-height: 20px; }
.tl-md-table th, .tl-md-table td {
  padding: 6px 10px; border: 0.5px solid var(--dsw-alias-border-l1);
  text-align: left; vertical-align: top; white-space: normal;
}
.tl-md-table th { background: var(--dsw-alias-bg-layer-2); font-weight: 600; }
.tl-plan-row { padding: 8px 0; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.tl-plan-row:last-child { border-bottom: none; }
.tl-plan-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; }
.tl-plan-badge { padding: 1px 8px; border-radius: 10px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font-size: 11px; }
.tl-plan-target { font-weight: 600; }
.tl-plan-change { margin-top: 4px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.tl-plan-issue { margin-top: 4px; font-size: 12px; color: var(--dsw-alias-state-error-primary); }
.tl-filter-panel {
  display: flex; flex-direction: column; margin: 8px 12px; overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-1);
}
.tl-filter-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 8px 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.tl-filter-title { font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.tl-filter-match { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.tl-filter-warn {
  margin: 8px 12px 0; padding: 6px 8px; border-radius: 6px; font-size: 12px;
  color: var(--dsw-alias-state-warn-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, transparent);
}
.tl-filter-body { display: flex; flex-direction: column; gap: 8px; padding: 8px 12px; max-height: 46vh; overflow: auto; }
.tl-filter-group {
  display: flex; flex-direction: column; gap: 8px; padding: 8px;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base);
}
.tl-filter-group--child { background: var(--dsw-alias-bg-layer-2); border-color: var(--dsw-alias-border-l2); }
.tl-filter-group-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.tl-filter-group-name { font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.tl-filter-logic { display: inline-flex; border: 1px solid var(--dsw-alias-border-l2); border-radius: 6px; overflow: hidden; }
.tl-filter-logic button {
  padding: 2px 10px; border: none; background: transparent; cursor: pointer;
  color: var(--dsw-alias-label-secondary); font-size: 12px;
}
.tl-filter-logic button + button { border-left: 1px solid var(--dsw-alias-border-l1); }
.tl-filter-logic button:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1); }
.tl-filter-logic .tl-filter-logic--active { background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-label-primary-foreground); }
.tl-filter-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.tl-filter-row .tl-select, .tl-filter-row .tl-input { max-width: 180px; }
.tl-filter-drag { cursor: grab; user-select: none; letter-spacing: -2px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.tl-filter-remove {
  padding: 0 4px; border: none; background: transparent; cursor: pointer;
  color: var(--dsw-alias-label-secondary); font-size: 14px;
}
.tl-filter-remove:hover { color: var(--dsw-alias-state-error-primary); }
.tl-filter-tags { display: flex; flex-wrap: wrap; gap: 4px 12px; }
.tl-filter-tags label { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--dsw-alias-label-primary); }
.tl-filter-empty { padding: 4px 0; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.tl-filter-foot { display: flex; gap: 6px; flex-wrap: wrap; }
.tl-filter-sep { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.tl-filter-novalue { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.tl-btn--active { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); }
.tl-filter-badge {
  display: inline-flex; align-items: center; justify-content: center;
  min-width: 16px; height: 16px; padding: 0 4px; margin-left: 4px;
  border-radius: 8px; background: var(--dsw-alias-brand-primary);
  color: var(--dsw-alias-label-primary-foreground); font-size: 10px;
}
.tl-settings-group { margin-bottom: 16px; }
.tl-settings-group:last-child { margin-bottom: 0; }
.tl-settings-title { font-size: 13px; font-weight: 600; margin-bottom: 8px; color: var(--dsw-alias-label-primary); }
.tl-settings-grid { display: flex; flex-wrap: wrap; gap: 12px 16px; }
.tl-settings-field { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.tl-range { width: 120px; accent-color: var(--dsw-alias-brand-primary); }
.tl-settings-value { min-width: 40px; color: var(--dsw-alias-label-primary); }
.tl-settings-modal { width: min(860px, 100%); }
.tl-settings-head { align-items: flex-start; }
.tl-settings-heading { font-size: 16px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.tl-settings-subtitle { margin-top: 3px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.tl-settings-body { display: flex; flex-direction: column; gap: 14px; }
.tl-settings-card {
  padding: 14px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px;
  background: var(--dsw-alias-bg-base);
}
.tl-settings-card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; margin-bottom: 12px; }
.tl-settings-card-head .tl-settings-title { margin-bottom: 2px; }
.tl-settings-desc { font-size: 11px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
.tl-settings-badge {
  flex: none; padding: 2px 8px; border-radius: 999px; white-space: nowrap;
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 11px;
}
.tl-settings-sliders { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.tl-settings-slider {
  display: flex; flex-direction: column; gap: 8px; padding: 10px 12px;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-1);
}
.tl-settings-slider-head {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  font-size: 12px; color: var(--dsw-alias-label-secondary);
}
.tl-settings-slider .tl-range { width: 100%; }
.tl-settings-slider .tl-settings-value {
  min-width: auto; padding: 1px 6px; border-radius: 4px;
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary);
  font-size: 11px; text-align: center; font-variant-numeric: tabular-nums;
}
.tl-settings-layout {
  display: grid; grid-template-columns: minmax(230px, 0.82fr) minmax(0, 1.18fr);
  gap: 14px; align-items: start;
}
.tl-settings-frozen {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 8px 10px; margin-bottom: 10px; border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px; background: var(--dsw-alias-bg-layer-1);
  font-size: 12px; color: var(--dsw-alias-label-secondary);
}
.tl-settings-frozen .tl-select { min-width: 64px; }
.tl-settings-cols {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 6px;
  max-height: 250px; overflow: auto; padding-right: 2px;
}
.tl-settings-col {
  display: flex; align-items: center; gap: 6px; min-width: 0; padding: 5px 8px;
  border: 1px solid transparent; border-radius: 6px; font-size: 12px;
  color: var(--dsw-alias-label-primary); cursor: pointer;
}
.tl-settings-col:hover { background: var(--dsw-alias-bg-layer-1); border-color: var(--dsw-alias-border-l1); }
.tl-settings-col--off { color: var(--dsw-alias-label-secondary); }
.tl-settings-col span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tl-settings-reset { flex: none; padding: 3px 9px; font-size: 11px; }
.tl-settings-order-hint { margin-bottom: 10px; font-size: 11px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
.tl-settings-type-add { display: flex; align-items: center; gap: 6px; margin-bottom: 10px; }
.tl-settings-code-input { width: 68px; flex: none; text-transform: uppercase; }
.tl-settings-name-input { flex: 1; min-width: 0; }
.tl-settings-error { margin-bottom: 10px; }
.tl-settings-type-list { display: flex; flex-direction: column; gap: 4px; max-height: 250px; overflow: auto; padding-right: 2px; }
.tl-settings-type-row {
  display: flex; align-items: center; gap: 6px; min-height: 34px; padding: 4px 8px;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px;
  background: var(--dsw-alias-bg-layer-1); font-size: 12px;
}
.tl-settings-type-row--editing {
  border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-layer-2);
}
.tl-settings-order {
  flex: none; display: inline-flex; align-items: center; justify-content: center;
  width: 18px; height: 18px; border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary);
  font-size: 10px; font-variant-numeric: tabular-nums;
}
.tl-settings-type-code {
  flex: none; padding: 1px 6px; border-radius: 4px;
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent);
  color: var(--dsw-alias-brand-primary); font-size: 11px; font-weight: 600; letter-spacing: .3px;
}
.tl-settings-type-name {
  flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--dsw-alias-label-primary);
}
.tl-settings-row-actions { flex: none; display: inline-flex; align-items: center; gap: 4px; }
.tl-icon-btn {
  display: inline-flex; align-items: center; justify-content: center;
  width: 24px; height: 24px; padding: 0; border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 5px; background: transparent; color: var(--dsw-alias-label-secondary);
  cursor: pointer; font-size: 12px; transition: background-color .12s ease, color .12s ease;
}
.tl-icon-btn:hover:not(:disabled) { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); }
.tl-icon-btn:disabled { opacity: .35; cursor: not-allowed; }
.tl-settings-action { padding: 2px 7px; font-size: 11px; }
.tl-settings-empty { padding: 16px 8px; text-align: center; font-size: 12px; color: var(--dsw-alias-label-secondary); }
@media (max-width: 720px) {
  .tl-settings-layout { grid-template-columns: 1fr; }
  .tl-settings-sliders { grid-template-columns: 1fr; }
  .tl-topbar-stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
.tl-cat-modal { width: min(820px, 100%); }
.tl-cat-add-row { display: flex; align-items: center; justify-content: flex-start; margin-bottom: 4px; }
.tl-cat-list { display: flex; flex-direction: column; gap: 6px; max-height: 52vh; overflow: auto; padding-right: 2px; }
.tl-cat-row {
  display: flex; align-items: center; gap: 6px; min-height: 36px; padding: 4px 8px;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px;
  background: var(--dsw-alias-bg-layer-1); font-size: 12px;
}
.tl-cat-row--hidden { opacity: .62; }
.tl-cat-visible { flex: none; display: inline-flex; align-items: center; }
.tl-cat-name-input { flex: 1; min-width: 0; }
.tl-cat-tag {
  flex: none; padding: 1px 6px; border-radius: 999px; white-space: nowrap;
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 10px;
}
.tl-cat-tag--custom {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent);
  color: var(--dsw-alias-brand-primary);
}
.tl-cat-actions { flex: none; display: inline-flex; align-items: center; gap: 4px; }
.tl-cat-editor { display: flex; flex-direction: column; gap: 8px; }
.tl-cat-name-field { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.tl-cat-name-field .tl-input { flex: 1; min-width: 0; }
.tl-cat-hint { font-size: 11px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
.tl-cat-error { margin-bottom: 0; }
.tl-cat-editor .tl-filter-panel { margin: 0; }
.tl-reminder-scroll { flex: 1; overflow: auto; }
.tl-reminder-section { border-bottom: 1px solid var(--dsw-alias-border-l1); }
.tl-xwrap { position: relative; min-width: 0; }
.tl-xwrap--fill { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.tl-xwrap--fill > .tl-table-wrap { flex: 1; min-height: 0; }
.tl-xscroll-h { overflow-x: auto; overflow-y: hidden; scrollbar-width: none; -ms-overflow-style: none; }
.tl-xscroll-h::-webkit-scrollbar { display: none; width: 0; height: 0; }
.tl-xscroll-v { overflow: auto; }
.tl-xscroll-v::-webkit-scrollbar { width: 10px; height: 10px; }
.tl-xscroll-v::-webkit-scrollbar:horizontal { display: none; width: 0; height: 0; }
.tl-xscroll-v::-webkit-scrollbar-track { background: var(--dsw-alias-bg-layer-1); }
.tl-xscroll-v::-webkit-scrollbar-thumb { background: var(--dsw-alias-border-l2); border-radius: 5px; border: 2px solid var(--dsw-alias-bg-layer-1); }
.tl-xscroll-v::-webkit-scrollbar-thumb:hover { background: var(--dsw-alias-label-secondary); }
.tl-xbar {
  width: min(180px, 32%); height: 6px; margin: 2px 12px 5px auto;
  position: relative; border-radius: 999px; cursor: pointer; touch-action: none; flex: none;
  background: color-mix(in srgb, var(--dsw-alias-label-secondary) 3%, transparent);
}
.tl-xthumb {
  position: absolute; top: 0; bottom: 0; border-radius: 999px; cursor: grab; touch-action: none;
  background: color-mix(in srgb, var(--dsw-alias-label-secondary) 10%, transparent);
  transition: background-color .12s ease;
}
.tl-xthumb:hover, .tl-xthumb:active {
  background: color-mix(in srgb, var(--dsw-alias-label-secondary) 18%, transparent);
}
.tl-reminder-title {
  display: flex; align-items: baseline; gap: 8px;
  padding: 10px 12px 6px; font-size: 13px; font-weight: 600;
  margin: 0; color: var(--dsw-alias-label-primary);
}
.tl-reminder-title--delayed { color: var(--dsw-alias-state-error-primary); }
.tl-reminder-count { font-size: 12px; font-weight: 400; color: var(--dsw-alias-label-secondary); }
.tl-reminder-bar { flex: none; display: flex; flex-direction: column; gap: 6px; padding: 8px 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-base); }
.tl-reminder-bar-row { display: flex; align-items: center; gap: 12px; flex-wrap: nowrap; overflow-x: auto; white-space: nowrap; }
.tl-reminder-bar-row--stats { gap: 18px; }
.tl-reminder-stat { display: inline-flex; align-items: baseline; gap: 6px; flex: none; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.tl-reminder-stat-value { font-size: 16px; line-height: 1; font-weight: 600; color: var(--dsw-alias-label-primary); font-variant-numeric: tabular-nums; }
.tl-reminder-stat-value--danger { color: var(--dsw-alias-state-error-primary); }
.tl-reminder-date-block { flex: none; margin-left: auto; margin-right: 8px; display: flex; flex-direction: column; align-items: flex-end; gap: 6px; }
.tl-reminder-date { font-size: 12px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; white-space: nowrap; }
.tl-reminder-auth { flex: none; display: inline-flex; align-items: center; gap: 8px; margin-left: 4px; padding-left: 12px;
  border-left: 1px solid var(--dsw-alias-border-l1); font-size: 12px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.tl-reminder-auth-user { display: inline-flex; flex-direction: column; align-items: flex-start; line-height: 1.15; color: var(--dsw-alias-label-primary); font-weight: 600; }
.tl-reminder-auth-role { font-size: 10px; font-weight: 400; color: var(--dsw-alias-label-secondary); }
.tl-reminder-week { display: flex; gap: 4px; }
.tl-reminder-day { flex: none; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1px; width: 32px; padding: 3px 0; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; background: var(--dsw-alias-bg-layer-1); box-sizing: border-box; }
.tl-reminder-day-label { font-size: 10px; line-height: 1.2; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.tl-reminder-day-num { font-size: 12px; line-height: 1.2; font-weight: 600; color: var(--dsw-alias-label-primary); font-variant-numeric: tabular-nums; }
.tl-reminder-day--today { border-color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, transparent); }
.tl-reminder-day--today .tl-reminder-day-label,
.tl-reminder-day--today .tl-reminder-day-num { color: var(--dsw-alias-brand-primary); }
.tl-reminder-group { display: inline-flex; align-items: center; gap: 6px; flex: none; }
.tl-reminder-group-title { font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.tl-reminder-check { display: inline-flex; align-items: center; justify-content: center; flex: none; padding: 3px 8px; border: 1px solid transparent; border-radius: 999px; font-size: 12px; line-height: 1.4; cursor: pointer; background: var(--dsw-alias-bg-layer-1); transition: background-color .12s ease, border-color .12s ease; }
.tl-reminder-check--pending { color: var(--dsw-alias-state-warn-primary); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent); border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 32%, transparent); }
.tl-reminder-check--done { color: var(--dsw-alias-state-success-primary); background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent); border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 32%, transparent); }
.tl-topbar-card { padding: 10px 12px; }
.tl-topbar-head { margin-bottom: 8px; }
.tl-topbar-actions { flex: none; display: inline-flex; align-items: center; gap: 6px; }
.tl-topbar-saved { font-size: 11px; color: var(--dsw-alias-state-success-primary); }
.tl-topbar-block { display: flex; flex-direction: column; gap: 4px; }
.tl-topbar-block + .tl-topbar-block { margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--dsw-alias-border-l1); }
.tl-topbar-block-head { align-items: flex-start; margin-bottom: 2px; }
.tl-topbar-stat-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 2px 6px; }
.tl-topbar-stat-chip { display: flex; align-items: center; gap: 4px; min-width: 0; min-height: 26px; padding: 1px 6px; box-sizing: border-box; border: 1px solid transparent; border-radius: 6px; }
.tl-topbar-stat-chip--on { border-color: var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); }
.tl-topbar-stat-label { flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--dsw-alias-label-primary); cursor: pointer; }
.tl-topbar-stat-label.tl-settings-col--off { color: var(--dsw-alias-label-secondary); }
.tl-topbar-stat-label span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tl-topbar-order-actions { flex: none; display: inline-flex; align-items: center; gap: 2px; }
.tl-topbar-order-actions .tl-icon-btn { width: 20px; height: 20px; font-size: 11px; }
.tl-topbar-groups { display: flex; flex-direction: column; gap: 4px; }
.tl-topbar-group { display: flex; flex-direction: column; gap: 4px; padding: 3px 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px; background: var(--dsw-alias-bg-layer-1); }
.tl-topbar-group--open { gap: 6px; padding-bottom: 6px; }
.tl-topbar-group-head { display: flex; align-items: center; gap: 5px; }
.tl-topbar-toggle { flex: none; width: 22px; height: 22px; font-size: 11px; }
.tl-topbar-title-input { flex: 1; min-width: 0; }
.tl-topbar-group .tl-input, .tl-topbar-group .tl-select { height: 26px; padding: 2px 6px; box-sizing: border-box; font-size: 12px; }
.tl-topbar-counter { flex: none; min-width: 34px; text-align: right; font-size: 11px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
.tl-topbar-count { flex: none; padding: 1px 6px; border-radius: 999px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 11px; white-space: nowrap; }
.tl-topbar-buttons { display: flex; flex-direction: column; gap: 4px; }
.tl-topbar-btn-row { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.tl-topbar-text-input { flex: 1; min-width: 80px; }
.tl-topbar-cycle-select { flex: none; min-width: 72px; }
.tl-topbar-add-button { align-self: flex-start; }
`;

export function injectStyles(): void {
  if (typeof document === 'undefined') return;
  const style = document.createElement('style');
  style.setAttribute('data-ccteamtask', 'styles');
  style.textContent = CSS;
  document.head.appendChild(style);
}

export function removeStyles(): void {
  if (typeof document === 'undefined') return;
  document.querySelectorAll('style[data-ccteamtask="styles"]').forEach(n => n.remove());
}
