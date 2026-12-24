/** 持久化任务字段类型。 */
export type TaskStatus = '待启动' | '进行中' | '已完成' | '暂停' | '取消';

export const TASK_STATUSES: readonly TaskStatus[] = ['待启动', '进行中', '已完成', '暂停', '取消'];

/** 任务类型选项：编码（大写英文缩写，1-4 位）+ 分类名称。 */
export interface TaskTypeOption {
  code: string;
  name: string;
}

/** 任务类型预置分类（单选项，可新增）。 */
export const TASK_TYPE_PRESETS: readonly TaskTypeOption[] = [
  { code: 'DS', name: '数据安全' },
  { code: 'PO', name: '平台运维' },
  { code: 'PD', name: '平台研发' },
  { code: 'DT', name: '传输通道' },
  { code: 'PM', name: '项目管理' },
  { code: 'SP', name: '专项任务' },
  { code: 'OM', name: '运营管理' },
  { code: 'TM', name: '团队管理' },
  { code: 'CP', name: '党建纪检' },
  { code: 'GA', name: '综合事务' },
  { code: 'IM', name: '个人事务' },
];

/** 任务标签预置项（多选项，可新增）。 */
export const TASK_TAG_PRESETS: readonly string[] = ['OKR任务', '领导交办'];

/** 任务类型编码是否合法：1-4 位大写字母。 */
export function isValidTaskTypeCode(value: string | null | undefined): boolean {
  return /^[A-Z]{1,4}$/.test((value ?? '').trim());
}

/** 提取任务类型编码：支持新编码（DS）与旧格式「名称(缩写)」；非法返回空串。 */
export function taskTypeCode(value: string | null | undefined): string {
  const v = (value ?? '').trim();
  if (/^[A-Z]{1,4}$/.test(v)) return v;
  const m = /^\s*(.+?)\s*[(（]([A-Z]{1,4})[)）]\s*$/.exec(v);
  return m ? m[2] : '';
}

/** 旧格式解析：名称(大写缩写)；非法返回 null（仅供历史数据迁移使用）。 */
export function parseTaskType(value: string | null | undefined): { name: string; abbr: string } | null {
  const m = /^\s*(.+?)\s*\(([A-Z]{1,4})\)\s*$/.exec(value ?? '');
  if (!m) return null;
  return { name: m[1].trim(), abbr: m[2] };
}

/** 任务类型展示名：编码对应的分类名称；未知编码回退编码本身。 */
export function taskTypeLabel(code: string | null | undefined, options: readonly TaskTypeOption[]): string {
  const c = taskTypeCode(code);
  if (!c) return '';
  const hit = options.find(o => o.code === c);
  return hit ? hit.name : c;
}

/** 状态胶囊色调：neutral 待启动 / brand 进行中 / done 已完成 / warn 暂停 / cancel 取消。 */
export type StatusTone = 'neutral' | 'brand' | 'done' | 'warn' | 'cancel';

/** 状态到胶囊色调的映射，未知状态回落中性色。 */
export function statusTone(status: string | null | undefined): StatusTone {
  switch (status) {
    case '进行中': return 'brand';
    case '已完成': return 'done';
    case '暂停': return 'warn';
    case '取消': return 'cancel';
    default: return 'neutral';
  }
}

/** 任务标签拆分：兼容中英文逗号 / 分号 / 顿号。 */
export function splitTaskTags(value: string | null | undefined): string[] {
  return (value ?? '').split(/[,，;；、]/).map(s => s.trim()).filter(Boolean);
}

/** 任务标签合并：去重后以英文逗号连接。 */
export function joinTaskTags(tags: readonly string[]): string {
  return [...new Set(tags.map(s => s.trim()).filter(Boolean))].join(',');
}

/** 17 个持久化原始字段，存个人库文件；history 记录修改历史（多行文本，仅个人任务使用）。 */
export interface TaskRecord {
  id: string;
  parentId: string | null;
  taskType: string;
  taskId: string;
  name: string;
  owner: string;
  coOwner: string;
  status: TaskStatus;
  plannedDate: string | null;
  actualDate: string | null;
  workload: number | null;
  progress: string;
  riskNext: string;
  deliverable: string;
  taskTag: string;
  lastUpdated: string | null;
  history: string;
}

/** 运行时派生字段，不持久化。 */
export interface TaskDerived extends TaskRecord {
  isLeaf: boolean;
  isDelayed: '是' | '否' | '待补';
  delayDays: number;
}

/** 18 列展示顺序（列 id；delayDays / isLeaf 为派生列）。 */
export const COLUMN_IDS = [
  'id', 'parentId', 'taskType', 'taskId', 'name', 'owner', 'coOwner', 'status',
  'plannedDate', 'actualDate', 'delayDays', 'workload', 'progress', 'riskNext',
  'deliverable', 'taskTag', 'isLeaf', 'lastUpdated',
] as const;

export type ColumnId = (typeof COLUMN_IDS)[number];

/** 个人台账展示列：18 列 + 只读历史信息列（团队台账仍使用 COLUMN_IDS）。 */
export const PERSONAL_COLUMN_IDS = [...COLUMN_IDS, 'history'] as const;

export type PersonalColumnId = ColumnId | 'history';
