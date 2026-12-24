import { countValidConditions, sanitizeFilter, type FilterGroup } from './filter';

/** 待办提醒内置分区标识。 */
export type ReminderBuiltinKey = 'thisWeek' | 'nextWeek' | 'delayed' | 'doneThisWeek';

export interface BuiltinReminderCategory {
  id: ReminderBuiltinKey;
  kind: 'builtin';
  builtinKey: ReminderBuiltinKey;
  /** 为空时使用当前语言的内置默认名称。 */
  name: string | null;
  visible: boolean;
}

export interface CustomReminderCategory {
  id: string;
  kind: 'custom';
  name: string;
  visible: boolean;
  filter: FilterGroup;
}

export type ReminderCategory = BuiltinReminderCategory | CustomReminderCategory;

export const REMINDER_BUILTIN_KEYS: readonly ReminderBuiltinKey[] = [
  'thisWeek', 'nextWeek', 'delayed', 'doneThisWeek',
];

const isBuiltinKey = (value: unknown): value is ReminderBuiltinKey =>
  typeof value === 'string' && (REMINDER_BUILTIN_KEYS as readonly string[]).includes(value);

/** 默认四个内置分类：默认顺序、默认名称、全部显示。 */
export function createDefaultReminderCategories(): ReminderCategory[] {
  return REMINDER_BUILTIN_KEYS.map(key => ({
    id: key,
    kind: 'builtin' as const,
    builtinKey: key,
    name: null,
    visible: true,
  }));
}

export const DEFAULT_REMINDER_CATEGORIES: readonly ReminderCategory[] = createDefaultReminderCategories();

let customSeq = 0;

/** 生成自定义分类唯一 id。 */
export function createCustomCategoryId(): string {
  customSeq += 1;
  return `custom-${Date.now()}-${customSeq}`;
}

/**
 * 清洗持久化/外部输入的分类配置：
 * - 保留合法的内置与自定义分类顺序、名称、显隐；
 * - 丢弃非法项与无有效条件的自定义分类；
 * - 补齐缺失的内置分类，避免升级或数据损坏导致内置分区丢失。
 */
export function sanitizeReminderCategories(raw: unknown): ReminderCategory[] {
  if (!Array.isArray(raw)) return createDefaultReminderCategories();
  const result: ReminderCategory[] = [];
  const seenBuiltin = new Set<ReminderBuiltinKey>();
  const seenIds = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const visible = o.visible !== false;
    if (o.kind === 'builtin' && isBuiltinKey(o.builtinKey) && !seenBuiltin.has(o.builtinKey)) {
      const key = o.builtinKey;
      seenBuiltin.add(key);
      seenIds.add(key);
      const name = typeof o.name === 'string' ? o.name.trim() : '';
      result.push({ id: key, kind: 'builtin', builtinKey: key, name: name || null, visible });
      continue;
    }
    if (o.kind === 'custom') {
      const name = typeof o.name === 'string' ? o.name.trim() : '';
      const filter = sanitizeFilter(o.filter);
      if (!name || countValidConditions(filter) === 0) continue;
      let id = typeof o.id === 'string' ? o.id.trim() : '';
      if (!id || seenIds.has(id) || (REMINDER_BUILTIN_KEYS as readonly string[]).includes(id)) {
        id = createCustomCategoryId();
      }
      seenIds.add(id);
      result.push({ id, kind: 'custom', name, visible, filter });
    }
  }
  for (const key of REMINDER_BUILTIN_KEYS) {
    if (seenBuiltin.has(key)) continue;
    seenBuiltin.add(key);
    result.push({ id: key, kind: 'builtin', builtinKey: key, name: null, visible: true });
  }
  return result.length > 0 ? result : createDefaultReminderCategories();
}
