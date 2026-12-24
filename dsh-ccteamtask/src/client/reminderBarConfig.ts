import { parseDate } from './compute';
import type { Translate } from './i18n';

/** 顶部栏可选统计项，顺序即界面展示顺序。 */
export type TopBarStatKey =
  | 'pendingToday' | 'pendingWeek' | 'pendingMonth' | 'pendingQuarter' | 'pendingYear'
  | 'doneToday' | 'doneWeek' | 'doneMonth' | 'doneQuarter' | 'doneYear'
  | 'workloadToday' | 'workloadWeek' | 'workloadMonth' | 'workloadQuarter' | 'workloadYear'
  | 'delayed';

export interface TopBarStatItem {
  key: TopBarStatKey;
  labelKey: string;
}

export const TOP_BAR_STATS: readonly TopBarStatItem[] = [
  { key: 'pendingToday', labelKey: 'reminderBar.stats.pendingToday' },
  { key: 'pendingWeek', labelKey: 'reminderBar.stats.pendingWeek' },
  { key: 'pendingMonth', labelKey: 'reminderBar.stats.pendingMonth' },
  { key: 'pendingQuarter', labelKey: 'reminderBar.stats.pendingQuarter' },
  { key: 'pendingYear', labelKey: 'reminderBar.stats.pendingYear' },
  { key: 'doneToday', labelKey: 'reminderBar.stats.doneToday' },
  { key: 'doneWeek', labelKey: 'reminderBar.stats.doneWeek' },
  { key: 'doneMonth', labelKey: 'reminderBar.stats.doneMonth' },
  { key: 'doneQuarter', labelKey: 'reminderBar.stats.doneQuarter' },
  { key: 'doneYear', labelKey: 'reminderBar.stats.doneYear' },
  { key: 'workloadToday', labelKey: 'reminderBar.stats.workloadToday' },
  { key: 'workloadWeek', labelKey: 'reminderBar.stats.workloadWeek' },
  { key: 'workloadMonth', labelKey: 'reminderBar.stats.workloadMonth' },
  { key: 'workloadQuarter', labelKey: 'reminderBar.stats.workloadQuarter' },
  { key: 'workloadYear', labelKey: 'reminderBar.stats.workloadYear' },
  { key: 'delayed', labelKey: 'reminderBar.stats.delayed' },
];

export const DEFAULT_TOP_BAR_STATS: readonly TopBarStatKey[] = ['pendingToday', 'pendingWeek', 'delayed'];

export type ResetCycle = 'day' | 'week' | 'month' | 'quarter' | 'year';

export const RESET_CYCLES: readonly ResetCycle[] = ['day', 'week', 'month', 'quarter', 'year'];

export const MAX_GROUP_TITLE_LENGTH = 10;

export interface TopBarButtonConfig {
  id: string;
  pendingText: string;
  doneText: string;
  cycle: ResetCycle;
}

export interface TopBarGroupConfig {
  id: string;
  title: string;
  buttons: TopBarButtonConfig[];
}

export interface TopBarConfig {
  stats: TopBarStatKey[];
  groups: TopBarGroupConfig[];
}

/** 统计所需的最小任务字段（个人派生行与团队派生行均满足）。 */
export interface TopBarStatTask {
  status: string;
  plannedDate: string | null;
  actualDate: string | null;
  isLeaf: boolean;
  isDelayed: '是' | '否' | '待补';
  workload?: number | null;
}

export type TopBarStats = Record<TopBarStatKey, number>;

let idSeq = 0;

/** 生成提醒头唯一 id。 */
export function createTopBarGroupId(): string {
  idSeq += 1;
  return `group-${Date.now()}-${idSeq}`;
}

/** 生成提示按钮唯一 id。 */
export function createTopBarButtonId(): string {
  idSeq += 1;
  return `button-${Date.now()}-${idSeq}`;
}

