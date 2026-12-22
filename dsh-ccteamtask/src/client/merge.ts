import { FIELD_ORDER } from './import';
import type { TaskRecord } from './types';

/** 冲突类型：字段冲突 / 本地改远端删 / 本地删远端改。 */
export type SyncConflictKind = 'field' | 'local-modified-remote-deleted' | 'local-deleted-remote-modified';

export interface SyncConflict {
  taskId: string;
  taskName: string;
  kind: SyncConflictKind;
  field?: keyof TaskRecord;
  local?: string;
  remote?: string;
}

export interface MergeStats {
  added: number;
  updated: number;
  deleted: number;
  conflicts: number;
}

export interface MergeResult {
  tasks: TaskRecord[];
  conflicts: SyncConflict[];
  stats: MergeStats;
}

/** 仅保留 16 个持久化字段。 */
export function toPlainTasks(rows: readonly TaskRecord[]): Array<Record<string, unknown>> {
  return rows.map(r => {
    const o: Record<string, unknown> = {};
    for (const f of FIELD_ORDER) o[f] = r[f];
    return o;
  });
}

/** 16 个持久化字段是否全等。 */
export function sameTask(a: TaskRecord, b: TaskRecord): boolean {
  for (const f of FIELD_ORDER) {
    if (a[f] !== b[f]) return false;
  }
  return true;
}

/** 任务集合指纹：按 id 排序后对 16 字段做 FNV-1a。 */
export function fingerprintTasks(rows: readonly TaskRecord[]): string {
  const sorted = rows.slice().sort((a, b) => a.id.localeCompare(b.id));
  const text = JSON.stringify(toPlainTasks(sorted));
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

function asMap(rows: readonly TaskRecord[]): Map<string, TaskRecord> {
  const m = new Map<string, TaskRecord>();
  for (const r of rows) m.set(r.id, r);
  return m;
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value);
}

interface FieldMergeResult {
  record: TaskRecord;
  conflicts: Array<{ field: keyof TaskRecord; local: string; remote: string }>;
}

/**
 * 字段级合并：
 * 1) 两端相同取该值；2) 仅一端相对基准变化取变化端；
 * 3) 两端都变且不同 → 冲突，取 lastUpdated 较新者，相同/缺失取远端。
 */
function mergeRecord(base: TaskRecord | undefined, local: TaskRecord, remote: TaskRecord): FieldMergeResult {
  const out: Record<string, unknown> = { ...(local as unknown as Record<string, unknown>) };
  const conflicts: FieldMergeResult['conflicts'] = [];
  for (const f of FIELD_ORDER) {
    const lv = local[f];
    const rv = remote[f];
    const bv = base?.[f];
    if (lv === rv) continue;
    if (base && lv === bv) {
      out[f] = rv;
      continue;
    }
    if (base && rv === bv) {
      out[f] = lv;
      continue;
    }
    const preferLocal = text(local.lastUpdated) > text(remote.lastUpdated);
    out[f] = preferLocal ? lv : rv;
    conflicts.push({ field: f, local: text(lv), remote: text(rv) });
  }
  return { record: out as unknown as TaskRecord, conflicts };
}

/**
 * 三向合并（输入均已按同步范围过滤）：
 * - 仅本地有：基准无 → 保留；基准有且本地未改 → 远端删除；本地改过 → 保留并记冲突。
 * - 仅远端有：基准无 → 保留；基准有且远端未改 → 本地删除；远端改过 → 保留并记冲突。
 * - 两端都有：任一未改取改过的一端；都改则字段级合并。
 */
export function mergeTasks(
  base: readonly TaskRecord[] | null,
  local: readonly TaskRecord[],
  remote: readonly TaskRecord[],
): MergeResult {
  const baseMap = asMap(base ?? []);
  const localMap = asMap(local);
  const remoteMap = asMap(remote);
  const ids = new Set<string>([...baseMap.keys(), ...localMap.keys(), ...remoteMap.keys()]);
  const out: TaskRecord[] = [];
  const conflicts: SyncConflict[] = [];

  for (const id of ids) {
    const b = baseMap.get(id);
    const l = localMap.get(id);
    const r = remoteMap.get(id);
    if (l && !r) {
      if (!b) {
        out.push(l);
      } else if (!sameTask(l, b)) {
        out.push(l);
        conflicts.push({ taskId: id, taskName: l.name, kind: 'local-modified-remote-deleted' });
      }
      continue;
    }
    if (!l && r) {
      if (!b) {
        out.push(r);
      } else if (!sameTask(r, b)) {
        out.push(r);
        conflicts.push({ taskId: id, taskName: r.name, kind: 'local-deleted-remote-modified' });
      }
      continue;
    }
    if (!l || !r) continue;

    if (!b) {
      const merged = mergeRecord(undefined, l, r);
      out.push(merged.record);
      for (const c of merged.conflicts) {
        conflicts.push({ taskId: id, taskName: merged.record.name, kind: 'field', ...c });
      }
      continue;
    }
    const localChanged = !sameTask(l, b);
    const remoteChanged = !sameTask(r, b);
    if (!localChanged && !remoteChanged) {
      out.push(l);
      continue;
    }
    if (localChanged && !remoteChanged) {
      out.push(l);
      continue;
    }
    if (!localChanged && remoteChanged) {
      out.push(r);
      continue;
    }
    if (sameTask(l, r)) {
      out.push(l);
      continue;
    }
    const merged = mergeRecord(b, l, r);
    out.push(merged.record);
    for (const c of merged.conflicts) {
      conflicts.push({ taskId: id, taskName: merged.record.name, kind: 'field', ...c });
    }
  }

  out.sort((a, b) => a.id.localeCompare(b.id));
  const outMap = asMap(out);
  let added = 0;
  let updated = 0;
  for (const r of out) {
    const l = localMap.get(r.id);
    if (!l) added++;
    else if (!sameTask(l, r)) updated++;
  }
  let deleted = 0;
  for (const id of localMap.keys()) {
    if (!outMap.has(id)) deleted++;
  }
  return { tasks: out, conflicts, stats: { added, updated, deleted, conflicts: conflicts.length } };
}
