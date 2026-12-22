import { COLUMN_IDS, splitTaskTags, type ColumnId, type TaskDerived } from './types';
import { parseDate } from './compute';

/** 字段类型。 */
export type FilterFieldType = 'text' | 'number' | 'single' | 'multi' | 'date' | 'person' | 'boolean';

/** 组内逻辑：且 / 或。 */
export type FilterLogic = 'and' | 'or';

/** 条件运算符。 */
export type FilterOperator =
  | 'eq' | 'neq' | 'contains' | 'notContains' | 'startsWith' | 'endsWith'
  | 'gt' | 'lt' | 'gte' | 'lte' | 'between'
  | 'containsAny' | 'containsAll'
  | 'eqDay' | 'before' | 'after'
  | 'today' | 'yesterday' | 'tomorrow' | 'thisWeek' | 'lastWeek' | 'thisMonth' | 'lastMonth'
  | 'containsPerson' | 'notContainsPerson'
  | 'isTrue' | 'isFalse'
  | 'isEmpty' | 'isNotEmpty';

/** 单条筛选条件。 */
export interface FilterCondition {
  kind: 'condition';
  id: string;
  field: ColumnId;
  operator: FilterOperator;
  /** 单值：文本 / 数字 / 单选 / 日期 / 人员。 */
  value: string;
  /** 区间第二值（between）。 */
  value2: string;
  /** 多选标签。 */
  values: string[];
}

/** 条件组（可嵌套一层）。 */
export interface FilterGroup {
  kind: 'group';
  id: string;
  logic: FilterLogic;
  children: Array<FilterCondition | FilterGroup>;
}

/** localStorage 持久化键。 */
export const FILTER_STORAGE_KEY = 'dsh-task-ledger:filter';

/** 各列对应的筛选字段类型（覆盖全部 18 列）。 */
const FIELD_TYPES: Record<ColumnId, FilterFieldType> = {
  id: 'text',
  parentId: 'text',
  taskType: 'single',
  taskId: 'text',
  name: 'text',
  owner: 'person',
  coOwner: 'person',
  status: 'single',
  plannedDate: 'date',
  actualDate: 'date',
  delayDays: 'number',
  workload: 'number',
  progress: 'text',
  riskNext: 'text',
  deliverable: 'text',
  taskTag: 'multi',
  isLeaf: 'boolean',
  lastUpdated: 'date',
};

/** 字段清单，保持 COLUMN_IDS 顺序。 */
export const FILTER_FIELDS: ReadonlyArray<{ field: ColumnId; type: FilterFieldType }> = COLUMN_IDS.map(field => ({
  field,
  type: FIELD_TYPES[field],
}));

/** 各类型支持的运算符（顺序即 UI 展示顺序）。 */
const OPERATORS: Record<FilterFieldType, readonly FilterOperator[]> = {
  text: ['eq', 'neq', 'contains', 'notContains', 'startsWith', 'endsWith', 'isEmpty', 'isNotEmpty'],
  number: ['eq', 'neq', 'gt', 'lt', 'gte', 'lte', 'between', 'isEmpty', 'isNotEmpty'],
  single: ['eq', 'neq', 'isEmpty', 'isNotEmpty'],
  multi: ['containsAny', 'containsAll', 'notContains', 'isEmpty', 'isNotEmpty'],
  date: [
    'eqDay', 'between', 'before', 'after',
    'today', 'yesterday', 'tomorrow', 'thisWeek', 'lastWeek', 'thisMonth', 'lastMonth',
    'isEmpty', 'isNotEmpty',
  ],
  person: ['containsPerson', 'notContainsPerson', 'isEmpty', 'isNotEmpty'],
  boolean: ['isTrue', 'isFalse', 'isEmpty'],
};

/** 无值运算符：无需填写 value。 */
export const NO_VALUE_OPERATORS: ReadonlySet<FilterOperator> = new Set<FilterOperator>([
  'isEmpty', 'isNotEmpty',
  'today', 'yesterday', 'tomorrow', 'thisWeek', 'lastWeek', 'thisMonth', 'lastMonth',
  'isTrue', 'isFalse',
]);

/** 同进程内自增序号，作为 crypto.randomUUID 的兜底。 */
let idSequence = 0;

/** 生成唯一 id：优先 crypto.randomUUID，否则时间戳 + 自增序号。 */
function genId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  idSequence += 1;
  return `f-${Date.now()}-${idSequence}`;
}