/** 默认顶部栏配置：保留原有 3 项统计、5 个提醒头与 8 个提示按钮。 */
export function createDefaultTopBarConfig(t: Translate): TopBarConfig {
  return {
    stats: [...DEFAULT_TOP_BAR_STATS],
    groups: [
      {
        id: 'group-attendance',
        title: t('reminderBar.group.attendance'),
        buttons: [
          { id: 'morning', pendingText: t('reminderBar.check.morningPending'), doneText: t('reminderBar.check.morningDone'), cycle: 'day' },
          { id: 'evening', pendingText: t('reminderBar.check.eveningPending'), doneText: t('reminderBar.check.eveningDone'), cycle: 'day' },
        ],
      },
      {
        id: 'group-taskEntry',
        title: t('reminderBar.group.taskEntry'),
        buttons: [
          { id: 'taskEntry', pendingText: t('reminderBar.check.entryPending'), doneText: t('reminderBar.check.entryDone'), cycle: 'week' },
          { id: 'rdClose', pendingText: t('reminderBar.check.rdClosePending'), doneText: t('reminderBar.check.rdCloseDone'), cycle: 'week' },
        ],
      },
      {
        id: 'group-standupReport',
        title: t('reminderBar.group.standupReport'),
        buttons: [
          { id: 'weeklyReport', pendingText: t('reminderBar.check.reportPending'), doneText: t('reminderBar.check.reportDone'), cycle: 'week' },
          { id: 'standup', pendingText: t('reminderBar.check.standupPending'), doneText: t('reminderBar.check.standupDone'), cycle: 'week' },
        ],
      },
      {
        id: 'group-nextFocus',
        title: t('reminderBar.group.nextFocus'),
        buttons: [
          { id: 'nextFocus', pendingText: t('reminderBar.check.nextFocusPending'), doneText: t('reminderBar.check.nextFocusDone'), cycle: 'week' },
        ],
      },
      {
        id: 'group-nextTopics',
        title: t('reminderBar.group.nextTopics'),
        buttons: [
          { id: 'nextTopics', pendingText: t('reminderBar.check.nextTopicsPending'), doneText: t('reminderBar.check.nextTopicsDone'), cycle: 'week' },
        ],
      },
    ],
  };
}

const isStatKey = (value: unknown): value is TopBarStatKey =>
  typeof value === 'string' && TOP_BAR_STATS.some(item => item.key === value);

const isResetCycle = (value: unknown): value is ResetCycle =>
  typeof value === 'string' && (RESET_CYCLES as readonly string[]).includes(value);

function sanitizeGroups(raw: readonly unknown[]): TopBarGroupConfig[] {
  const result: TopBarGroupConfig[] = [];
  const seenGroupIds = new Set<string>();
  const seenButtonIds = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const title = typeof o.title === 'string' ? o.title.trim() : '';
    if (!title || title.length > MAX_GROUP_TITLE_LENGTH || !Array.isArray(o.buttons)) continue;
    const buttons: TopBarButtonConfig[] = [];
    for (const buttonItem of o.buttons) {
      if (!buttonItem || typeof buttonItem !== 'object') continue;
      const b = buttonItem as Record<string, unknown>;
      const pendingText = typeof b.pendingText === 'string' ? b.pendingText.trim() : '';
      const doneText = typeof b.doneText === 'string' ? b.doneText.trim() : '';
      if (!pendingText || !doneText) continue;
      let buttonId = typeof b.id === 'string' ? b.id.trim() : '';
      if (!buttonId || seenButtonIds.has(buttonId)) buttonId = createTopBarButtonId();
      seenButtonIds.add(buttonId);
      buttons.push({
        id: buttonId,
        pendingText,
        doneText,
        cycle: isResetCycle(b.cycle) ? b.cycle : 'week',
      });
    }
    if (buttons.length === 0) continue;
    let groupId = typeof o.id === 'string' ? o.id.trim() : '';
    if (!groupId || seenGroupIds.has(groupId)) groupId = createTopBarGroupId();
    seenGroupIds.add(groupId);
    result.push({ id: groupId, title, buttons });
  }
  return result;
}

/**
 * 解析持久化配置：
 * - 未保存过配置（null/非法）时使用按当前语言生成的默认配置；
 * - 已保存配置时清洗非法统计项与提醒头/按钮，允许统计全不选、提醒头为空。
 */
export function resolveTopBarConfig(raw: unknown, t: Translate): TopBarConfig {
  const defaults = createDefaultTopBarConfig(t);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return defaults;
  const o = raw as Record<string, unknown>;
  const rawStats = Array.isArray(o.stats) ? o.stats.filter(isStatKey) : null;
  const stats = rawStats
    ? rawStats.filter((key, index) => rawStats.indexOf(key) === index)
    : defaults.stats;
  const groups = Array.isArray(o.groups) ? sanitizeGroups(o.groups) : defaults.groups;
  return { stats, groups };
}

function formatDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function mondayOf(base: Date): Date {
  const offset = (base.getDay() + 6) % 7;
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() - offset);
}

