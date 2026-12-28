import { buildStats } from '../dashboard';
import { localToday, parseDate } from '../compute';
import { splitTaskTags, TASK_STATUSES, type TaskDerived } from '../types';
import { scopedGetItem, scopedRemoveItem, scopedSetItem } from '../userStorage';

/** 相关任务详细行的字符与行数预算。 */
export const RELATED_DETAIL_MAX_CHARS = 3000;
export const RELATED_DETAIL_MAX_ROWS = 20;

/** 任务清单（核心字段投影）的字符与行数预算。 */
export const LIST_PROJECTION_MAX_CHARS = 3500;
export const LIST_PROJECTION_MAX_ROWS = 60;

/** 增量变化 JSON 的字符预算。 */
export const DELTA_MAX_CHARS = 2000;

/** 无明确命中时附带最近更新任务的数量。 */
export const RECENT_FALLBACK_ROWS = 8;

/** 会话级快照缓存的宿主 kv 键前缀（个人台账）。 */
export const SNAPSHOT_CACHE_PREFIX = 'dsh-ccteamtask:chat-snapshot:';

/** 会话级快照缓存的宿主 kv 键前缀（团队台账）。 */
export const TEAM_SNAPSHOT_CACHE_PREFIX = 'dsh-ccteamtask:chat-snapshot-team:';

/** 用户原文在提示词中的分隔标记；投影消息时只展示其后的内容。 */
export const USER_QUESTION_MARKER = '<<<USER_QUESTION>>>';

/** 长文本字段截断长度。 */
const TEXT_MAX = 80;

/** 全局列表意图与统计意图提示词。 */
const LIST_HINT_RE = /列出|清单|列表|哪些|明细|所有|全部|每个|分别|有哪些/;
const STAT_HINT_RE = /多少|统计|分布|占比|汇总|总览|概况|数量|几个/;
const MODIFY_VERB_RE = /(修改|更新|删除|新增|新建|创建|添加|批量|指派|标记为|标记成|标记一下|改为|改成|设置为|设为|更新为|调整为|变更为|填写|补充|调整|撤销)/;
const SMALL_TALK_RE = /^\s*(你好|您好|hi|hello|嗨|哈喽|在吗|谢谢|感谢|好的|ok|okay|嗯|收到)[!！。.,，?\s]*$/i;

/** 命中状态词时必须先出现这些全局提示词（保留原有语义，避免“标记为已完成”误判）。 */
const ASSIGNMENT_TAIL_RE = /(?:标记为|标记成|改为|改成|设置为|设为|更新为|调整为|变更为|命名为)[\s\S]*$/;

/** 紧凑字段对照，供模型理解短键；chg 仅出现在增量变化行。 */
const FIELD_GLOSSARY =
  '字段对照：i=id, t=taskId, p=parentId, ty=taskType, n=name, o=owner, c=coOwner, s=status, ' +
  'pd=plannedDate, ad=actualDate, w=workload, pr=progress, rk=riskNext, dv=deliverable, tg=taskTag, ' +
  'u=lastUpdated, dl=延期天数（-1 表示日期待补），chg=本轮变化的字段（值为 null 表示被清空）';

export type SnapshotMode = 'full' | 'delta';

export interface LedgerSnapshot {
  mode: SnapshotMode;
  summary: string;
  /** 仅统计类问题的条件匹配摘要（无详情行）。 */
  matchedSummary: string;
  matchedCount: number;
  /** 相关任务详细行（JSON 数组，完整字段）。 */
  relatedRows: string;
  relatedCount: number;
  detailTruncated: boolean;
  /** 匹配任务清单（JSON 数组，核心字段投影）。 */
  listRows: string;
  listCount: number;
  listTruncated: boolean;
  /** 无明确命中时最近更新的任务（JSON 数组，核心字段）。 */
  recentRows: string;
  recentCount: number;
  /** 增量变化 JSON（{new, changed, deleted}）；空字符串表示无变化或非增量模式。 */
  delta: string;
  deltaTruncated: boolean;
  total: number;
  included: number;
  added: number;
  changed: number;
  deleted: number;
  truncated: boolean;
  sessionId: string | null;
  /** 仅全量摘要模式（不附明细、不使用增量缓存）。 */
  summaryOnly?: boolean;
}

export type SnapshotScope = 'personal' | 'team';

export interface SnapshotOptions {
  /** 用户本轮输入，用于挑选相关任务与识别意图。 */
  userText?: string;
  /** DSH 会话 ID；缺省时不使用增量缓存。 */
  sessionId?: string;
  /** 今天的 YYYY-MM-DD；缺省时回退 localToday（仅为兼容旧调用，Panel 应显式传入）。 */
  today?: string;
  /** 快照所属台账；默认 personal，用于隔离增量缓存键。 */
  scope?: SnapshotScope;
  /** 仅输出全量摘要：不生成明细/增量，也不读写缓存。 */
  summaryOnly?: boolean;
}

/** 团队台账提示词上下文；不发送 Token、用户 ID/角色明细或审计数据。 */
export interface TeamChatContext {
  loggedIn: boolean;
  online: boolean;
  snapshot?: LedgerSnapshot;
  taskTypes?: ReadonlyArray<{ code: string; name: string }>;
  assignableUsers?: readonly string[];
}

