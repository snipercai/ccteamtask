import { FIELD_ORDER } from './import';
import { tr } from './i18n';
import type { TaskRecord } from './types';

/** 参与历史记录的字段：除主键与历史本身外的全部持久化字段。 */
const TRACKED_FIELDS = FIELD_ORDER.filter(f => f !== 'id' && f !== 'history');

/** 单字段历史值最大展示长度（按 Unicode 码点）。 */
const VALUE_MAX_LENGTH = 12;

export interface HistoryChange {
  field: keyof TaskRecord;
  before: unknown;
  after: unknown;
}

function normalize(value: unknown): unknown {
  return value === null || value === undefined ? '' : value;
}

/** 计算修改前后实际变更的字段（按持久化字段顺序）。 */
export function diffTaskChanges(before: TaskRecord, after: Partial<TaskRecord>): HistoryChange[] {
  const changes: HistoryChange[] = [];
  for (const field of TRACKED_FIELDS) {
    if (!(field in after)) continue;
    const prev = normalize(before[field]);
    const next = normalize(after[field]);
    if (prev === next) continue;
    changes.push({ field, before: before[field], after: after[field] });
  }
  return changes;
}

function formatValue(field: keyof TaskRecord, value: unknown): string {
  const v = normalize(value);
  if (v === '') return tr('history.emptyValue');
  const text = field === 'status' ? tr(`status.${String(v)}`) : String(v);
  const chars = Array.from(text);
  return chars.length > VALUE_MAX_LENGTH ? `${chars.slice(0, VALUE_MAX_LENGTH).join('')}…` : text;
}

/** 本机时间 YYYY-MM-DD HH:mm。 */
function formatTime(at: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

/** 一条修改实例文案：时间 修改 字段：旧→新；字段：旧→新。 */
export function formatHistoryEntry(changes: readonly HistoryChange[], at: Date = new Date()): string {
  if (changes.length === 0) return '';
  const items = changes.map(c => `${tr(`columns.${c.field}`)}：${formatValue(c.field, c.before)}→${formatValue(c.field, c.after)}`);
  return `${formatTime(at)} ${tr('history.action')} ${items.join('；')}`;
}

/** 追加一条修改历史；无变更时原样返回。 */
export function appendTaskHistory(
  history: string | null | undefined,
  before: TaskRecord,
  after: Partial<TaskRecord>,
  at: Date = new Date(),
): string {
  const prev = history ?? '';
  const entry = formatHistoryEntry(diffTaskChanges(before, after), at);
  if (!entry) return prev;
  return prev ? `${prev}\n${entry}` : entry;
}

/** 历史拆分为非空行（按写入顺序，旧在前）。 */
export function taskHistoryLines(history: string | null | undefined): string[] {
  return (history ?? '').split('\n').map(line => line.trim()).filter(Boolean);
}

/** 最新一条历史（用于表格列展示）。 */
export function latestHistoryLine(history: string | null | undefined): string {
  const lines = taskHistoryLines(history);
  return lines.length ? lines[lines.length - 1] : '';
}