/** 按重置周期计算当前周期键；日期非法时返回空串。 */
export function periodKeyFor(cycle: ResetCycle, today: string): string {
  const base = parseDate(today);
  if (!base) return '';
  const year = base.getFullYear();
  const month = base.getMonth() + 1;
  switch (cycle) {
    case 'day':
      return today;
    case 'week':
      return formatDate(mondayOf(base));
    case 'month':
      return `${year}-${String(month).padStart(2, '0')}`;
    case 'quarter':
      return `${year}-Q${Math.floor((month - 1) / 3) + 1}`;
    case 'year':
      return String(year);
  }
}

const UNFINISHED = ['进行中', '待启动', '暂停'];
type PeriodScope = 'day' | 'week' | 'month' | 'quarter' | 'year';

const PENDING_KEY: Record<PeriodScope, TopBarStatKey> = {
  day: 'pendingToday',
  week: 'pendingWeek',
  month: 'pendingMonth',
  quarter: 'pendingQuarter',
  year: 'pendingYear',
};

const DONE_KEY: Record<PeriodScope, TopBarStatKey> = {
  day: 'doneToday',
  week: 'doneWeek',
  month: 'doneMonth',
  quarter: 'doneQuarter',
  year: 'doneYear',
};

const WORKLOAD_KEY: Record<PeriodScope, TopBarStatKey> = {
  day: 'workloadToday',
  week: 'workloadWeek',
  month: 'workloadMonth',
  quarter: 'workloadQuarter',
  year: 'workloadYear',
};

/** 自然周期范围（起止日均含）。 */
function periodRange(scope: PeriodScope, base: Date): { start: string; end: string } {
  const year = base.getFullYear();
  const month = base.getMonth();
  switch (scope) {
    case 'day':
      return { start: formatDate(base), end: formatDate(base) };
    case 'week': {
      const monday = mondayOf(base);
      return { start: formatDate(monday), end: formatDate(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6)) };
    }
    case 'month':
      return { start: formatDate(new Date(year, month, 1)), end: formatDate(new Date(year, month + 1, 0)) };
    case 'quarter': {
      const quarterStart = Math.floor(month / 3) * 3;
      return {
        start: formatDate(new Date(year, quarterStart, 1)),
        end: formatDate(new Date(year, quarterStart + 3, 0)),
      };
    }
    case 'year':
      return { start: formatDate(new Date(year, 0, 1)), end: formatDate(new Date(year, 11, 31)) };
  }
}

/**
 * 顶部统计口径：
 * - 仅叶子任务；
 * - 周期待办：未完成状态且计划完成日期落在周期内、排除已延期；
 * - 周期完成：状态已完成且实际完成日期落在周期内；
 * - 周期工时合计：状态已完成且实际完成日期落在周期内的叶子任务工时之和；
 * - 延期：未完成状态且 isDelayed === '是'，不限制日期周期。
 */
export function computeTopBarStats(rows: readonly TopBarStatTask[], today: string): TopBarStats {
  const result: TopBarStats = {
    pendingToday: 0, pendingWeek: 0, pendingMonth: 0, pendingQuarter: 0, pendingYear: 0,
    doneToday: 0, doneWeek: 0, doneMonth: 0, doneQuarter: 0, doneYear: 0,
    workloadToday: 0, workloadWeek: 0, workloadMonth: 0, workloadQuarter: 0, workloadYear: 0,
    delayed: 0,
  };
  const leafRows = rows.filter(r => r.isLeaf);
  const unfinished = leafRows.filter(r => UNFINISHED.includes(r.status));
  const base = parseDate(today);
  if (base) {
    const scopes: PeriodScope[] = ['day', 'week', 'month', 'quarter', 'year'];
    for (const scope of scopes) {
      const { start, end } = periodRange(scope, base);
      const inRange = (value: string | null) => !!value && value >= start && value <= end;
      const doneRows = leafRows.filter(r => r.status === '已完成' && inRange(r.actualDate));
      result[PENDING_KEY[scope]] = unfinished.filter(r => r.isDelayed !== '是' && inRange(r.plannedDate)).length;
      result[DONE_KEY[scope]] = doneRows.length;
      const workload = doneRows.reduce((sum, r) => sum + (r.workload ?? 0), 0);
      result[WORKLOAD_KEY[scope]] = Math.round(workload * 100) / 100;
    }
  }
  result.delayed = unfinished.filter(r => r.isDelayed === '是').length;
  return result;
}
