import { archivePersonalTasks, db, nextTaskId } from '../db';
import { nameTooLong, subtreeIds, suggestTaskId, validateTask, type ValidationIssue } from '../compute';
import { appendTaskHistory } from '../taskHistory';
import type { TaskRecord, TaskStatus } from '../types';
import type { ActionOp, LedgerAction, TaskRef } from './protocol';

/** 计划中可展示的问题（i18n key + 参数）。 */
export interface PlanIssue {
  messageKey: string;
  params?: Record<string, string | number>;
  field?: string;
}

/** 一条待确认动作的执行计划。 */
export interface PlanRow {
  index: number;
  op: ActionOp;
  /** 解析出的主键，顺序与 labels 对齐。 */
  ids: string[];
  /** 展示用标签：任务ID + 名称。 */
  labels: string[];
  before: TaskRecord[];
  after: TaskRecord[];
  /** delete 时实际删除的主键（含后代）。 */
  deleteIds: string[];
  issues: PlanIssue[];
}

export interface PlanResult {
  rows: PlanRow[];
}

function toPlanIssue(issue: ValidationIssue): PlanIssue {
  return { messageKey: issue.messageKey, params: issue.params, field: issue.field };
}

function labelOf(record: TaskRecord): string {
  const id = record.taskId || record.id;
  return record.name ? `${id} ${record.name}` : id;
}

function matches(record: TaskRecord, ref: TaskRef): boolean {
  if (ref.id !== undefined) return record.id === ref.id;
  if (ref.taskId !== undefined) return record.taskId === ref.taskId;
  if (ref.name !== undefined) return record.name === ref.name;
  return false;
}

function refValue(ref: TaskRef): string {
  return ref.id ?? ref.taskId ?? ref.name ?? '';
}

/** 解析单个引用；命中多条或零条都返回问题。 */
function resolveRef(ref: TaskRef, working: readonly TaskRecord[]): { ids?: string[]; issue?: PlanIssue } {
  const hits = working.filter(record => matches(record, ref));
  if (hits.length === 0) {
    return { issue: { messageKey: 'chat.targetNotFound', params: { value: refValue(ref) } } };
  }
  if (hits.length > 1) {
    return { issue: { messageKey: 'chat.targetAmbiguous', params: { value: refValue(ref), count: hits.length } } };
  }
  return { ids: [hits[0].id] };
}

function resolveTargets(refs: readonly TaskRef[], working: readonly TaskRecord[]): { ids: string[]; issues: PlanIssue[] } {
  const ids: string[] = [];
  const issues: PlanIssue[] = [];
  for (const ref of refs) {
    const { ids: hit, issue } = resolveRef(ref, working);
    if (issue) {
      issues.push(issue);
      continue;
    }
    for (const id of hit ?? []) {
      if (!ids.includes(id)) ids.push(id);
    }
  }
  return { ids, issues };
}

function materializeCreate(task: Partial<TaskRecord>, working: readonly TaskRecord[], today: string): TaskRecord {
  const parentId = task.parentId ?? null;
  const taskType = (task.taskType ?? '').trim();
  return {
    id: nextTaskId(working.map(record => record.id)),
    parentId,
    taskType,
    taskId: suggestTaskId(taskType, parentId, working) || '',
    name: (task.name ?? '').trim(),
    owner: (task.owner ?? '').trim(),
    coOwner: (task.coOwner ?? '').trim(),
    status: (task.status as TaskStatus | undefined) ?? '待启动',
    plannedDate: task.plannedDate ?? null,
    actualDate: task.actualDate ?? null,
    workload: task.workload ?? null,
    progress: task.progress ?? '',
    riskNext: task.riskNext ?? '',
    deliverable: task.deliverable ?? '',
    taskTag: task.taskTag ?? '',
    lastUpdated: task.lastUpdated ?? today,
    history: '',
  };
}

/**
 * 把解析出的动作转成可确认的执行计划：解析任务引用、合并字段、逐条校验。
 * 后面动作看到的是前面动作执行后的工作副本。
 */