/** 取字段类型，非法字段返回 null。 */
export function fieldTypeOf(field: ColumnId): FilterFieldType | null {
  return FIELD_TYPES[field] ?? null;
}

/** 取字段支持的运算符，非法字段返回空数组。 */
export function operatorsOf(field: ColumnId): readonly FilterOperator[] {
  const type = fieldTypeOf(field);
  return type ? OPERATORS[type] : [];
}

/** 空根组：logic 'and'，无子项。 */
export function createEmptyFilter(): FilterGroup {
  return { kind: 'group', id: genId(), logic: 'and', children: [] };
}

/** 新建条件：默认字段 name，运算符为该类型首项。 */
export function createCondition(field: ColumnId = 'name'): FilterCondition {
  const operator = operatorsOf(field)[0] ?? 'eq';
  return { kind: 'condition', id: genId(), field, operator, value: '', value2: '', values: [] };
}

/** 新建子组：logic 'and'，无子项。 */
export function createGroup(): FilterGroup {
  return { kind: 'group', id: genId(), logic: 'and', children: [] };
}

/** 是否合法列 id。 */
function isColumnId(value: string): value is ColumnId {
  return (COLUMN_IDS as readonly string[]).includes(value);
}

/** 是否有限数字；null / undefined / '' / NaN 均视为无效。 */
function toFiniteNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) ? n : null;
}

/** 条件是否完整（完整才参与求值）。 */
export function isConditionComplete(c: FilterCondition): boolean {
  const type = fieldTypeOf(c.field);
  if (!type) return false;
  if (!operatorsOf(c.field).includes(c.operator)) return false;
  if (NO_VALUE_OPERATORS.has(c.operator)) return true;
  switch (type) {
    case 'number':
      if (c.operator === 'between') {
        return toFiniteNumber(c.value) !== null && toFiniteNumber(c.value2) !== null;
      }
      return toFiniteNumber(c.value) !== null;
    case 'date':
      if (c.operator === 'between') {
        return parseDate(c.value) !== null && parseDate(c.value2) !== null;
      }
      return parseDate(c.value) !== null;
    case 'multi':
      return c.values.some(v => typeof v === 'string' && v.trim() !== '');
    default:
      return c.value.trim() !== '';
  }
}

/** 递归统计完整条件数。 */
export function countValidConditions(g: FilterGroup): number {
  let count = 0;
  for (const child of g.children) {
    if (child.kind === 'group') count += countValidConditions(child);
    else if (isConditionComplete(child)) count += 1;
  }
  return count;
}

/** 递归统计不完整条件数。 */
export function countIncompleteConditions(g: FilterGroup): number {
  let count = 0;
  for (const child of g.children) {
    if (child.kind === 'group') count += countIncompleteConditions(child);
    else if (!isConditionComplete(child)) count += 1;
  }
  return count;
}

/** 格式化本地日期为 YYYY-MM-DD。 */
function formatDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** 在基准日期上偏移若干天。 */
function shiftDate(base: Date, days: number): Date {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
}

interface DateRange {
  start: string;
  end: string;
}

/** 相对日期区间；today 非法时返回 null。 */
function relativeRange(op: FilterOperator, today: string): DateRange | null {
  const base = parseDate(today);
  if (!base) return null;
  switch (op) {
    case 'today': {
      const s = formatDate(base);
      return { start: s, end: s };
    }
    case 'yesterday': {
      const s = formatDate(shiftDate(base, -1));
      return { start: s, end: s };
    }
    case 'tomorrow': {
      const s = formatDate(shiftDate(base, 1));
      return { start: s, end: s };
    }
    case 'thisWeek': {
      const offset = (base.getDay() + 6) % 7; // 周一为 0
      const monday = shiftDate(base, -offset);
      return { start: formatDate(monday), end: formatDate(shiftDate(monday, 6)) };
    }
    case 'lastWeek': {
      const offset = (base.getDay() + 6) % 7;
      const monday = shiftDate(base, -offset - 7);
      return { start: formatDate(monday), end: formatDate(shiftDate(monday, 6)) };
    }
    case 'thisMonth': {
      const first = new Date(base.getFullYear(), base.getMonth(), 1);
      const last = new Date(base.getFullYear(), base.getMonth() + 1, 0);
      return { start: formatDate(first), end: formatDate(last) };
    }
    case 'lastMonth': {
      const first = new Date(base.getFullYear(), base.getMonth() - 1, 1);
      const last = new Date(base.getFullYear(), base.getMonth(), 0);
      return { start: formatDate(first), end: formatDate(last) };
    }
    default:
      return null;
  }
}

