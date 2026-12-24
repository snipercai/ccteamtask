import { buildStats } from '../dashboard';
import { localToday } from '../compute';
import { splitTaskTags, TASK_STATUSES, type TaskDerived } from '../types';
import { scopedGetItem, scopedRemoveItem, scopedSetItem } from '../userStorage';

/** 全量模式下明细的字符预算。 */
export const FULL_SNAPSHOT_MAX_CHARS = 12000;

/** 增量模式下本轮变化明细的字符预算。 */
export const DELTA_MAX_CHARS = 6000;

/** 距上次全量刷新多少轮后强制回到全量。 */
export const FULL_REFRESH_TURNS = 6;

/** 会话级快照缓存的宿主 kv 键前缀。 */
export const SNAPSHOT_CACHE_PREFIX = 'dsh-ccteamtask:chat-snapshot:';

/** 用户原文在提示词中的分隔标记；投影消息时只展示其后的内容。 */
export const USER_QUESTION_MARKER = '<<<USER_QUESTION>>>';

/** 长文本字段截断长度。 */
const TEXT_MAX = 80;

/** 命中状态词时必须先出现这些全局提示词，避免「标记为已完成」把全部已完成任务视为命中。 */
const GLOBAL_HINTS = ['所有', '全部', '每个', '哪些', '多少', '列出', '统计', '分别', '汇总'];

/** 紧凑字段对照，供模型理解短键。 */
const FIELD_GLOSSARY =
  '字段对照：i=id, t=taskId, p=parentId, ty=taskType, n=name, o=owner, c=coOwner, s=status, ' +
  'pd=plannedDate, ad=actualDate, w=workload, pr=progress, rk=riskNext, dv=deliverable, tg=taskTag, ' +
  'u=lastUpdated, dl=延期天数（-1 表示日期待补）';

export type SnapshotMode = 'full' | 'delta';

export interface LedgerSnapshot {
  mode: SnapshotMode;
  summary: string;
  /** full: JSON 数组；delta: {"rows":[...],"deleted":["id"]}。 */
  data: string;
  total: number;
  included: number;
  added: number;
  changed: number;
  deleted: number;
  truncated: boolean;
  sessionId: string | null;
}

export interface SnapshotOptions {
  /** 用户本轮输入，用于挑选相关任务。 */
  userText?: string;
  /** DSH 会话 ID；缺省时不使用增量缓存。 */
  sessionId?: string;
  /** 今天的 YYYY-MM-DD；缺省时回退 localToday（仅为兼容旧调用，Panel 应显式传入）。 */
  today?: string;
}

