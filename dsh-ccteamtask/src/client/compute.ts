import { isValidTaskTypeCode, taskTypeCode, TASK_STATUSES, type TaskDerived, type TaskRecord, type TaskStatus } from './types';

/** 解析 YYYY-MM-DD，非法返回 null。 */
export function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

/** 两个 YYYY-MM-DD 之间的整天数，to 减 from（正数表示 to 晚于 from）。 */
export function daysBetween(from: string, to: string): number {
  const a = parseDate(from);
  const b = parseDate(to);
  if (!a || !b) return 0;
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

/** 今天的 YYYY-MM-DD 字符串（仅用于入口初始化，业务函数显式接收 today）。 */
export function localToday(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** YYYYMMDD 字符串（用于 ID 生成）。 */
export function yyyyMMdd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

/**
 * 延期判定（显式接收 today，不内部 new Date）：
 * - 暂停 / 取消 → 否
 * - 已完成 → 缺 actualDate 或 plannedDate 为待补；actualDate > plannedDate 为是
 * - 其他 → 缺 plannedDate 为待补；today > plannedDate 为是
 */
export function computeDelay(record: TaskRecord, today: string): { isDelayed: '是' | '否' | '待补'; delayDays: number } {
  if (record.status === '暂停' || record.status === '取消') return { isDelayed: '否', delayDays: 0 };
  if (record.status === '已完成') {
    if (!record.actualDate || !record.plannedDate) return { isDelayed: '待补', delayDays: 0 };
    const days = daysBetween(record.plannedDate, record.actualDate);
    return days > 0 ? { isDelayed: '是', delayDays: days } : { isDelayed: '否', delayDays: 0 };
  }
  if (!record.plannedDate) return { isDelayed: '待补', delayDays: 0 };
  const days = daysBetween(record.plannedDate, today);
  return days > 0 ? { isDelayed: '是', delayDays: days } : { isDelayed: '否', delayDays: 0 };
}

/** 判定叶子节点（全表 parentId 中不存在该 id 即叶子）。 */
export function isLeafOf(id: string, records: readonly TaskRecord[]): boolean {
  return !records.some(r => r.parentId === id);
}

/** 构建 parentId → 直接子节点列表。 */
function buildChildrenMap(records: readonly TaskRecord[]): Map<string, TaskRecord[]> {
  const map = new Map<string, TaskRecord[]>();
  for (const r of records) {
    if (!r.parentId) continue;
    const list = map.get(r.parentId);
    if (list) list.push(r);
    else map.set(r.parentId, [r]);
  }
  return map;
}

/** 递归汇总父节点工时（后代叶子之和），memo 缓存、visiting 防环。 */
function rollupWorkload(
  id: string,
  children: Map<string, TaskRecord[]>,
  memo: Map<string, number>,
  visiting: Set<string>,
): number {
  const cached = memo.get(id);
  if (cached !== undefined) return cached;
  const kids = children.get(id);
  if (!kids || visiting.has(id)) return 0;
  visiting.add(id);
  let total = 0;
  for (const kid of kids) {
    total += children.has(kid.id) ? rollupWorkload(kid.id, children, memo, visiting) : (kid.workload ?? 0);
  }
  visiting.delete(id);
  memo.set(id, total);
  return total;
}

/** 父节点汇总工时：全部后代叶子节点工时之和；无子节点返回 0。 */
export function sumDescendantWorkload(id: string, records: readonly TaskRecord[]): number {
  const children = buildChildrenMap(records);
  if (!children.has(id)) return 0;
  return rollupWorkload(id, children, new Map(), new Set());
}

/** 派生单条记录；父节点工时取后代汇总值。 */
export function deriveTask(record: TaskRecord, records: readonly TaskRecord[], today: string): TaskDerived {
  const { isDelayed, delayDays } = computeDelay(record, today);
  const isLeaf = isLeafOf(record.id, records);
  const workload = isLeaf ? record.workload : sumDescendantWorkload(record.id, records);
  return { ...record, workload, isLeaf, isDelayed, delayDays };
}

/** 派生全表（O(n) 叶子判定；父节点工时按后代汇总）。 */
export function deriveAll(records: readonly TaskRecord[], today: string): TaskDerived[] {
  const parentIds = new Set<string>();
  for (const r of records) {
    if (r.parentId) parentIds.add(r.parentId);
  }
  const children = buildChildrenMap(records);
  const memo = new Map<string, number>();
  const visiting = new Set<string>();
  return records.map(r => {
    const { isDelayed, delayDays } = computeDelay(r, today);
    const workload = parentIds.has(r.id) ? rollupWorkload(r.id, children, memo, visiting) : r.workload;
    return { ...r, workload, isLeaf: !parentIds.has(r.id), isDelayed, delayDays };
  });
}

/** 子树 id 集合（不含自身）。 */
export function subtreeIds(id: string, records: readonly TaskRecord[]): Set<string> {
  const out = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const r of records) {
      if (r.parentId === cur && !out.has(r.id)) {
        out.add(r.id);
        stack.push(r.id);
      }
    }
  }
  return out;
}