/** 文本比较。 */
function evalText(raw: unknown, c: FilterCondition): boolean {
  const text = String(raw ?? '');
  const v = text.trim();
  const vLower = v.toLowerCase();
  const needle = c.value.trim().toLowerCase();
  switch (c.operator) {
    case 'eq':
      return v === c.value.trim();
    case 'neq':
      return v !== c.value.trim();
    case 'contains':
      return vLower.includes(needle);
    case 'notContains':
      return !vLower.includes(needle);
    case 'startsWith':
      return vLower.startsWith(needle);
    case 'endsWith':
      return vLower.endsWith(needle);
    case 'isEmpty':
      return v === '';
    case 'isNotEmpty':
      return v !== '';
    default:
      return false;
  }
}

/** 数字比较。 */
function evalNumber(raw: unknown, c: FilterCondition): boolean {
  const n = toFiniteNumber(raw);
  if (c.operator === 'isEmpty') return n === null;
  if (c.operator === 'isNotEmpty') return n !== null;
  if (n === null) return false;
  const a = toFiniteNumber(c.value);
  if (a === null) return false;
  switch (c.operator) {
    case 'eq':
      return n === a;
    case 'neq':
      return n !== a;
    case 'gt':
      return n > a;
    case 'lt':
      return n < a;
    case 'gte':
      return n >= a;
    case 'lte':
      return n <= a;
    case 'between': {
      const b = toFiniteNumber(c.value2);
      if (b === null) return false;
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      return n >= lo && n <= hi;
    }
    default:
      return false;
  }
}

/** 单选项精确比较。 */
function evalSingle(raw: unknown, c: FilterCondition): boolean {
  const value = String(raw ?? '');
  switch (c.operator) {
    case 'eq':
      return value === c.value;
    case 'neq':
      return value !== c.value;
    case 'isEmpty':
      return value.trim() === '';
    case 'isNotEmpty':
      return value.trim() !== '';
    default:
      return false;
  }
}

/** 多选标签比较。 */
function evalMulti(raw: unknown, c: FilterCondition): boolean {
  const tags = new Set(
    splitTaskTags(raw === null || raw === undefined ? '' : String(raw))
      .map(t => t.trim().toLowerCase())
      .filter(Boolean),
  );
  const wanted = new Set(c.values.map(v => v.trim().toLowerCase()).filter(Boolean));
  switch (c.operator) {
    case 'containsAny':
      return [...wanted].some(w => tags.has(w));
    case 'containsAll':
      return [...wanted].every(w => tags.has(w));
    case 'notContains':
      return [...wanted].every(w => !tags.has(w));
    case 'isEmpty':
      return tags.size === 0;
    case 'isNotEmpty':
      return tags.size > 0;
    default:
      return false;
  }
}

/** 人员子串匹配（不区分大小写）。 */
function evalPerson(raw: unknown, c: FilterCondition): boolean {
  const hay = String(raw ?? '').trim().toLowerCase();
  const needle = c.value.trim().toLowerCase();
  switch (c.operator) {
    case 'containsPerson':
      return hay.includes(needle);
    case 'notContainsPerson':
      return !hay.includes(needle);
    case 'isEmpty':
      return String(raw ?? '').trim() === '';
    case 'isNotEmpty':
      return String(raw ?? '').trim() !== '';
    default:
      return false;
  }
}

/** 日期比较（统一使用 YYYY-MM-DD 字符串比较）。 */
function evalDate(raw: unknown, c: FilterCondition, today: string): boolean {
  const date = typeof raw === 'string' ? raw : '';
  const has = date !== '' && parseDate(date) !== null;
  switch (c.operator) {
    case 'eqDay':
      return has && date === c.value;
    case 'between': {
      if (!has) return false;
      const lo = c.value <= c.value2 ? c.value : c.value2;
      const hi = c.value <= c.value2 ? c.value2 : c.value;
      return date >= lo && date <= hi;
    }
    case 'before':
      return has && date < c.value;
    case 'after':
      return has && date > c.value;
    case 'today':
    case 'yesterday':
    case 'tomorrow':
    case 'thisWeek':
    case 'lastWeek':
    case 'thisMonth':
    case 'lastMonth': {
      if (!has) return false;
      const range = relativeRange(c.operator, today);
      return range !== null && date >= range.start && date <= range.end;
    }
    case 'isEmpty':
      return date.trim() === '';
    case 'isNotEmpty':
      return date.trim() !== '';
    default:
      return false;
  }
}

