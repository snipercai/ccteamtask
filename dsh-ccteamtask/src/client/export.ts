import type { TaskRecord } from './types';
import { FIELD_ORDER } from './import';

/** CSV 转义。 */
function csvCell(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/** 17 个持久化字段导出 CSV（带 BOM，Excel 可直接打开）。 */
export function toCsv(rows: readonly TaskRecord[]): string {
  const header = FIELD_ORDER.join(',');
  const body = rows.map(r => FIELD_ORDER.map(f => csvCell(r[f])).join(','));
  return `\uFEFF${[header, ...body].join('\r\n')}`;
}

/** JSON 导出：仅 17 个持久化字段（含 workload/history），不含派生列，不引入 isDeleted。 */
export function toJson(rows: readonly TaskRecord[]): string {
  const clean = rows.map(r => {
    const o: Record<string, unknown> = {};
    for (const f of FIELD_ORDER) o[f] = r[f];
    return o;
  });
  return JSON.stringify(clean, null, 2);
}

/** 触发浏览器下载。 */
export function downloadBlob(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportCsv(rows: readonly TaskRecord[]): void {
  downloadBlob('ccteamtask.csv', toCsv(rows), 'text/csv;charset=utf-8');
}

export function exportJson(rows: readonly TaskRecord[]): void {
  downloadBlob('ccteamtask.json', toJson(rows), 'application/json;charset=utf-8');
}