export function planActions(actions: readonly LedgerAction[], records: readonly TaskRecord[], today: string): PlanResult {
  const working: TaskRecord[] = records.map(record => ({ ...record }));
  const rows: PlanRow[] = [];

  actions.forEach((action, index) => {
    const issues: PlanIssue[] = [];
    if (action.op === 'assign' || action.op === 'move') {
      rows.push({
        index,
        op: action.op,
        ids: [],
        labels: [],
        before: [],
        after: [],
        deleteIds: [],
        issues: [{ messageKey: 'chat.invalidAction' }],
      });
      return;
    }
    if (action.op === 'create') {
      const record = materializeCreate(action.task, working, today);
      const problems = validateTask(record, working).map(toPlanIssue);
      if (nameTooLong(record.name)) problems.push({ messageKey: 'validation.nameTooLong', field: 'name' });
      issues.push(...problems);
      working.push(record);
      rows.push({
        index,
        op: action.op,
        ids: [record.id],
        labels: [labelOf(record)],
        before: [],
        after: [record],
        deleteIds: [],
        issues,
      });
      return;
    }

    if (action.op === 'update' || action.op === 'batchUpdate') {
      const refs = action.op === 'update' ? [action.target] : action.targets;
      const { ids, issues: resolveIssues } = resolveTargets(refs, working);
      issues.push(...resolveIssues);
      const before: TaskRecord[] = [];
      const after: TaskRecord[] = [];
      for (const id of ids) {
        const current = working.find(record => record.id === id);
        if (!current) continue;
        const next = { ...current, ...action.patch } as TaskRecord;
        before.push(current);
        after.push(next);
        issues.push(...validateTask(next, working, { forId: id }).map(toPlanIssue));
        if (action.patch.name !== undefined && nameTooLong(next.name)) {
          issues.push({ messageKey: 'validation.nameTooLong', field: 'name' });
        }
        const at = working.findIndex(record => record.id === id);
        if (at >= 0) working[at] = next;
      }
      rows.push({
        index,
        op: action.op,
        ids,
        labels: before.map(labelOf),
        before,
        after,
        deleteIds: [],
        issues,
      });
      return;
    }

    // delete
    const { ids, issues: resolveIssues } = resolveTargets(action.targets, working);
    issues.push(...resolveIssues);
    const deleteIds = new Set<string>();
    const labels: string[] = [];
    for (const id of ids) {
      const record = working.find(item => item.id === id);
      if (!record) continue;
      labels.push(labelOf(record));
      deleteIds.add(id);
      for (const childId of subtreeIds(id, working)) deleteIds.add(childId);
    }
    for (let i = working.length - 1; i >= 0; i--) {
      if (deleteIds.has(working[i].id)) working.splice(i, 1);
    }
    rows.push({
      index,
      op: action.op,
      ids,
      labels,
      before: [],
      after: [],
      deleteIds: Array.from(deleteIds),
      issues,
    });
  });

  return { rows };
}

export interface ExecuteResult {
  ok: boolean;
  applied: number;
  messageKey?: string;
}

/** 计划无阻塞问题时，在一个事务中执行；任一条失败整批回滚。 */
export async function executePlan(plan: PlanResult): Promise<ExecuteResult> {
  if (plan.rows.length === 0) return { ok: false, applied: 0, messageKey: 'chat.rejected' };
  if (plan.rows.some(row => row.issues.length > 0 || row.op === 'assign' || row.op === 'move')) {
    return { ok: false, applied: 0, messageKey: 'chat.rejected' };
  }

  let applied = 0;
  try {
    await db.transaction('rw', db.tasks, async () => {
      for (const row of plan.rows) {
        if (row.op === 'create') {
          await db.tasks.add(row.after[0]);
          applied += 1;
        } else if (row.op === 'update' || row.op === 'batchUpdate') {
          for (const record of row.after) {
            const before = row.before.find(item => item.id === record.id);
            const history = appendTaskHistory(before?.history ?? record.history, before ?? record, record);
            await db.tasks.put({ ...record, history });
            applied += 1;
          }
        } else if (row.op === 'delete') {
          await archivePersonalTasks(row.deleteIds);
          applied += row.deleteIds.length;
        }
      }
    });
  } catch {
    return { ok: false, applied: 0, messageKey: 'chat.executeFailed' };
  }
  return { ok: true, applied };
}
