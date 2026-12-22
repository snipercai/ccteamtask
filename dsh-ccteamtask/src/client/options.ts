import {
  splitTaskTags,
  taskTypeCode,
  TASK_TAG_PRESETS,
  TASK_TYPE_PRESETS,
  type TaskRecord,
  type TaskTypeOption,
} from './types';

const TYPES_KEY = 'dsh-task-ledger:custom-task-types';
const TAGS_KEY = 'dsh-task-ledger:custom-task-tags';
const DELETED_TAGS_KEY = 'dsh-task-ledger:deleted-task-tags';
const TYPE_ORDER_KEY = 'dsh-task-ledger:task-type-order';
const COMMON_OWNERS_KEY = 'dsh-task-ledger:common-owners';

function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(key: string, value: unknown): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* 忽略持久化失败 */
  }
}

/** 自定义任务类型。 */
export function getCustomTaskTypes(): TaskTypeOption[] {
  return readJSON<TaskTypeOption[]>(TYPES_KEY, []);
}

/** 全部可选任务类型：预置 ∪ 自定义 ∪ 历史记录中出现过的编码。 */
export function allTaskTypes(records: readonly TaskRecord[] = []): TaskTypeOption[] {
  const byCode = new Map<string, string>();
  for (const p of TASK_TYPE_PRESETS) byCode.set(p.code, p.name);
  for (const c of getCustomTaskTypes()) {
    if (c && c.code && !byCode.has(c.code)) byCode.set(c.code, c.name || c.code);
  }
  for (const r of records) {
    const code = taskTypeCode(r.taskType);
    if (code && !byCode.has(code)) byCode.set(code, code);
  }
  return [...byCode].map(([code, name]) => ({ code, name }));
}

/** 新增自定义任务类型（按编码覆盖）。 */
export function addCustomTaskType(option: TaskTypeOption): void {
  const code = option.code.trim().toUpperCase();
  const name = option.name.trim();
  if (!code || !name) return;
  const list = getCustomTaskTypes().filter(x => x.code !== code);
  list.push({ code, name });
  writeJSON(TYPES_KEY, list);
}

/** 自定义任务标签。 */
export function getCustomTaskTags(): string[] {
  return readJSON<string[]>(TAGS_KEY, []);
}

/** 已删除的任务标签（含预置标签），用于从选项中彻底移除。 */
function getDeletedTaskTags(): string[] {
  return readJSON<string[]>(DELETED_TAGS_KEY, []);
}

/** 全部可选任务标签：预置 ∪ 自定义 ∪ 历史记录中出现过的标签，排除已删除项。 */
export function allTaskTags(records: readonly TaskRecord[] = []): string[] {
  const deleted = new Set(getDeletedTaskTags());
  const set = new Set<string>();
  for (const tg of TASK_TAG_PRESETS) if (!deleted.has(tg)) set.add(tg);
  for (const tg of getCustomTaskTags()) if (tg && !deleted.has(tg)) set.add(tg);
  for (const r of records) for (const tg of splitTaskTags(r.taskTag)) if (!deleted.has(tg)) set.add(tg);
  return [...set];
}

/** 新增自定义任务标签（去重；同名标签会从已删除列表恢复）。 */
export function addCustomTaskTag(tag: string): void {
  const t = tag.trim();
  if (!t) return;
  const list = getCustomTaskTags().filter(x => x !== t);
  list.push(t);
  writeJSON(TAGS_KEY, list);
  writeJSON(DELETED_TAGS_KEY, getDeletedTaskTags().filter(x => x !== t));
}

/** 删除任务标签：从自定义列表移除并记录为已删除，避免预置/历史标签再次出现。 */
export function removeCustomTaskTag(tag: string): void {
  const t = tag.trim();
  if (!t) return;
  writeJSON(TAGS_KEY, getCustomTaskTags().filter(x => x !== t));
  const deleted = getDeletedTaskTags().filter(x => x !== t);
  deleted.push(t);
  writeJSON(DELETED_TAGS_KEY, deleted);
}

/** 常用人名：用户手动维护的负责人/协办人快捷输入候选。 */
export function getCommonOwners(): string[] {
  const raw = readJSON<unknown>(COMMON_OWNERS_KEY, []);
  return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string' && !!x.trim()) : [];
}

/** 新增常用人名（去重，新加入的排在末尾）。 */
export function addCommonOwner(name: string): void {
  const n = name.trim();
  if (!n) return;
  const list = getCommonOwners().filter(x => x !== n);
  list.push(n);
  writeJSON(COMMON_OWNERS_KEY, list);
}

/** 删除常用人名（仅移出候选列表，不改动已有任务）。 */
export function removeCommonOwner(name: string): void {
  const n = name.trim();
  if (!n) return;
  writeJSON(COMMON_OWNERS_KEY, getCommonOwners().filter(x => x !== n));
}

/** 任务类型默认展示顺序（按类型名称；匹配不到的类型以选项本身顺序追加）。 */
export const DEFAULT_TASK_TYPE_ORDER: readonly string[] = [
  'OKR任务', '专项任务', '数据安全', '平台运维', '平台研发', '传输通道',
  '项目管理', '运营管理', '团队管理', '党建纪检', '综合事务', '个人事务',
];

/** 读取用户保存的任务类型顺序（类型编码）；非法返回空数组。 */
export function getTaskTypeOrder(): string[] {
  const raw = readJSON<unknown>(TYPE_ORDER_KEY, []);
  return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
}

/** 保存任务类型顺序（类型编码）。 */
export function saveTaskTypeOrder(codes: readonly string[]): void {
  writeJSON(TYPE_ORDER_KEY, codes);
}

/** 按「用户保存顺序 → 默认名称顺序 → 其余选项」排列当前可用任务类型。 */
export function orderTaskTypes(options: readonly TaskTypeOption[], saved: readonly string[]): TaskTypeOption[] {
  const byCode = new Map(options.map(o => [o.code, o]));
  const ordered: TaskTypeOption[] = [];
  const used = new Set<string>();
  const push = (option: TaskTypeOption | undefined) => {
    if (!option || used.has(option.code)) return;
    used.add(option.code);
    ordered.push(option);
  };
  for (const code of saved) push(byCode.get(code));
  for (const name of DEFAULT_TASK_TYPE_ORDER) push(options.find(o => o.name === name));
  for (const option of options) push(option);
  return ordered;
}
