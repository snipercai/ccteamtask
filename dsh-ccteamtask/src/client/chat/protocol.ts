import { TASK_STATUSES, type TaskRecord } from '../types';

/** 对话中约定的动作块语言标记。 */
export const ACTION_FENCE = 'ledger-actions';

/** 单次对话最多允许的动作条数。 */
export const MAX_ACTIONS = 50;

export type ActionLedger = 'personal' | 'team';

export type ActionOp = 'create' | 'update' | 'batchUpdate' | 'delete' | 'assign' | 'move';

/** 任务引用：按 id → taskId → name 的顺序解析。 */
export interface TaskRef {
  id?: string;
  taskId?: string;
  name?: string;
}

export interface CreateAction {
  op: 'create';
  task: Partial<TaskRecord>;
}

export interface UpdateAction {
  op: 'update';
  target: TaskRef;
  patch: Partial<TaskRecord>;
}

export interface BatchUpdateAction {
  op: 'batchUpdate';
  targets: TaskRef[];
  patch: Partial<TaskRecord>;
}

export interface DeleteAction {
  op: 'delete';
  targets: TaskRef[];
}

export interface AssignAction {
  op: 'assign';
  target: TaskRef;
  owner: string;
}

export interface MoveAction {
  op: 'move';
  target: TaskRef;
  parent: TaskRef | null;
}

export type LedgerAction =
  | CreateAction
  | UpdateAction
  | BatchUpdateAction
  | DeleteAction
  | AssignAction
  | MoveAction;

export interface ParsedActions {
  ledger: ActionLedger;
  actions: LedgerAction[];
  /** i18n key；有值时表示整批不可用。 */
  error?: string;
}

const PATCH_KEYS = [
  'parentId', 'taskType', 'taskId', 'name', 'owner', 'coOwner', 'status',
  'plannedDate', 'actualDate', 'workload', 'progress', 'riskNext', 'deliverable',
  'taskTag', 'lastUpdated',
] as const;

const CREATE_KEYS = PATCH_KEYS;

const ALLOWED_KEYS: Record<ActionOp, readonly string[]> = {
  create: ['op', 'task'],
  update: ['op', 'target', 'patch'],
  batchUpdate: ['op', 'targets', 'patch'],
  delete: ['op', 'targets'],
  assign: ['op', 'target', 'owner'],
  move: ['op', 'target', 'parent'],
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function readPatch(raw: unknown, keys: readonly string[]): { patch?: Partial<TaskRecord>; error?: string } {
  if (!isObject(raw)) return { error: 'chat.invalidAction' };
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(raw)) {
    if (!keys.includes(key)) return { error: 'chat.invalidAction' };
    const value = raw[key];
    if (key === 'parentId') {
      if (value !== null && typeof value !== 'string') return { error: 'chat.invalidAction' };
    } else if (key === 'plannedDate' || key === 'actualDate') {
      if (value !== null && typeof value !== 'string') return { error: 'chat.invalidAction' };
    } else if (key === 'workload') {
      if (value !== null && (typeof value !== 'number' || !Number.isFinite(value))) return { error: 'chat.invalidAction' };
    } else if (key === 'status') {
      if (typeof value !== 'string' || !(TASK_STATUSES as readonly string[]).includes(value)) {
        return { error: 'chat.invalidAction' };
      }
    } else if (typeof value !== 'string') {
      return { error: 'chat.invalidAction' };
    }
    patch[key] = value;
  }
  return { patch: patch as Partial<TaskRecord> };
}

function readRef(raw: unknown): TaskRef | null {
  if (!isObject(raw)) return null;
  const ref: TaskRef = {};
  if (raw.id !== undefined) {
    if (!nonEmptyString(raw.id)) return null;
    ref.id = raw.id.trim();
  }
  if (raw.taskId !== undefined) {
    if (!nonEmptyString(raw.taskId)) return null;
    ref.taskId = raw.taskId.trim();
  }
  if (raw.name !== undefined) {
    if (!nonEmptyString(raw.name)) return null;
    ref.name = raw.name.trim();
  }
  if (!ref.id && !ref.taskId && !ref.name) return null;
  return ref;
}

function readRefs(raw: unknown): TaskRef[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const refs: TaskRef[] = [];
  for (const item of raw) {
    const ref = readRef(item);
    if (!ref) return null;
    refs.push(ref);
  }
  return refs;
}