interface SentEntry {
  /** 上次实际发送给模型的任务行签名。 */
  sig: string;
  /** 上次实际发送时的完整紧凑行，用于计算变化字段与删除提示。 */
  row: Record<string, unknown>;
}

interface SnapshotCache {
  v: 2;
  /** 已发送给模型的任务 id → 快照信息。 */
  sent: Record<string, SentEntry>;
  /** 上次同步时存在的全部任务 id，用于区分「真正新增」与「从未发送过」。 */
  known: string[];
}

interface DateFilter {
  dates: string[];
  ranges: Array<[string, string]>;
  useActual: boolean;
}

interface QueryFilters {
  statuses: Set<string>;
  notDone: boolean;
  delay: Set<'是' | '待补'>;
  date: DateFilter;
}

interface QuerySignals {
  intentText: string;
  fieldHits: TaskDerived[];
  filters: QueryFilters;
  listHint: boolean;
  statHint: boolean;
  modifyHint: boolean;
}

interface SelectionBudget {
  rows: Array<Record<string, unknown>>;
  selected: TaskDerived[];
  truncated: boolean;
}

function clip(value: string | null | undefined): string | null {
  const text = (value ?? '').trim();
  if (!text) return null;
  return text.length > TEXT_MAX ? `${text.slice(0, TEXT_MAX)}…` : text;
}

function putText(row: Record<string, unknown>, key: string, value: string | null | undefined): void {
  const text = (value ?? '').trim();
  if (text) row[key] = text;
}

/** 紧凑详细行：短键、省略空值、长文本截断；字段顺序固定，便于签名稳定。 */
function compactRow(record: TaskDerived): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  putText(row, 'i', record.id);
  putText(row, 't', record.taskId);
  putText(row, 'p', record.parentId);
  putText(row, 'ty', record.taskType);
  putText(row, 'n', record.name);
  putText(row, 'o', record.owner);
  putText(row, 'c', record.coOwner);
  putText(row, 's', record.status);
  putText(row, 'pd', record.plannedDate);
  putText(row, 'ad', record.actualDate);
  if (record.workload !== null && record.workload !== undefined) row.w = record.workload;
  const progress = clip(record.progress);
  if (progress !== null) row.pr = progress;
  const riskNext = clip(record.riskNext);
  if (riskNext !== null) row.rk = riskNext;
  const deliverable = clip(record.deliverable);
  if (deliverable !== null) row.dv = deliverable;
  putText(row, 'tg', record.taskTag);
  putText(row, 'u', record.lastUpdated);
  if (record.isDelayed === '是') row.dl = record.delayDays;
  else if (record.isDelayed === '待补') row.dl = -1;
  return row;
}

/** 核心字段投影：供列表/筛选/最近任务与增量新任务使用，去掉进展、风险、交付物等长字段。 */
function coreRow(record: TaskDerived): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  putText(row, 't', record.taskId);
  if (!row.t) putText(row, 'i', record.id);
  putText(row, 'ty', record.taskType);
  putText(row, 'n', record.name);
  putText(row, 'o', record.owner);
  putText(row, 's', record.status);
  putText(row, 'pd', record.plannedDate);
  putText(row, 'ad', record.actualDate);
  if (record.workload !== null && record.workload !== undefined) row.w = record.workload;
  putText(row, 'tg', record.taskTag);
  if (record.isDelayed === '是') row.dl = record.delayDays;
  else if (record.isDelayed === '待补') row.dl = -1;
  return row;
}

function formatDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function shiftDate(dateText: string, days: number): string {
  const date = parseDate(dateText);
  if (!date) return dateText;
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
  return formatDate(next);
}

function weekRangeOf(dateText: string, offsetWeeks = 0): [string, string] | null {
  const date = parseDate(dateText);
  if (!date) return null;
  const offset = (date.getDay() + 6) % 7; // 周一为一周起点
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate() - offset + offsetWeeks * 7);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  return [formatDate(monday), formatDate(sunday)];
}

function monthRangeOf(dateText: string, offsetMonths = 0): [string, string] | null {
  const date = parseDate(dateText);
  if (!date) return null;
  const first = new Date(date.getFullYear(), date.getMonth() + offsetMonths, 1);
  const last = new Date(date.getFullYear(), date.getMonth() + offsetMonths + 1, 0);
  return [formatDate(first), formatDate(last)];
}