/** 布尔比较。 */
function evalBoolean(raw: unknown, c: FilterCondition): boolean {
  switch (c.operator) {
    case 'isTrue':
      return raw === true;
    case 'isFalse':
      return raw === false;
    case 'isEmpty':
      return raw == null;
    default:
      return false;
  }
}

/** 按字段类型求值单条条件。 */
function evalCondition(c: FilterCondition, record: TaskDerived, today: string): boolean {
  const raw: unknown = record[c.field];
  switch (fieldTypeOf(c.field)) {
    case 'text':
      return evalText(raw, c);
    case 'number':
      return evalNumber(raw, c);
    case 'single':
      return evalSingle(raw, c);
    case 'multi':
      return evalMulti(raw, c);
    case 'date':
      return evalDate(raw, c, today);
    case 'person':
      return evalPerson(raw, c);
    case 'boolean':
      return evalBoolean(raw, c);
    default:
      return false;
  }
}

/** 递归求值分组：无有效项返回 null。 */
function evalGroup(group: FilterGroup, record: TaskDerived, today: string): boolean | null {
  const results: boolean[] = [];
  for (const child of group.children) {
    if (child.kind === 'group') {
      const r = evalGroup(child, record, today);
      if (r !== null) results.push(r);
    } else if (isConditionComplete(child)) {
      results.push(evalCondition(child, record, today));
    }
  }
  if (results.length === 0) return null;
  return group.logic === 'and' ? results.every(Boolean) : results.some(Boolean);
}

/**
 * 求值筛选：
 * - 无任何有效条件时返回 null（未启用筛选）
 * - 否则返回命中任务 id 集合
 */
export function evaluateFilter(
  records: readonly TaskDerived[],
  filter: FilterGroup,
  today: string,
): Set<string> | null {
  if (countValidConditions(filter) === 0) return null;
  const hit = new Set<string>();
  for (const record of records) {
    if (evalGroup(filter, record, today) === true) hit.add(record.id);
  }
  return hit;
}

/** 规范化单条条件；非法返回 null。 */
function normalizeCondition(raw: unknown): FilterCondition | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (o.kind !== 'condition') return null;
  const field = o.field;
  if (typeof field !== 'string' || !isColumnId(field)) return null;
  const operator = o.operator;
  if (typeof operator !== 'string' || !operatorsOf(field).includes(operator as FilterOperator)) return null;
  return {
    kind: 'condition',
    id: typeof o.id === 'string' && o.id ? o.id : genId(),
    field,
    operator: operator as FilterOperator,
    value: typeof o.value === 'string' ? o.value : '',
    value2: typeof o.value2 === 'string' ? o.value2 : '',
    values: Array.isArray(o.values) ? o.values.filter((v): v is string => typeof v === 'string') : [],
  };
}

/** 规范化分组；allowGroups 为 false 时丢弃更深层子组。 */
function normalizeGroup(raw: unknown, allowGroups: boolean): FilterGroup | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (o.kind !== 'group') return null;
  const children: Array<FilterCondition | FilterGroup> = [];
  if (Array.isArray(o.children)) {
    for (const child of o.children) {
      if (!child || typeof child !== 'object') continue;
      const kind = (child as Record<string, unknown>).kind;
      if (kind === 'condition') {
        const condition = normalizeCondition(child);
        if (condition) children.push(condition);
      } else if (kind === 'group' && allowGroups) {
        const group = normalizeGroup(child, false);
        if (group) children.push(group);
      }
    }
  }
  return {
    kind: 'group',
    id: typeof o.id === 'string' && o.id ? o.id : genId(),
    logic: o.logic === 'or' ? 'or' : 'and',
    children,
  };
}

/** 从任意输入恢复为合法筛选结构；根不是分组时返回空根组。 */
export function sanitizeFilter(raw: unknown): FilterGroup {
  return normalizeGroup(raw, true) ?? createEmptyFilter();
}

/** 从 localStorage 读取筛选；失败回退空根组。 */
export function loadFilter(): FilterGroup {
  try {
    if (typeof localStorage === 'undefined') return createEmptyFilter();
    const raw = localStorage.getItem(FILTER_STORAGE_KEY);
    return raw ? sanitizeFilter(JSON.parse(raw)) : createEmptyFilter();
  } catch {
    return createEmptyFilter();
  }
}

/** 写入 localStorage；失败静默。 */
export function saveFilter(filter: FilterGroup): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FILTER_STORAGE_KEY, JSON.stringify(filter));
    }
  } catch {
    /* 忽略持久化失败 */
  }
}