/** 台账与待办提醒表头可排序字段。 */
export type TaskSortField = 'taskId' | 'owner' | 'plannedDate' | 'actualDate' | 'delayDays' | 'workload';

export interface TaskSort {
  field: TaskSortField;
  dir: 'asc' | 'desc';
}

/** 表头排序比较：空值（含无延期）始终排在最后，相等返回 0 由调用方按默认顺序兜底。 */
export function compareByTaskSort(a: TaskDerived, b: TaskDerived, sort: TaskSort): number {
  const sign = sort.dir === 'asc' ? 1 : -1;
  const compareText = (left: string | null | undefined, right: string | null | undefined): number => {
    const l = left || '';
    const r = right || '';
    if (l === r) return 0;
    if (!l) return 1;
    if (!r) return -1;
    return l.localeCompare(r, undefined, { numeric: true }) * sign;
  };
  const compareNumber = (left: number | null, right: number | null): number => {
    if (left === right) return 0;
    if (left === null) return 1;
    if (right === null) return -1;
    return (left - right) * sign;
  };
  switch (sort.field) {
    case 'taskId':
      return compareText(a.taskId, b.taskId);
    case 'owner':
      return compareText(a.owner, b.owner);
    case 'plannedDate':
      return compareText(a.plannedDate, b.plannedDate);
    case 'actualDate':
      return compareText(a.actualDate, b.actualDate);
    case 'delayDays':
      return compareNumber(a.delayDays > 0 ? a.delayDays : null, b.delayDays > 0 ? b.delayDays : null);
    case 'workload':
      return compareNumber(a.workload ?? null, b.workload ?? null);
  }
}

export interface ValidationIssue {
  id: string | null;
  field: string;
  messageKey: string;
  params?: Record<string, string>;
}

/**
 * 建议任务 ID：
 * - 根节点（无上级）：任务类型缩写-二位序号（按同缩写根任务递增）
 * - 子节点：父任务 ID-二位序号（按同级递增）
 */
export function suggestTaskId(
  taskType: string,
  parentId: string | null,
  existing: readonly TaskRecord[],
  excludeId?: string,
): string {
  const abbr = taskTypeCode(taskType);
  if (!parentId) {
    if (!abbr) return '';
    const siblings = existing.filter(r => !r.parentId && r.id !== excludeId && taskTypeCode(r.taskType) === abbr);
    const used = new Set(siblings.map(s => s.taskId));
    let idx = 1;
    while (used.has(`${abbr}-${String(idx).padStart(2, '0')}`)) idx++;
    return `${abbr}-${String(idx).padStart(2, '0')}`;
  }
  const parent = existing.find(r => r.id === parentId);
  const prefix = parent?.taskId ?? '';
  if (!prefix) return '';
  const siblings = existing.filter(r => r.parentId === parentId && r.id !== excludeId);
  const used = new Set(siblings.map(s => s.taskId));
  let idx = 1;
  while (used.has(`${prefix}-${String(idx).padStart(2, '0')}`)) idx++;
  return `${prefix}-${String(idx).padStart(2, '0')}`;
}

/** 统一任务内部 ID：T-YYYYMMDD-8位随机码；同时兼容个人台账历史 T-YYYYMMDD-NNN。 */
const UNIFIED_TASK_ID_RE = /^T-\d{8}-[A-Z][A-Z2-7]{7}$/;
const LEGACY_TASK_ID_RE = /^T-\d{8}-\d{3,}$/;