/** 负责人 / 标签分布：按数量倒序，最多 limit 项，超出注明其余省略。 */
function formatDistribution(
  counts: Record<string, number>,
  label: (key: string) => string,
  limit: number,
): string {
  const entries = Object.entries(counts)
    .filter(([, value]) => value > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (entries.length === 0) return '无';
  const text = entries
    .slice(0, limit)
    .map(([key, value]) => `${label(key)} ${value}`)
    .join('，');
  return entries.length > limit ? `${text}，其余省略` : text;
}

function isOpenStatus(status: string): boolean {
  return status !== '已完成' && status !== '取消';
}

function inDateRange(value: string | null | undefined, start: string, end: string): boolean {
  return Boolean(value) && value >= start && value <= end;
}

/** 全量统计摘要（叶子口径，不受明细预算限制）。 */
function buildSummary(records: readonly TaskDerived[], today: string): string {
  const leafs = records.filter(record => record.isLeaf);
  const stats = buildStats(leafs);
  const statusText = TASK_STATUSES.map(status => `${status} ${stats.statusCounts[status] ?? 0}`).join('，');
  const ownerText = formatDistribution(
    stats.ownerCounts,
    owner => (owner === '__unassigned__' ? '未分配' : owner),
    30,
  );
  const tagText = formatDistribution(
    stats.tagCounts,
    tag => (tag === '__untagged__' ? '无标签' : tag),
    20,
  );
  const todayRange: [string, string] = [today, today];
  const week = weekRangeOf(today) ?? todayRange;
  const nextWeek = weekRangeOf(today, 1) ?? todayRange;
  const windowCount = (range: [string, string], openOnly: boolean) =>
    leafs.filter(record =>
      inDateRange(record.plannedDate, range[0], range[1]) && (!openOnly || isOpenStatus(record.status)),
    ).length;
  const timeText = [
    `今天 ${windowCount(todayRange, false)}（未完成 ${windowCount(todayRange, true)}）`,
    `本周 ${windowCount(week, false)}（未完成 ${windowCount(week, true)}）`,
    `下周 ${windowCount(nextWeek, false)}（未完成 ${windowCount(nextWeek, true)}）`,
  ].join('；');
  return [
    `台账共 ${records.length} 条任务，其中叶子任务 ${stats.leaf} 条。`,
    `状态分布（叶子口径）：${statusText}。`,
    `延期 ${stats.delayed} 条；日期待补 ${stats.delayCounts['待补']} 条；累计工作量 ${stats.workload} 小时。`,
    `计划完成时间（叶子口径）：${timeText}。`,
    `负责人分布（叶子口径）：${ownerText}。`,
    `标签分布（叶子口径）：${tagText}。`,
    `今天日期：${today}。`,
  ].join('\n');
}

/** 仅统计类问题：针对匹配子集生成轻量摘要，不发送逐条明细。 */
function buildMatchedSummary(records: readonly TaskDerived[], today: string): string {
  const leafs = records.filter(record => record.isLeaf);
  const stats = buildStats(leafs);
  const statusText = TASK_STATUSES.map(status => `${status} ${stats.statusCounts[status] ?? 0}`).join('，');
  const ownerText = formatDistribution(
    stats.ownerCounts,
    owner => (owner === '__unassigned__' ? '未分配' : owner),
    15,
  );
  const tagText = formatDistribution(
    stats.tagCounts,
    tag => (tag === '__untagged__' ? '无标签' : tag),
    10,
  );
  return [
    `本轮条件匹配 ${records.length} 条任务（其中叶子 ${leafs.length} 条）。`,
    `状态分布（叶子口径）：${statusText}。`,
    `延期 ${stats.delayed} 条；日期待补 ${stats.delayCounts['待补']} 条；累计工作量 ${stats.workload} 小时。`,
    `负责人分布（叶子口径）：${ownerText}。`,
    `标签分布（叶子口径）：${tagText}。`,
    `今天日期：${today}。`,
  ].join('\n');
}

/** 字段值被用户文本包含即视为提及：长度≥2 直接包含，长度≥4 时任一 3 字片段包含也算。 */
function containsField(userText: string, value: string | null | undefined): boolean {
  const chars = Array.from((value ?? '').trim());
  if (chars.length < 2) return false;
  if (userText.includes(chars.join(''))) return true;
  if (chars.length >= 4) {
    for (let i = 0; i + 3 <= chars.length; i++) {
      if (userText.includes(chars.slice(i, i + 3).join(''))) return true;
    }
  }
  return false;
}

function matchesField(record: TaskDerived, text: string): boolean {
  const taskId = (record.taskId ?? '').trim();
  if (taskId && text.toLowerCase().includes(taskId.toLowerCase())) return true;
  if (containsField(text, record.name)) return true;
  if (containsField(text, record.owner)) return true;
  if (containsField(text, record.coOwner)) return true;
  if (splitTaskTags(record.taskTag).some(tag => containsField(text, tag))) return true;
  return false;
}

function hasModifyIntent(text: string): boolean {
  if (MODIFY_VERB_RE.test(text)) return true;
  if (/(?:帮我|请|麻烦)[\s\S]{0,16}(?:完成|删掉|新增|新建|添加|创建)/.test(text)) return true;
  if (/(?:把|将)[\s\S]{0,50}(?:标记|改|删|调整|完成|暂停|取消|启动|更新)\s*[。.!！]?$/.test(text)) return true;
  return false;
}

function extractFilters(text: string, today: string): QueryFilters {
  const statuses = new Set<string>();
  let notDone = false;
  const cleaned = text.replace(/未延期|没有延期|不延期|未逾期|没有逾期/g, '');
  if (/未完成|没完成|未结束|未做完|待完成/.test(cleaned)) notDone = true;
  if (/已完成|已结束|已做完/.test(cleaned)) statuses.add('已完成');
  if (/待启动|未开始|未启动/.test(cleaned)) statuses.add('待启动');
  if (/进行中|正在做|在做/.test(cleaned)) statuses.add('进行中');
  if (/暂停/.test(cleaned)) statuses.add('暂停');
  if (/取消|已取消/.test(cleaned)) statuses.add('取消');

  const delay = new Set<'是' | '待补'>();
  if (/延期|逾期|超期|拖期/.test(cleaned)) delay.add('是');
  if (/待补|缺日期|日期待补/.test(cleaned)) delay.add('待补');

  const dates: string[] = [];
  const dateRe = /\d{4}-\d{2}-\d{2}/g;
  let match: RegExpExecArray | null;
  while ((match = dateRe.exec(text)) !== null) {
    if (parseDate(match[0])) dates.push(match[0]);
  }
  const ranges: Array<[string, string]> = [];
  if (/今天|今日/.test(cleaned)) ranges.push([today, today]);
  if (/明天|明日/.test(cleaned)) {
    const next = shiftDate(today, 1);
    ranges.push([next, next]);
  }
  if (/昨天|昨日/.test(cleaned)) {
    const prev = shiftDate(today, -1);
    ranges.push([prev, prev]);
  }
  const week = weekRangeOf(today);
  const nextWeek = weekRangeOf(today, 1);
  const lastWeek = weekRangeOf(today, -1);
  if (/本周|这周|本星期|这个星期/.test(cleaned) && week) ranges.push(week);
  if (/下周|下星期|下个星期/.test(cleaned) && nextWeek) ranges.push(nextWeek);
  if (/上周|上星期|上个星期/.test(cleaned) && lastWeek) ranges.push(lastWeek);
  const month = monthRangeOf(today);
  const nextMonth = monthRangeOf(today, 1);
  if (/本月|这个月/.test(cleaned) && month) ranges.push(month);
  if (/下月|下个月/.test(cleaned) && nextMonth) ranges.push(nextMonth);

  const useActual = !/计划|到期|截止|应完成/.test(cleaned)
    && /(?:今天|今日|明天|昨天|本周|这周|上周|本月|这个月)(?:完成|做完|交付)/.test(cleaned);
  return { statuses, notDone, delay, date: { dates, ranges, useActual } };
}

function hasDateFilter(filter: DateFilter): boolean {
  return filter.dates.length > 0 || filter.ranges.length > 0;
}

function hasAnyFilters(filters: QueryFilters): boolean {
  return filters.statuses.size > 0 || filters.notDone || filters.delay.size > 0 || hasDateFilter(filters.date);
}

function matchesFilters(record: TaskDerived, filters: QueryFilters): boolean {
  if (filters.statuses.size > 0 || filters.notDone) {
    const statusHit = filters.statuses.has(record.status)
      || (filters.notDone && isOpenStatus(record.status));
    if (!statusHit) return false;
  }
  if (filters.delay.size > 0) {
    const delayed = record.isDelayed === '是' ? '是' : record.isDelayed === '待补' ? '待补' : null;
    if (!delayed || !filters.delay.has(delayed)) return false;
  }
  if (hasDateFilter(filters.date)) {
    const value = filters.date.useActual ? record.actualDate : record.plannedDate;
    if (!value) return false;
    const dateHit = filters.date.dates.includes(value)
      || filters.date.ranges.some(([start, end]) => value >= start && value <= end);
    if (!dateHit) return false;
  }
  return true;
}

/** 精确标识（taskId/name）优先，其次最近更新倒序，再按 id 升序。 */
function orderMatches(records: readonly TaskDerived[], text: string): TaskDerived[] {
  const exactIds = new Set<string>();
  for (const record of records) {
    const taskId = (record.taskId ?? '').trim();
    if (taskId && text.toLowerCase().includes(taskId.toLowerCase())) exactIds.add(record.id);
    else if (containsField(text, record.name)) exactIds.add(record.id);
  }
  return [...records].sort((a, b) => {
    const ra = exactIds.has(a.id) ? 0 : 1;
    const rb = exactIds.has(b.id) ? 0 : 1;
    if (ra !== rb) return ra - rb;
    const au = a.lastUpdated ?? '';
    const bu = b.lastUpdated ?? '';
    if (au !== bu) {
      if (!au) return 1;
      if (!bu) return -1;
      return bu.localeCompare(au);
    }
    return a.id.localeCompare(b.id);
  });
}

function orderRecent(records: readonly TaskDerived[]): TaskDerived[] {
  return [...records].sort((a, b) => {
    const au = a.lastUpdated ?? '';
    const bu = b.lastUpdated ?? '';
    if (au !== bu) {
      if (!au) return 1;
      if (!bu) return -1;
      return bu.localeCompare(au);
    }
    return a.id.localeCompare(b.id);
  });
}

/** FNV-1a 32 位哈希，输出 8 位十六进制字符串。 */
function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** 按预算与行数选择行；超出时停止并标记截断。 */
function selectRows(
  ordered: readonly TaskDerived[],
  rowOf: (record: TaskDerived) => Record<string, unknown>,
  maxChars: number,
  maxRows: number,
): SelectionBudget {
  const rows: Array<Record<string, unknown>> = [];
  const selected: TaskDerived[] = [];
  let size = 2; // []
  let truncated = false;
  for (const record of ordered) {
    if (rows.length >= maxRows) {
      truncated = true;
      break;
    }
    const row = rowOf(record);
    const cost = JSON.stringify(row).length + (rows.length === 0 ? 0 : 1);
    if (size + cost > maxChars) {
      truncated = true;
      break;
    }
    rows.push(row);
    selected.push(record);
    size += cost;
  }
  return { rows, selected, truncated };
}

function cacheKey(scope: SnapshotScope, sessionId: string): string {
  return `${scope === 'team' ? TEAM_SNAPSHOT_CACHE_PREFIX : SNAPSHOT_CACHE_PREFIX}${sessionId}`;
}

function readCache(scope: SnapshotScope, sessionId: string): SnapshotCache | null {
  try {
    const raw = scopedGetItem(cacheKey(scope, sessionId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SnapshotCache> | null;
    if (
      !parsed ||
      parsed.v !== 2 ||
      typeof parsed.sent !== 'object' ||
      parsed.sent === null ||
      !Array.isArray(parsed.known)
    ) {
      return null;
    }
    const sent: Record<string, SentEntry> = {};
    for (const [id, entry] of Object.entries(parsed.sent as Record<string, unknown>)) {
      if (
        entry &&
        typeof entry === 'object' &&
        typeof (entry as SentEntry).sig === 'string' &&
        (entry as SentEntry).row &&
        typeof (entry as SentEntry).row === 'object'
      ) {
        sent[id] = { sig: (entry as SentEntry).sig, row: (entry as SentEntry).row };
      }
    }
    return { v: 2, sent, known: parsed.known as string[] };
  } catch {
    return null;
  }
}

function writeCache(scope: SnapshotScope, sessionId: string, cache: SnapshotCache): void {
  scopedSetItem(cacheKey(scope, sessionId), JSON.stringify(cache));
}

/** 清理某个会话的个人与团队快照缓存；持久化异常静默忽略。 */
export function clearSnapshotCache(sessionId: string): void {
  scopedRemoveItem(cacheKey('personal', sessionId));
  scopedRemoveItem(cacheKey('team', sessionId));
}

function buildSignals(records: readonly TaskDerived[], userText: string, today: string): QuerySignals {
  const intentText = userText.replace(ASSIGNMENT_TAIL_RE, '').trim();
  return {
    intentText,
    fieldHits: intentText ? records.filter(record => matchesField(record, intentText)) : [],
    filters: extractFilters(intentText, today),
    listHint: LIST_HINT_RE.test(intentText),
    statHint: STAT_HINT_RE.test(intentText),
    modifyHint: hasModifyIntent(userText),
  };
}

function buildDelta(
  records: readonly TaskDerived[],
  prev: SnapshotCache,
  compactRows: Map<string, Record<string, unknown>>,
  signatures: Record<string, string>,
): {
  payload: string;
  added: number;
  changed: number;
  deleted: number;
  truncated: boolean;
  includedIds: string[];
  includedNew: number;
  includedChanged: number;
  includedDeletedIds: string[];
} {
  const knownSet = new Set(prev.known);
  const currentById = new Map(records.map(record => [record.id, record]));
  const newRecords = orderRecent(records.filter(record => !knownSet.has(record.id)));
  const changedRecords = orderRecent(records.filter(record => {
    const entry = prev.sent[record.id];
    return Boolean(entry) && entry.sig !== signatures[record.id];
  }));
  const deletedEntries = Object.keys(prev.sent)
    .filter(id => !currentById.has(id))
    .map(id => {
      const row = prev.sent[id].row;
      const display = row.t ?? row.i ?? id;
      return { id, display: String(display), label: row.n ? String(row.n) : '' };
    })
    .sort((a, b) => a.display.localeCompare(b.display));

  const newItems: Array<{ id: string; item: Record<string, unknown> }> = newRecords.map(record => ({
    id: record.id,
    item: coreRow(record),
  }));
  const changedItems: Array<{ id: string; item: Record<string, unknown> }> = [];
  for (const record of changedRecords) {
    const prevRow = prev.sent[record.id]?.row ?? {};
    const curRow = compactRows.get(record.id) ?? compactRow(record);
    const chg: Record<string, unknown> = {};
    const keys = new Set([...Object.keys(prevRow), ...Object.keys(curRow)]);
    for (const key of keys) {
      const before = prevRow[key];
      const after = curRow[key];
      if (JSON.stringify(before) !== JSON.stringify(after)) {
        chg[key] = after === undefined ? null : after;
      }
    }
    if (Object.keys(chg).length === 0) continue;
    const item: Record<string, unknown> = { t: curRow.t ?? curRow.i ?? record.taskId ?? record.id };
    if (curRow.n !== undefined) item.n = curRow.n;
    item.chg = chg;
    changedItems.push({ id: record.id, item });
  }

  const payload: { new: unknown[]; changed: unknown[]; deleted: string[] } = {
    new: [],
    changed: [],
    deleted: [],
  };
  let size = JSON.stringify(payload).length;
  let truncated = false;
  let includedNew = 0;
  let includedChanged = 0;
  const includedIds: string[] = [];
  const includedDeletedIds: string[] = [];
  const tryPush = (target: unknown[], item: unknown): boolean => {
    const cost = JSON.stringify(item).length + (target.length === 0 ? 0 : 1);
    if (size + cost > DELTA_MAX_CHARS) {
      truncated = true;
      return false;
    }
    target.push(item);
    size += cost;
    return true;
  };
  for (const deleted of deletedEntries) {
    if (!tryPush(payload.deleted, deleted.display)) break;
    includedDeletedIds.push(deleted.id);
  }
  if (!truncated) {
    for (const item of newItems) {
      if (!tryPush(payload.new, item.item)) break;
      includedIds.push(item.id);
      includedNew += 1;
    }
  }
  if (!truncated) {
    for (const item of changedItems) {
      if (!tryPush(payload.changed, item.item)) break;
      includedIds.push(item.id);
      includedChanged += 1;
    }
  }
  const hasAny = newItems.length + changedItems.length + deletedEntries.length > 0;
  if (!hasAny) {
    return {
      payload: '',
      added: 0,
      changed: 0,
      deleted: 0,
      truncated: false,
      includedIds: [],
      includedNew: 0,
      includedChanged: 0,
      includedDeletedIds: [],
    };
  }
  if (truncated && includedIds.length === 0 && includedDeletedIds.length === 0) {
    // 极端情况下第一项也超出预算：仍给出空结构并标记截断，由提示词说明总数。
    return {
      payload: JSON.stringify(payload),
      added: newItems.length,
      changed: changedItems.length,
      deleted: deletedEntries.length,
      truncated: true,
      includedIds,
      includedNew,
      includedChanged,
      includedDeletedIds,
    };
  }
  return {
    payload: JSON.stringify(payload),
    added: newItems.length,
    changed: changedItems.length,
    deleted: deletedEntries.length,
    truncated,
    includedIds,
    includedNew,
    includedChanged,
    includedDeletedIds,
  };
}

/**
 * 生成台账快照：摘要始终全量；明细按本轮意图选取相关任务详细行或核心清单，
 * 会话后续轮次只发送新增任务与变化字段（不再周期性重发全量明细）。
 */
export function buildLedgerSnapshot(
  records: readonly TaskDerived[],
  options: SnapshotOptions = {},
): LedgerSnapshot {
  const scope = options.scope ?? 'personal';
  const sessionId = options.summaryOnly ? null : (options.sessionId ?? null);
  const userText = options.userText ?? '';
  const today = options.today ?? localToday();
  const total = records.length;
  const summary = buildSummary(records, today);

  if (options.summaryOnly) {
    return {
      mode: 'full',
      summary,
      matchedSummary: '',
      matchedCount: 0,
      relatedRows: '',
      relatedCount: 0,
      detailTruncated: false,
      listRows: '',
      listCount: 0,
      listTruncated: false,
      recentRows: '',
      recentCount: 0,
      delta: '',
      deltaTruncated: false,
      total,
      included: 0,
      added: 0,
      changed: 0,
      deleted: 0,
      truncated: false,
      sessionId: null,
      summaryOnly: true,
    };
  }

  const compactRows = new Map<string, Record<string, unknown>>();
  const currentSignatures: Record<string, string> = {};
  for (const record of records) {
    const row = compactRow(record);
    compactRows.set(record.id, row);
    currentSignatures[record.id] = fnv1a(JSON.stringify(row));
  }

  const signals = buildSignals(records, userText, today);
  const hasFilters = hasAnyFilters(signals.filters);
  const hasFieldSignal = signals.fieldHits.length > 0;
  let matched: TaskDerived[] = [];
  if (hasFieldSignal || hasFilters || signals.listHint) {
    const base = hasFieldSignal ? signals.fieldHits : records;
    matched = hasFilters ? base.filter(record => matchesFilters(record, signals.filters)) : base;
  }
  matched = signals.modifyHint && !hasFieldSignal && !hasFilters && !signals.listHint
    ? []
    : matched;

  const matchedCount = matched.length;
  const orderedMatched = orderMatches(matched, signals.intentText);
  const statOnly = signals.statHint && !signals.listHint && !signals.modifyHint;

  let matchedSummary = '';
  let relatedRows = '';
  let relatedCount = 0;
  let detailTruncated = false;
  let listRows = '';
  let listCount = 0;
  let listTruncated = false;
  let recentRows = '';
  let recentCount = 0;
  const selectedIds: string[] = [];

  if (statOnly && (hasFilters || hasFieldSignal)) {
    matchedSummary = buildMatchedSummary(matched, today);
  } else if (matchedCount > 0) {
    const batchModify = signals.modifyHint && /(全部|所有|批量|每个)/.test(signals.intentText);
    const useDetail = !signals.listHint && !batchModify && matchedCount <= RELATED_DETAIL_MAX_ROWS;
    if (useDetail) {
      const selection = selectRows(
        orderedMatched,
        compactRow,
        RELATED_DETAIL_MAX_CHARS,
        RELATED_DETAIL_MAX_ROWS,
      );
      relatedCount = selection.selected.length;
      relatedRows = selection.rows.length > 0 ? JSON.stringify(selection.rows) : '';
      detailTruncated = selection.selected.length < matchedCount;
      selectedIds.push(...selection.selected.map(record => record.id));
    } else {
      const selection = selectRows(
        orderedMatched,
        coreRow,
        LIST_PROJECTION_MAX_CHARS,
        LIST_PROJECTION_MAX_ROWS,
      );
      listCount = selection.selected.length;
      listRows = selection.rows.length > 0 ? JSON.stringify(selection.rows) : '';
      listTruncated = selection.selected.length < matchedCount;
      selectedIds.push(...selection.selected.map(record => record.id));
    }
  } else if (
    matchedCount === 0
    && !signals.modifyHint
    && !signals.listHint
    && !signals.statHint
    && !hasFilters
    && !hasFieldSignal
    && !SMALL_TALK_RE.test(userText.trim())
  ) {
    const recent = orderRecent(records).slice(0, RECENT_FALLBACK_ROWS);
    recentCount = recent.length;
    recentRows = recent.length > 0 ? JSON.stringify(recent.map(coreRow)) : '';
    selectedIds.push(...recent.map(record => record.id));
  }

  const prev = sessionId ? readCache(scope, sessionId) : null;
  let delta = '';
  let deltaTruncated = false;
  let added = 0;
  let changed = 0;
  let deleted = 0;
  let deltaIncludedIds: string[] = [];
  let deltaIncludedNew = 0;
  let deltaIncludedChanged = 0;
  let deltaIncludedDeletedIds: string[] = [];
  if (prev) {
    const result = buildDelta(records, prev, compactRows, currentSignatures);
    delta = result.payload;
    deltaTruncated = result.truncated;
    added = result.added;
    changed = result.changed;
    deleted = result.deleted;
    deltaIncludedIds = result.includedIds;
    deltaIncludedNew = result.includedNew;
    deltaIncludedChanged = result.includedChanged;
    deltaIncludedDeletedIds = result.includedDeletedIds;
  }

  const trackIds = new Set<string>([...selectedIds, ...deltaIncludedIds]);

  if (sessionId) {
    const sent: Record<string, SentEntry> = prev ? { ...prev.sent } : {};
    for (const id of deltaIncludedDeletedIds) delete sent[id];
    for (const id of trackIds) {
      sent[id] = { sig: currentSignatures[id], row: compactRows.get(id) ?? {} };
    }
    // 首次建立基线时记录全部现存任务；后续新增任务只有真正发送后才加入 known，
    // 避免增量预算截断导致未发送的新任务被永久漏报。
    const prevKnown = prev ? new Set(prev.known) : null;
    const known = new Set<string>();
    for (const id of Object.keys(currentSignatures)) {
      if (!prevKnown || prevKnown.has(id) || trackIds.has(id)) known.add(id);
    }
    writeCache(scope, sessionId, { v: 2, sent, known: [...known] });
  }

  const included = relatedCount + listCount + recentCount + deltaIncludedNew + deltaIncludedChanged;
  return {
    mode: prev ? 'delta' : 'full',
    summary,
    matchedSummary,
    matchedCount,
    relatedRows,
    relatedCount,
    detailTruncated,
    listRows,
    listCount,
    listTruncated,
    recentRows,
    recentCount,
    delta,
    deltaTruncated,
    total,
    included,
    added,
    changed,
    deleted,
    truncated: detailTruncated || listTruncated || deltaTruncated,
    sessionId,
  };
}

function appendSnapshotSections(
  lines: string[],
  snapshot: LedgerSnapshot,
  label: string,
  summaryOnly: boolean,
): void {
  lines.push(`【${label} · 全量摘要${summaryOnly ? '（仅摘要，未附明细）' : ''}】`, snapshot.summary, '');
  if (summaryOnly) return;

  if (snapshot.matchedSummary) {
    lines.push(`【${label} · 条件匹配摘要】`, snapshot.matchedSummary, '');
  }
  if (snapshot.relatedRows) {
    lines.push(`【${label} · 本轮相关任务】（完整字段，按相关性选取）`, snapshot.relatedRows, '');
  }
  if (snapshot.listRows) {
    lines.push(`【${label} · 本轮任务清单】（核心字段）`, snapshot.listRows, '');
  }
  if (snapshot.matchedCount > 0 && (snapshot.relatedRows || snapshot.listRows || snapshot.detailTruncated || snapshot.listTruncated)) {
    const includedCount = snapshot.relatedCount + snapshot.listCount;
    if (snapshot.detailTruncated || snapshot.listTruncated) {
      lines.push(
        `注意：${label}本轮共匹配 ${snapshot.matchedCount} 条任务，以上仅提供 ${includedCount} 条（其余未列出）；如需继续扩大范围请先请用户缩小条件，批量操作前必须确认范围。`,
        '',
      );
    } else if (includedCount > 0) {
      lines.push(`${label}本轮共匹配 ${snapshot.matchedCount} 条任务，已全部列出。`, '');
    }
  }
  if (snapshot.recentRows) {
    lines.push(`【${label} · 最近更新的任务】（核心字段，仅供参考）`, snapshot.recentRows, '');
  }
  if (snapshot.mode === 'delta') {
    if (!snapshot.delta) {
      lines.push(`【${label} · 本轮变化】本轮相比上一轮快照无变化。`, '');
    } else {
      lines.push(
        `【${label} · 本轮变化】以下为本会话上一轮同步后的变化（new=新增任务核心字段；changed 仅列变化字段 chg；deleted=删除/归档的任务ID）；未列出的任务视为未变化。`,
        snapshot.delta,
        '',
      );
      if (snapshot.deltaTruncated) {
        lines.push(
          `注意：${label}本轮变化较多（新增 ${snapshot.added} 条、变更 ${snapshot.changed} 条、删除 ${snapshot.deleted} 条），以上为部分变化；需要完整变更时请先请用户缩小范围。`,
          '',
        );
      }
    }
  }
}

/**
 * 组装发送给台账助手的提示词。指令为模型侧协议，不参与界面文案。
 */
export function buildChatPrompt(
  userText: string,
  snapshot: LedgerSnapshot,
  today: string,
  team?: TeamChatContext,
): string {
  const lines: string[] = [
    '你是「台账助手」。用简洁自然语言回答用户，可查询与操作个人台账和团队台账。',
    '需要修改台账时，在回答末尾追加一个 ```ledger-actions 代码块，内容为 JSON：',
    '{"version":1,"ledger":"personal"|"team","actions":[...]}',
    '可用动作（个人台账与团队台账通用）：',
    '- {"op":"create","task":{name,owner,taskType,plannedDate,parentId?,coOwner?,status?,actualDate?,workload?,progress?,riskNext?,deliverable?,taskTag?}}',
    '- {"op":"update","target":{id|taskId|name},"patch":{字段:新值}}',
    '- {"op":"batchUpdate","targets":[{id|taskId|name}],"patch":{字段:新值}}',
    '- {"op":"delete","targets":[{id|taskId|name}]}',
    '仅团队台账可用：',
    '- {"op":"assign","target":{id|taskId|name},"owner":"用户名"}',
    '- {"op":"move","target":{id|taskId|name},"parent":{id|taskId|name}|null}',
    '规则：',
    '- 需要修改台账时，只在最终回答末尾输出一个 ```ledger-actions 动作块（单次最多 50 条动作），且整块只能针对一个台账；没有修改时不输出动作块；不要编造任务 ID。',
    '- 修改个人台账时输出 "ledger":"personal"（省略时按个人台账处理）；修改团队台账时必须输出 "ledger":"team"。',
    '- 一次回答只能处理一个台账的动作；如果用户要求同时修改个人与团队，先完成一个台账并提示用户继续另一个。',
    '- 修改任务时优先使用明细中的任务ID（t）作为 target；明细中没有的任务不要猜测，需要时先请用户缩小范围。团队台账中 t 为任务ID(code)、o 为负责人姓名、p 为上级任务内部ID。',
    '- 需要查询外部网页、GitHub、本机文件或执行命令时，可正常调用当前会话提供的工具（如 web_search、web_fetch、pwsh 等）；不要使用工具直接修改台账数据（本地库文件、团队缓存或服务端 API）。',
    '- 需要向用户补充确认时直接用自然语言提问，不要调用 ask_user_question。',
    '- 状态只能是 待启动 / 进行中 / 已完成 / 暂停 / 取消；日期格式 YYYY-MM-DD。',
    '- 个人台账标记为「已完成」时必须同时给出 actualDate 与 workload（小时）。团队台账标记为「已完成」时必须给出 actualDate；叶子任务还必须给出 workload（小时）；缺少时先询问，不得编造。',
    '- 个人台账删除父任务会递归移入归档；团队台账 delete 表示归档（软删除，连同子树），不是彻底删除。恢复/彻底删除、任务类型管理、用户管理、备份恢复不在助手操作范围，需要时引导用户到对应界面。',
    '- 团队台账负责人变更只能使用 assign 动作，不得写入 update.patch.owner；上级变更只能使用 move 动作，不得写入 update.patch.parentId（move 只改上级，不自动改任务类型或任务ID）。',
    '- 团队台账新建任务可省略 taskId 由系统生成；parentId 只支持已有任务（使用内部ID p 或任务ID t）；父子任务同时新建需分两轮，新建任务也不能在同一批中被后续动作引用。',
    '- 团队台账的负责人、任务类型只能使用快照中提供的可指派用户/任务类型；不得猜测不存在的用户或类型。system_admin 创建团队任务必须指定负责人，其他角色省略负责人时默认本人。',
    '- 未指明台账且两边都有匹配时：查询需说明结果来自哪个台账，修改前必须先反问用户确认目标台账。',
    '- 团队写操作仅在已登录且在线时可执行；未登录/离线时不得声称团队操作已完成；离线可基于缓存回答只读问题。',
    `- 今天是 ${today}。`,
    `- ${FIELD_GLOSSARY}`,
    '- 摘要覆盖全量统计；任务明细是本轮按问题或变化选取的裁剪视图（不是全量清单），未出现的任务不要臆测；需要更完整清单时先请用户按负责人/状态/标签/时间缩小范围，或引导使用台账导出。',
    '- 若提示某段明细或变化被截断，而用户要求批量/全量操作或完整清单，必须先反问用户缩小范围，不能只对已提供的子集执行批量修改，也不能声称已覆盖全部。',
    '- 统计、数量、分布类问题可直接依据摘要与条件匹配摘要回答。',
    '',
  ];

  appendSnapshotSections(lines, snapshot, '个人台账', Boolean(snapshot.summaryOnly));

  if (!team || !team.loggedIn) {
    lines.push('【团队台账】未登录，无法读取或操作团队台账；如需团队台账查询或修改，请先登录。', '');
  } else {
    lines.push(
      `【团队台账】${team.online
        ? '在线，可查询与修改；写操作需用户确认并经服务端权限校验。'
        : '当前服务不可用，以下为本地缓存只读数据，不能执行团队写操作，数据可能过期。'}`,
      '',
    );
    if (team.taskTypes && team.taskTypes.length > 0) {
      lines.push(`团队任务类型：${team.taskTypes.map(item => `${item.code}（${item.name}）`).join('、')}`, '');
    }
    if (team.assignableUsers && team.assignableUsers.length > 0) {
      const suffix = team.assignableUsers.length >= 30 ? '（仅列出前 30 人，其余省略）' : '';
      lines.push(`团队可指派用户：${team.assignableUsers.join('、')}${suffix}`, '');
    }
    if (team.snapshot) {
      appendSnapshotSections(lines, team.snapshot, '团队台账', Boolean(team.snapshot.summaryOnly));
    } else {
      lines.push('团队台账当前无任务数据。', '');
    }
  }

  lines.push(USER_QUESTION_MARKER, userText);
  return lines.join('\n');
}
