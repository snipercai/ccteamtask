/** 团队模块补充样式：全部引用 --dsw-alias-* 语义 token。 */
export const TEAM_CSS = `
.tm-page { display: flex; flex-direction: column; height: 100%; overflow: hidden; }
.tm-scroll { flex: 1; overflow: auto; padding: 0 12px 12px; }
.tm-banner { padding: 8px 12px; font-size: 12px; display: flex; gap: 10px; align-items: center; flex-wrap: wrap;
  background: var(--dsw-alias-bg-layer-2); border-bottom: 1px solid var(--dsw-alias-border-l1); }
.tm-banner--warn { color: var(--dsw-alias-warning-primary, var(--dsw-alias-label-primary)); }
.tm-header { display: flex; align-items: center; gap: 8px; padding: 8px 12px; flex-wrap: wrap; }
.tm-muted { color: var(--dsw-alias-label-secondary); font-size: 12px; }
.tm-pill { display: inline-block; padding: 1px 8px; border-radius: 10px; font-size: 11px; line-height: 1.6;
  border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); white-space: nowrap; }
.tm-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.tm-table th, .tm-table td { border-bottom: 1px solid var(--dsw-alias-border-l1); padding: 6px 8px; text-align: left; vertical-align: top; }
.tm-table th { background: var(--dsw-alias-bg-layer-1); position: sticky; top: 0; z-index: 1; font-weight: 600; }
.tm-cell-wrap { white-space: pre-wrap; word-break: break-word; max-width: 260px; }
.tm-row-actions { display: flex; gap: 4px; flex-wrap: wrap; }
.tm-modal-mask { position: fixed; inset: 0; z-index: 1000; display: flex; align-items: center; justify-content: center;
  padding: 24px; background: rgba(0, 0, 0, 0.35); }
.tm-login-card { width: 420px; max-width: 100%; padding: 20px; border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 10px; background: var(--dsw-alias-bg-layer-1); display: flex; flex-direction: column; gap: 12px; }
.tm-login-title { font-size: 16px; font-weight: 600; }
.tm-token { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; word-break: break-all;
  padding: 8px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 6px; background: var(--dsw-alias-bg-base); }
.tm-history-item { border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 8px; margin-bottom: 8px; }
.tm-history-head { font-size: 12px; font-weight: 600; margin-bottom: 6px; }
.tm-drawer-tabs { display: flex; gap: 6px; padding: 8px 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.tm-form { display: flex; flex-direction: column; gap: 10px; }
.tm-form-row { display: grid; grid-template-columns: 90px 1fr; gap: 8px; align-items: center; }
.tm-form-row--top { align-items: start; }
.tm-form-row label { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.tm-section-title { font-size: 13px; font-weight: 600; margin: 14px 0 6px; }
.tm-inline { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.tm-multiselect { position: relative; width: 100%; }
.tm-multiselect-control {
  display: flex; flex-wrap: wrap; align-items: center; gap: 4px;
  width: 100%; min-height: 32px; padding: 4px 8px; box-sizing: border-box;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: 6px;
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary);
  font-size: 12px; cursor: pointer; transition: border-color .12s ease, box-shadow .12s ease;
}
.tm-multiselect-control:hover { border-color: var(--dsw-alias-brand-primary); }
.tm-multiselect-control--open {
  border-color: var(--dsw-alias-brand-primary);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, transparent);
}
.tm-multiselect-placeholder { color: var(--dsw-alias-label-secondary); line-height: 20px; }
.tm-multiselect-chip {
  display: inline-flex; align-items: center; gap: 2px; max-width: 100%;
  padding: 1px 4px 1px 8px; border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 32%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent);
  color: var(--dsw-alias-label-primary); font-size: 12px; line-height: 18px;
}
.tm-multiselect-chip-del {
  display: inline-flex; align-items: center; justify-content: center;
  width: 16px; height: 16px; padding: 0; border: none; border-radius: 999px;
  background: transparent; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1; cursor: pointer;
}
.tm-multiselect-chip-del:hover { color: var(--dsw-alias-state-error-primary); background: var(--dsw-alias-bg-layer-2); }
.tm-multiselect-arrow { margin-left: auto; color: var(--dsw-alias-label-secondary); font-size: 10px; line-height: 1; }
.tm-multiselect-menu {
  position: absolute; left: 0; right: 0; top: 100%; z-index: 2; margin-top: 4px;
  max-height: 220px; overflow: auto; padding: 4px; box-sizing: border-box;
  display: flex; flex-direction: column; gap: 2px;
  background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px;
  box-shadow: 0 8px 28px color-mix(in srgb, var(--dsw-alias-bg-overlay) 35%, transparent);
}
.tl-field .tm-multiselect-option {
  display: flex; align-items: center; gap: 8px; margin: 0; padding: 5px 8px; border-radius: 6px;
  font-size: 12px; color: var(--dsw-alias-label-primary); cursor: pointer;
}
.tl-field .tm-multiselect-option:hover { background: var(--dsw-alias-bg-layer-2); }
.tl-field .tm-multiselect-option input[type="checkbox"] {
  width: 14px; height: 14px; margin: 0; flex: none; accent-color: var(--dsw-alias-brand-primary);
}
.tm-multiselect-empty { padding: 4px 8px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.tm-multiselect-backdrop { position: fixed; inset: 0; z-index: 1; }
`;