function readAction(raw: unknown, ledger: ActionLedger): { action?: LedgerAction; error?: string } {
  if (!isObject(raw)) return { error: 'chat.invalidAction' };
  const op = raw.op;
  if (typeof op !== 'string' || !(op in ALLOWED_KEYS)) return { error: 'chat.invalidAction' };
  const allowed = ALLOWED_KEYS[op as ActionOp];
  for (const key of Object.keys(raw)) {
    if (!allowed.includes(key)) return { error: 'chat.invalidAction' };
  }
  if (op === 'create') {
    if (!isObject(raw.task)) return { error: 'chat.invalidAction' };
    const { patch, error } = readPatch(raw.task, CREATE_KEYS);
    if (error || !patch) return { error: error ?? 'chat.invalidAction' };
    return { action: { op, task: patch } };
  }
  if (op === 'update') {
    const target = readRef(raw.target);
    const { patch, error } = readPatch(raw.patch, PATCH_KEYS);
    if (!target || error || !patch || Object.keys(patch).length === 0) {
      return { error: error ?? 'chat.invalidAction' };
    }
    return { action: { op, target, patch } };
  }
  if (op === 'batchUpdate') {
    const targets = readRefs(raw.targets);
    const { patch, error } = readPatch(raw.patch, PATCH_KEYS);
    if (!targets || error || !patch || Object.keys(patch).length === 0) {
      return { error: error ?? 'chat.invalidAction' };
    }
    return { action: { op, targets, patch } };
  }
  if (op === 'delete') {
    const targets = readRefs(raw.targets);
    if (!targets) return { error: 'chat.invalidAction' };
    return { action: { op, targets } };
  }
  if (op === 'assign') {
    if (ledger !== 'team') return { error: 'chat.invalidAction' };
    const target = readRef(raw.target);
    if (!target || !nonEmptyString(raw.owner)) return { error: 'chat.invalidAction' };
    return { action: { op: 'assign', target, owner: raw.owner.trim() } };
  }
  // move
  if (ledger !== 'team') return { error: 'chat.invalidAction' };
  const target = readRef(raw.target);
  if (!target) return { error: 'chat.invalidAction' };
  let parent: TaskRef | null = null;
  if (raw.parent !== null) {
    parent = readRef(raw.parent);
    if (!parent) return { error: 'chat.invalidAction' };
  }
  return { action: { op: 'move', target, parent } };
}

/**
 * 从助手回复中提取最后一个 ```ledger-actions 代码块并做结构校验。
 * 没有动作块时返回空数组；结构问题整批拒绝。
 */
export function parseActionBlock(text: string): ParsedActions {
  const re = /```ledger-actions[^\n]*\n([\s\S]*?)```/g;
  let last: string | undefined;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) last = match[1];
  if (last === undefined) return { ledger: 'personal', actions: [] };

  let root: unknown;
  try {
    root = JSON.parse(last);
  } catch {
    return { ledger: 'personal', actions: [], error: 'chat.parseFailed' };
  }
  if (!isObject(root) || root.version !== 1 || !Array.isArray(root.actions)) {
    return { ledger: 'personal', actions: [], error: 'chat.parseFailed' };
  }
  for (const key of Object.keys(root)) {
    if (key !== 'version' && key !== 'ledger' && key !== 'actions') {
      return { ledger: 'personal', actions: [], error: 'chat.parseFailed' };
    }
  }
  let ledger: ActionLedger = 'personal';
  if (root.ledger !== undefined) {
    if (root.ledger !== 'personal' && root.ledger !== 'team') {
      return { ledger: 'personal', actions: [], error: 'chat.invalidAction' };
    }
    ledger = root.ledger;
  }
  if (root.actions.length === 0) return { ledger, actions: [] };
  if (root.actions.length > MAX_ACTIONS) return { ledger, actions: [], error: 'chat.tooManyActions' };

  const actions: LedgerAction[] = [];
  for (const item of root.actions) {
    const { action, error } = readAction(item, ledger);
    if (!action) return { ledger, actions: [], error: error ?? 'chat.invalidAction' };
    actions.push(action);
  }
  return { ledger, actions };
}

/** 展示助手消息时移除动作块，只保留自然语言部分。 */
export function stripActionBlocks(text: string): string {
  return text
    .replace(/```ledger-actions[^\n]*\n[\s\S]*?```/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