export function isValidTaskId(value: string | null | undefined): boolean {
  const v = value ?? '';
  return UNIFIED_TASK_ID_RE.test(v) || LEGACY_TASK_ID_RE.test(v);
}

/** 任务名称最大长度（按 Unicode 码点计，中英均算 1）。 */
export const TASK_NAME_MAX_LENGTH = 30;

/** 任务名称是否超长（按去首尾空白后的码点数判断）。 */
export function nameTooLong(name: string | null | undefined): boolean {
  return Array.from((name ?? '').trim()).length > TASK_NAME_MAX_LENGTH;
}

/** 字段级即时校验；返回问题列表（空为通过）。 */
export function validateTask(record: Partial<TaskRecord>, all: readonly TaskRecord[], opts?: { forId?: string }): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const id = record.id ?? opts?.forId ?? null;

  if (record.id !== undefined) {
    if (!isValidTaskId(record.id)) {
      issues.push({ id, field: 'id', messageKey: 'validation.badId', params: { value: record.id } });
    } else if (all.some(r => r.id === record.id && r.id !== opts?.forId)) {
      issues.push({ id, field: 'id', messageKey: 'validation.duplicateId', params: { value: record.id } });
    }
  }
  if (record.parentId !== undefined && record.parentId !== null) {
    if (!all.some(r => r.id === record.parentId)) {
      issues.push({ id, field: 'parentId', messageKey: 'validation.parentMissing', params: { value: record.parentId } });
    } else if (record.parentId === record.id) {
      issues.push({ id, field: 'parentId', messageKey: 'validation.parentSelf' });
    }
  }
  if (record.taskType !== undefined) {
    if (!isValidTaskTypeCode(record.taskType)) {
      issues.push({ id, field: 'taskType', messageKey: 'validation.badTaskType', params: { value: record.taskType ?? '' } });
    }
  }
  if (record.taskId !== undefined && !record.taskId) {
    issues.push({ id, field: 'taskId', messageKey: 'validation.taskIdRequired' });
  }
  if (record.name !== undefined && !record.name.trim()) {
    issues.push({ id, field: 'name', messageKey: 'validation.nameRequired' });
  }
  if (record.owner !== undefined && !record.owner.trim()) {
    issues.push({ id, field: 'owner', messageKey: 'validation.ownerRequired' });
  }
  if (record.plannedDate !== undefined) {
    if (!record.plannedDate) {
      issues.push({ id, field: 'plannedDate', messageKey: 'validation.plannedRequired' });
    } else if (!parseDate(record.plannedDate)) {
      issues.push({ id, field: 'plannedDate', messageKey: 'validation.badDate', params: { value: record.plannedDate } });
    }
  }
  if (record.actualDate !== undefined && record.actualDate !== null && !parseDate(record.actualDate)) {
    issues.push({ id, field: 'actualDate', messageKey: 'validation.badDate', params: { value: record.actualDate } });
  }
  if (record.lastUpdated !== undefined) {
    if (!record.lastUpdated) {
      issues.push({ id, field: 'lastUpdated', messageKey: 'validation.lastUpdatedRequired' });
    } else if (!parseDate(record.lastUpdated)) {
      issues.push({ id, field: 'lastUpdated', messageKey: 'validation.badDate', params: { value: record.lastUpdated } });
    }
  }
  if (record.status !== undefined) {
    if (!isValidStatus(record.status)) {
      issues.push({ id, field: 'status', messageKey: 'validation.badStatus', params: { value: record.status } });
    } else if (record.status === '已完成') {
      if (record.actualDate !== undefined && !record.actualDate) {
        issues.push({ id, field: 'actualDate', messageKey: 'validation.completedNeedsActual' });
      }
      // 父节点工时由子节点自动汇总，不再要求记录自身工时。
      const isParent = !!record.id && all.some(r => r.parentId === record.id);
      if (!isParent && (record.workload === undefined || record.workload === null || (typeof record.workload === 'number' && Number.isNaN(record.workload)))) {
        issues.push({ id, field: 'workload', messageKey: 'validation.completedNeedsWorkload' });
      }
    }
  }
  return issues;
}

/** 供导入阶段使用的枚举合法性校验。 */
export function isValidStatus(v: string): v is TaskStatus {
  return (TASK_STATUSES as readonly string[]).includes(v);
}