interface SnapshotCache {
  v: 1;
  /** 已发送给模型的任务 id → 签名。 */
  sent: Record<string, string>;
  /** 上次同步时存在的全部任务 id，用于区分「真正新增」与「从未发送过」。 */
  known: string[];
  turnsSinceFull: number;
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

/** 紧凑行：短键、省略空值、长文本截断；字段顺序固定，便于签名稳定。 */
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

/** 全量统计摘要（叶子口径，不受明细预算限制）。 */
function buildSummary(records: readonly TaskDerived[], today: string): string {
  const stats = buildStats(records.filter(record => record.isLeaf));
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
  return [
    `台账共 ${records.length} 条任务，其中叶子任务 ${stats.leaf} 条。`,
    `状态分布（叶子口径）：${statusText}。`,
    `延期 ${stats.delayed} 条；日期待补 ${stats.delayCounts['待补']} 条；累计工作量 ${stats.workload} 小时。`,
    `负责人分布（叶子口径）：${ownerText}。`,
    `标签分布（叶子口径）：${tagText}。`,
    `今天日期：${today}。`,
  ].join('\n');
}

function hasGlobalHint(text: string): boolean {
  return GLOBAL_HINTS.some(hint => text.includes(hint));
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

function isHit(record: TaskDerived, userText: string, allowStatus: boolean): boolean {
  const taskId = (record.taskId ?? '').trim();
  if (taskId && userText.includes(taskId)) return true;
  if (containsField(userText, record.name)) return true;
  if (containsField(userText, record.owner)) return true;
  if (containsField(userText, record.coOwner)) return true;
  if (splitTaskTags(record.taskTag).some(tag => containsField(userText, tag))) return true;
  if (allowStatus && userText.includes(record.status)) return true;
  return false;
}

/** 本轮用户文本命中的任务 id 集合（复用 isHit 判定）。 */
function collectHitIds(records: readonly TaskDerived[], userText: string): Set<string> {
  const allowStatus = hasGlobalHint(userText);
  const hitIds = new Set<string>();
  for (const record of records) {
    if (isHit(record, userText, allowStatus)) hitIds.add(record.id);
  }
  return hitIds;
}

/**
 * 按优先级排序：命中任务 → 命中任务祖先链 → 叶子任务 → 其余；
 * 同优先级内 lastUpdated 倒序（空值最后），再按 id 升序。
 */
function orderByPriority(records: readonly TaskDerived[], userText: string): TaskDerived[] {
  const byId = new Map(records.map(record => [record.id, record]));
  const hitIds = collectHitIds(records, userText);
  const ancestorIds = new Set<string>();
  for (const id of hitIds) {
    let current = byId.get(id)?.parentId ?? null;
    while (current && !ancestorIds.has(current)) {
      ancestorIds.add(current);
      current = byId.get(current)?.parentId ?? null;
    }
  }
  const rank = (record: TaskDerived): number => {
    if (hitIds.has(record.id)) return 0;
    if (ancestorIds.has(record.id)) return 1;
    return record.isLeaf ? 2 : 3;
  };
  return [...records].sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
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

/** FNV-1a 32 位哈希，输出 8 位十六进制字符串。 */
function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function signatureOf(record: TaskDerived): string {
  return fnv1a(JSON.stringify(compactRow(record)));
}

/** 全量选择：按优先级累加紧凑行 JSON 长度（含逗号），超出预算截断。 */
function selectFull(
  records: readonly TaskDerived[],
  userText: string,
): { rows: Array<Record<string, unknown>>; selected: TaskDerived[]; truncated: boolean } {
  const ordered = orderByPriority(records, userText);
  const rows: Array<Record<string, unknown>> = [];
  const selected: TaskDerived[] = [];
  let size = 2; // []
  let truncated = false;
  for (const record of ordered) {
    const row = compactRow(record);
    const cost = JSON.stringify(row).length + (rows.length === 0 ? 0 : 1);
    if (size + cost > FULL_SNAPSHOT_MAX_CHARS) {
      truncated = true;
      break;
    }
    rows.push(row);
    selected.push(record);
    size += cost;
  }
  return { rows, selected, truncated };
}

function cacheKey(sessionId: string): string {
  return `${SNAPSHOT_CACHE_PREFIX}${sessionId}`;
}

function readCache(sessionId: string): SnapshotCache | null {
  try {
    const raw = scopedGetItem(cacheKey(sessionId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SnapshotCache> | null;
    if (
      !parsed ||
      parsed.v !== 1 ||
      typeof parsed.turnsSinceFull !== 'number' ||
      typeof parsed.sent !== 'object' ||
      parsed.sent === null ||
      !Array.isArray(parsed.known)
    ) {
      return null;
    }
    return {
      v: 1,
      sent: parsed.sent as Record<string, string>,
      known: parsed.known as string[],
      turnsSinceFull: parsed.turnsSinceFull,
    };
  } catch {
    return null;
  }
}

function writeCache(sessionId: string, cache: SnapshotCache): void {
  scopedSetItem(cacheKey(sessionId), JSON.stringify(cache));
}

/** 清理某个会话的快照缓存；持久化异常静默忽略。 */
export function clearSnapshotCache(sessionId: string): void {
  scopedRemoveItem(cacheKey(sessionId));
}

/**
 * 生成台账快照：摘要始终全量，明细按「全量 + 相关任务」或「会话增量」二选一。
 */
export function buildLedgerSnapshot(
  records: readonly TaskDerived[],
  options: SnapshotOptions = {},
): LedgerSnapshot {
  const sessionId = options.sessionId ?? null;
  const userText = options.userText ?? '';
  const today = options.today ?? localToday();
  const total = records.length;
  const summary = buildSummary(records, today);

  const currentSignatures: Record<string, string> = {};
  for (const record of records) currentSignatures[record.id] = signatureOf(record);

  if (sessionId) {
    const prev = readCache(sessionId);
    if (prev) {
      const knownSet = new Set(prev.known);
      const newIds: string[] = [];
      const changedIds: string[] = [];
      const deletedIds: string[] = [];
      for (const id of Object.keys(currentSignatures)) {
        if (!knownSet.has(id)) newIds.push(id);
        else if (id in prev.sent && prev.sent[id] !== currentSignatures[id]) changedIds.push(id);
      }
      for (const id of Object.keys(prev.sent)) {
        if (!(id in currentSignatures)) deletedIds.push(id);
      }
      // 从未发送过、但本轮用户明确提及的任务也要补进增量。
      const hitUnsentIds: string[] = [];
      if (userText) {
        for (const id of collectHitIds(records, userText)) {
          if (!(id in prev.sent)) hitUnsentIds.push(id);
        }
      }

      const changeCount = newIds.length + changedIds.length;
      const tooMany =
        changeCount > 80 ||
        deletedIds.length > 30 ||
        changeCount + deletedIds.length > Math.max(1, Math.floor(total * 0.4));

      if (prev.turnsSinceFull < FULL_REFRESH_TURNS && !tooMany) {
        const rowIds = new Set<string>([...newIds, ...changedIds, ...hitUnsentIds]);
        const orderedRows = orderByPriority(records, userText).filter(record => rowIds.has(record.id));
        const rows = orderedRows.map(compactRow);
        const deleted = [...deletedIds].sort((a, b) => a.localeCompare(b));
        const data = JSON.stringify({ rows, deleted });
        if (data.length <= DELTA_MAX_CHARS) {
          const sent = { ...prev.sent };
          for (const id of deletedIds) delete sent[id];
          for (const record of orderedRows) sent[record.id] = currentSignatures[record.id];
          writeCache(sessionId, {
            v: 1,
            sent,
            known: Object.keys(currentSignatures),
            turnsSinceFull: prev.turnsSinceFull + 1,
          });
          return {
            mode: 'delta',
            summary,
            data,
            total,
            included: rows.length,
            added: newIds.length,
            changed: changedIds.length,
            deleted: deletedIds.length,
            truncated: false,
            sessionId,
          };
        }
      }
    }
  }

  const selection = selectFull(records, userText);
  if (sessionId) {
    const sent: Record<string, string> = {};
    for (const record of selection.selected) sent[record.id] = currentSignatures[record.id];
    writeCache(sessionId, {
      v: 1,
      sent,
      known: Object.keys(currentSignatures),
      turnsSinceFull: 0,
    });
  }
  return {
    mode: 'full',
    summary,
    data: JSON.stringify(selection.rows),
    total,
    included: selection.rows.length,
    added: 0,
    changed: 0,
    deleted: 0,
    truncated: selection.truncated,
    sessionId,
  };
}

/**
 * 组装发送给台账助手的提示词。指令为模型侧协议，不参与界面文案。
 */
export function buildChatPrompt(userText: string, snapshot: LedgerSnapshot, today: string): string {
  const lines: string[] = [
    '你是「个人台账助手」。用简洁自然语言回答用户。',
    '需要修改台账时，在回答末尾追加一个 ```ledger-actions 代码块，内容为 JSON：',
    '{"version":1,"actions":[...]}',
    '可用动作：',
    '- {"op":"create","task":{name,owner,taskType,plannedDate,parentId?,coOwner?,status?,actualDate?,workload?,progress?,riskNext?,deliverable?,taskTag?}}',
    '- {"op":"update","target":{id|taskId|name},"patch":{字段:新值}}',
    '- {"op":"batchUpdate","targets":[{id|taskId|name}],"patch":{字段:新值}}',
    '- {"op":"delete","targets":[{id|taskId|name}]}',
    '规则：',
    '- 需要修改台账时，只在最终回答末尾输出一个 ```ledger-actions 动作块（单次最多 50 条动作）；没有修改时不输出动作块；不要编造任务 ID。',
    '- 需要查询外部网页、GitHub、本机文件或执行命令时，可正常调用当前会话提供的工具（如 web_search、web_fetch、pwsh 等）；不要使用工具直接修改台账数据（本地库文件或应用状态）。',
    '- 需要向用户补充确认时直接用自然语言提问，不要调用 ask_user_question。',
    '- 状态只能是 待启动 / 进行中 / 已完成 / 暂停 / 取消；日期格式 YYYY-MM-DD。',
    '- 标记为「已完成」时必须同时给出 actualDate 与 workload（小时）。',
    '- 删除父任务会递归删除后代，执行前会由用户确认。',
    `- 今天是 ${today}。`,
    `- ${FIELD_GLOSSARY}`,
    '- 摘要覆盖全量统计；任务明细可能只包含相关或本轮变化的任务，未出现的任务不要臆测；需要更完整列表时先请用户按负责人/状态/标签/时间缩小范围。',
    '',
    '【全量摘要】',
    snapshot.summary,
    '',
  ];
  if (snapshot.mode === 'full') {
    lines.push('【台账明细】（紧凑 JSON 数组）', snapshot.data);
    if (snapshot.truncated) {
      lines.push(
        `注意：台账共 ${snapshot.total} 条，本次明细只提供 ${snapshot.included} 条（其余仅汇总统计）；无法确认的任务请先反问，不要猜测。`,
      );
    }
  } else {
    const deltaNote =
      snapshot.included === 0 && snapshot.deleted === 0
        ? '【本轮变化】本轮相比上一轮快照无变化，未列出的任务视为未变化。'
        : `【本轮变化】以下为本会话上一轮同步后的变化。本轮提供 ${snapshot.included} 条任务明细（新增、变更或此前未提供）；删除 ${snapshot.deleted} 条；未列出的任务视为未变化。`;
    lines.push(deltaNote, snapshot.data);
  }
  lines.push('', USER_QUESTION_MARKER, userText);
  return lines.join('\n');
}
