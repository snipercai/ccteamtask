import { ApiRequestError } from '../api';
import type { Identity } from '../auth/tokenStore';
import { isValidStatus, parseDate, subtreeIds, type ValidationIssue } from '../compute';
import type { TeamTaskDto } from '../db';
import { tr } from '../i18n';
import { displayUserName } from '../userDisplay';
import {
  applyTaskResponse,
  archiveTeamTask,
  assignTeamTask,
  createTeamTask,
  moveTeamTask,
  patchTeamTask,
  suggestTeamTaskId,
  type TaskCreatePayload,
  type TaskPatchPayload,
  type TaskTypeSummary,
  type UserSummary,
} from '../teamStore';
import { canCreateChildHint, canCreateRootHint, canModifyHint } from '../team/perm';
import { buildTeamRows, type TeamEditableRow } from '../team/teamRows';
import { taskTypeCode, type TaskRecord, type TaskStatus } from '../types';
import type { PlanIssue } from './actions';
import type { ActionOp, LedgerAction, TaskRef } from './protocol';

export interface TeamActionContext {
  identity: Identity;
  online: boolean;
  tasks: readonly TeamTaskDto[];
  users: readonly UserSummary[];
  taskTypes: readonly TaskTypeSummary[];
  today: string;
}

export interface TeamPlanRow {
  index: number;
  op: ActionOp;
  /** 解析出的主键；批量修改/归档时与 labels/baseRevs 对齐。 */
  ids: string[];
  labels: string[];
  before: TeamEditableRow[];
  after: TeamEditableRow[];
  /** delete（归档）时实际归档的主键（含后代）。 */
  deleteIds: string[];
  issues: PlanIssue[];
  /** 计划阶段记录的目标 rev，执行时作为 base_rev，避免确认期间静默覆盖。 */
  baseRevs?: number[];
  /** delete（归档）时每个顶层目标对应归档的任务数（含后代）。 */
  deleteCounts?: number[];
  /** move 的上级任务展示标签；null 表示根任务。 */
  parentLabels?: { from: string | null; to: string | null };
}

export interface TeamPlanResult {
  rows: TeamPlanRow[];
}

export interface TeamExecuteResult {
  ok: boolean;
  applied: number;
  messageKey?: string;
  detail?: string;
}

const TEAM_PATCH_KEYS = new Set<string>([
  'taskType', 'taskId', 'name', 'coOwner', 'status',
  'plannedDate', 'actualDate', 'workload', 'progress', 'riskNext', 'deliverable', 'taskTag',
]);

function issue(messageKey: string, field?: string, params?: Record<string, string | number>): PlanIssue {
  return { messageKey, field, params };
}

function toPlanIssue(value: ValidationIssue): PlanIssue {
  return { messageKey: value.messageKey, params: value.params, field: value.field };
}

function refValue(ref: TaskRef): string {
  return ref.id ?? ref.taskId ?? ref.name ?? '';
}

function labelOf(row: TaskRecord): string {
  const id = row.taskId || row.id;
  return row.name ? `${id} ${row.name}` : id;
}

function matchesRef(row: TaskRecord, ref: TaskRef): boolean {
  if (ref.id !== undefined) return row.id === ref.id;
  if (ref.taskId !== undefined) return row.taskId === ref.taskId;
  if (ref.name !== undefined) return row.name === ref.name;
  return false;
}

function resolveRef(ref: TaskRef, working: readonly TeamEditableRow[]): { row?: TeamEditableRow; issue?: PlanIssue } {
  const hits = working.filter(row => matchesRef(row, ref));
  if (hits.length === 0) {
    return { issue: issue('chat.targetNotFound', undefined, { value: refValue(ref) }) };
  }
  if (hits.length > 1) {
    return { issue: issue('chat.targetAmbiguous', undefined, { value: refValue(ref), count: hits.length }) };
  }
  return { row: hits[0] };
}

function resolveTargets(
  refs: readonly TaskRef[],
  working: readonly TeamEditableRow[],
): { rows: TeamEditableRow[]; issues: PlanIssue[] } {
  const rows: TeamEditableRow[] = [];
  const issues: PlanIssue[] = [];
  for (const ref of refs) {
    const resolved = resolveRef(ref, working);
    if (resolved.issue) {
      issues.push(resolved.issue);
      continue;
    }
    if (resolved.row && !rows.some(row => row.id === resolved.row!.id)) rows.push(resolved.row);
  }
  return { rows, issues };
}

function tasksOf(rows: readonly TeamEditableRow[]): TeamTaskDto[] {
  return rows.map(row => row.teamTask);
}

function isLeafIn(id: string, rows: readonly TeamEditableRow[]): boolean {
  return !rows.some(row => row.parentId === id);
}

function findAssignable(users: readonly UserSummary[], name: string): UserSummary | undefined {
  const target = name.trim();
  if (!target) return undefined;
  return users.find(user => user.name === target && user.status === 'active' && user.role !== 'system_admin');
}

function ownerUsers(ctx: TeamActionContext): UserSummary[] {
  if (ctx.users.some(user => user.id === ctx.identity.userId)) return [...ctx.users];
  return [
    ...ctx.users,
    {
      id: ctx.identity.userId,
      name: displayUserName(ctx.identity.name, ctx.identity.role),
      role: ctx.identity.role,
      status: 'active',
    },
  ];
}

function len(value: string): number {
  return Array.from(value).length;
}

function pushLimit(issues: PlanIssue[], field: string, value: string, max: number): void {
  if (len(value) > max) {
    issues.push(issue('team.import.tooLong', field, {
      field: tr(`columns.${field}`),
      max: String(max),
    }));
  }
}

function normalizeTaskType(value: string): string {
  return taskTypeCode(value) || value.trim();
}

function normalizePatch(patch: Partial<TaskRecord>): Partial<TaskRecord> {
  const out: Partial<TaskRecord> = {};
  if (patch.name !== undefined) out.name = patch.name.trim();
  if (patch.taskId !== undefined) out.taskId = patch.taskId.trim();
  if (patch.taskType !== undefined) out.taskType = normalizeTaskType(patch.taskType);
  if (patch.coOwner !== undefined) out.coOwner = patch.coOwner.trim();
  if (patch.status !== undefined) out.status = patch.status;
  if (patch.plannedDate !== undefined) out.plannedDate = patch.plannedDate === '' ? null : patch.plannedDate;
  if (patch.actualDate !== undefined) out.actualDate = patch.actualDate === '' ? null : patch.actualDate;
  if (patch.workload !== undefined) out.workload = patch.workload;
  if (patch.progress !== undefined) out.progress = patch.progress;
  if (patch.riskNext !== undefined) out.riskNext = patch.riskNext;
  if (patch.deliverable !== undefined) out.deliverable = patch.deliverable;
  if (patch.taskTag !== undefined) out.taskTag = patch.taskTag.trim();
  return out;
}

function validateTeamFields(
  row: TaskRecord,
  isLeaf: boolean,
  issues: PlanIssue[],
  opts: { checkName: boolean; checkTaskId: boolean },
): void {
  if (opts.checkName) {
    if (!row.name.trim()) issues.push(issue('validation.nameRequired', 'name'));
    else if (len(row.name.trim()) > 200) issues.push(issue('team.validation.nameTooLong', 'name'));
  }
  if (opts.checkTaskId) {
    if (!row.taskId.trim()) issues.push(issue('validation.taskIdRequired', 'taskId'));
    else if (len(row.taskId.trim()) > 100) {
      issues.push(issue('team.import.tooLong', 'taskId', { field: tr('columns.taskId'), max: '100' }));
    }
  }
  pushLimit(issues, 'taskType', row.taskType.trim(), 64);
  pushLimit(issues, 'taskTag', row.taskTag.trim(), 500);
  pushLimit(issues, 'coOwner', row.coOwner.trim(), 500);
  pushLimit(issues, 'progress', row.progress, 5000);
  pushLimit(issues, 'riskNext', row.riskNext, 5000);
  pushLimit(issues, 'deliverable', row.deliverable, 5000);

  if (!isValidStatus(row.status)) {
    issues.push(issue('validation.badStatus', 'status', { value: String(row.status) }));
  }
  if (row.plannedDate !== null && !parseDate(row.plannedDate)) {
    issues.push(issue('validation.badDate', 'plannedDate', { value: row.plannedDate }));
  }
  if (row.actualDate !== null && !parseDate(row.actualDate)) {
    issues.push(issue('validation.badDate', 'actualDate', { value: row.actualDate }));
  }
  if (row.workload !== null && (!Number.isFinite(row.workload) || row.workload < 0)) {
    issues.push(issue('team.validation.badWorkload', 'workload'));
  }
  if (row.status === '已完成') {
    if (!row.actualDate) issues.push(issue('validation.completedNeedsActual', 'actualDate'));
    if (isLeaf && row.workload === null) issues.push(issue('validation.completedNeedsWorkload', 'workload'));
  }
}

function applyPatchToRow(
  row: TeamEditableRow,
  patch: Partial<TaskRecord>,
  working: readonly TeamEditableRow[],
): TeamEditableRow {
  const next = { ...row, ...patch } as TeamEditableRow;
  next.isLeaf = isLeafIn(row.id, working);
  next.teamTask = {
    ...row.teamTask,
    code: next.taskId,
    name: next.name,
    taskType: next.taskType || null,
    taskTag: next.taskTag || null,
    status: next.status,
    plannedDate: next.plannedDate,
    actualDate: next.actualDate,
    workload: next.workload,
    coOwners: next.coOwner || null,
    progress: next.progress,
    riskNext: next.riskNext,
    deliverable: next.deliverable,
  };
  return next;
}

function codeInUse(
  code: string,
  working: readonly TeamEditableRow[],
  created: readonly TeamEditableRow[],
  excludeId?: string,
): boolean {
  return working.some(row => row.id !== excludeId && row.taskId === code)
    || created.some(row => row.taskId === code);
}

function hasTargetAncestor(
  row: TeamEditableRow,
  targetIds: ReadonlySet<string>,
  working: readonly TeamEditableRow[],
): boolean {
  const seen = new Set<string>();
  let parentId = row.parentId;
  while (parentId && !seen.has(parentId)) {
    seen.add(parentId);
    if (targetIds.has(parentId)) return true;
    parentId = working.find(item => item.id === parentId)?.parentId ?? null;
  }
  return false;
}

/**
 * 把团队动作转成可确认的执行计划：解析引用、归一化字段、逐条校验。
 * 后面动作看到的是前面动作规划后的工作副本；新建任务不进入后续目标解析。
 */
export function planTeamActions(
  actions: readonly LedgerAction[],
  ctx: TeamActionContext,
): TeamPlanResult {
  const working: TeamEditableRow[] = buildTeamRows(ctx.tasks, ownerUsers(ctx), ctx.today);
  const created: TeamEditableRow[] = [];
  const rows: TeamPlanRow[] = [];

  actions.forEach((action, index) => {
    const issues: PlanIssue[] = [];

    if (action.op === 'create') {
      const raw = action.task;
      const rawParent = raw.parentId ?? null;
      let parent: TeamEditableRow | undefined;
      if (rawParent) {
        parent = working.find(row => row.id === rawParent) ?? working.find(row => row.taskId === rawParent);
        if (!parent) {
          issues.push(issue('validation.parentMissing', 'parentId', { value: rawParent }));
        } else if (!canCreateChildHint(ctx.identity, parent.teamTask, tasksOf(working))) {
          issues.push(issue('team.import.forbiddenChild', 'parentId'));
        }
      } else if (!canCreateRootHint(ctx.identity)) {
        issues.push(issue('team.import.forbiddenRoot', 'parentId'));
      }

      const rawOwner = (raw.owner ?? '').trim();
      let ownerId = ctx.identity.userId;
      if (rawOwner) {
        const owner = findAssignable(ctx.users, rawOwner);
        if (!owner) issues.push(issue('team.import.ownerUnknown', 'owner', { value: rawOwner }));
        else ownerId = owner.id;
      } else if (ctx.identity.role === 'system_admin') {
        issues.push(issue('chat.teamOwnerRequired', 'owner'));
      }

      const defaultType = ctx.taskTypes.find(item => item.code === 'SP')?.code
        ?? ctx.taskTypes[0]?.code
        ?? 'SP';
      const taskType = normalizeTaskType((raw.taskType ?? '').trim() || defaultType);
      const parentId = parent?.id ?? null;
      let taskId = (raw.taskId ?? '').trim();
      if (!taskId) {
        taskId = suggestTeamTaskId(taskType, parentId, [
          ...working.map(row => row.teamTask),
          ...created.map(row => row.teamTask),
        ]);
      }
      const status = (raw.status as TaskStatus | undefined) ?? '待启动';
      const candidate = buildTeamRows([{
        id: `__pending_${index}`,
        code: taskId,
        parentId,
        ownerId,
        name: (raw.name ?? '').trim(),
        taskType: taskType || null,
        taskTag: raw.taskTag?.trim() || null,
        status,
        plannedDate: raw.plannedDate === undefined ? null : (raw.plannedDate || null),
        actualDate: raw.actualDate === undefined ? null : (raw.actualDate || null),
        workload: raw.workload ?? null,
        coOwners: raw.coOwner?.trim() || null,
        progress: raw.progress ?? '',
        riskNext: raw.riskNext ?? '',
        deliverable: raw.deliverable ?? '',
        rev: 0,
        createdBy: ctx.identity.userId,
        createdAt: ctx.today,
        updatedBy: ctx.identity.userId,
        updatedAt: ctx.today,
        deletedAt: null,
        deletedBy: null,
        deleteBatch: null,
      }], ownerUsers(ctx), ctx.today)[0];

      if (taskId && codeInUse(taskId, working, created)) {
        issues.push(issue('team.import.duplicateTaskId', 'taskId', { value: taskId }));
      }
      validateTeamFields(candidate, true, issues, { checkName: true, checkTaskId: true });

      created.push(candidate);
      rows.push({
        index,
        op: action.op,
        ids: [candidate.id],
        labels: [labelOf(candidate)],
        before: [],
        after: [candidate],
        deleteIds: [],
        issues,
      });
      return;
    }

    if (action.op === 'update' || action.op === 'batchUpdate') {
      const rawPatch = action.patch;
      const patch: Partial<TaskRecord> = {};
      for (const key of Object.keys(rawPatch)) {
        if (key === 'owner') {
          issues.push(issue('chat.teamUseAssign', 'owner'));
          continue;
        }
        if (key === 'parentId') {
          issues.push(issue('chat.teamUseMove', 'parentId'));
          continue;
        }
        if (!TEAM_PATCH_KEYS.has(key)) {
          issues.push(issue('chat.invalidAction', key));
          continue;
        }
        (patch as Record<string, unknown>)[key] = (rawPatch as Record<string, unknown>)[key];
      }
      const normalized = normalizePatch(patch);
      const refs = action.op === 'update' ? [action.target] : action.targets;
      const resolved = resolveTargets(refs, working);
      issues.push(...resolved.issues);

      const beforeRows: TeamEditableRow[] = [];
      const afterRows: TeamEditableRow[] = [];
      const baseRevs: number[] = [];
      for (const target of resolved.rows) {
        const before = working.find(row => row.id === target.id);
        if (!before) continue;
        const after = applyPatchToRow(before, normalized, working);
        beforeRows.push(before);
        afterRows.push(after);
        baseRevs.push(before.teamTask.rev);

        const targetIssues: PlanIssue[] = [];
        validateTeamFields(after, isLeafIn(before.id, working), targetIssues, {
          checkName: normalized.name !== undefined,
          checkTaskId: normalized.taskId !== undefined,
        });
        if (normalized.taskId !== undefined && codeInUse(after.taskId, working, created, before.id)) {
          targetIssues.push(issue('team.import.duplicateTaskId', 'taskId', { value: after.taskId }));
        }
        if (!canModifyHint(ctx.identity, before.teamTask, tasksOf(working))) {
          targetIssues.push(issue('chat.teamForbiddenHint'));
        }
        const changed = Object.keys(normalized).some(key => {
          const field = key as keyof TaskRecord;
          return String(before[field] ?? '') !== String(after[field] ?? '');
        });
        if (!changed) targetIssues.push(issue('chat.noChanges'));
        issues.push(...targetIssues);

        const at = working.findIndex(row => row.id === before.id);
        if (at >= 0) working[at] = after;
      }
      rows.push({
        index,
        op: action.op,
        ids: beforeRows.map(row => row.id),
        labels: beforeRows.map(labelOf),
        before: beforeRows,
        after: afterRows,
        deleteIds: [],
        issues,
        baseRevs,
      });
      return;
    }

    if (action.op === 'assign') {
      const resolved = resolveRef(action.target, working);
      if (resolved.issue || !resolved.row) {
        rows.push({
          index,
          op: action.op,
          ids: [],
          labels: [],
          before: [],
          after: [],
          deleteIds: [],
          issues: resolved.issue ? [resolved.issue] : [issue('chat.targetNotFound')],
        });
        return;
      }
      const before = resolved.row;
      const owner = findAssignable(ctx.users, action.owner);
      if (!owner) issues.push(issue('team.import.ownerUnknown', 'owner', { value: action.owner }));
      if (!canModifyHint(ctx.identity, before.teamTask, tasksOf(working))) {
        issues.push(issue('chat.teamForbiddenHint'));
      }
      if (owner && before.owner === owner.name) {
        issues.push(issue('chat.noChanges', 'owner'));
      }
      const after: TeamEditableRow = owner
        ? {
            ...before,
            owner: owner.name,
            teamTask: { ...before.teamTask, ownerId: owner.id },
          }
        : before;
      const at = working.findIndex(row => row.id === before.id);
      if (at >= 0) working[at] = after;
      rows.push({
        index,
        op: action.op,
        ids: [before.id],
        labels: [labelOf(before)],
        before: [before],
        after: [after],
        deleteIds: [],
        issues,
        baseRevs: [before.teamTask.rev],
      });
      return;
    }

    if (action.op === 'move') {
      const resolved = resolveRef(action.target, working);
      if (resolved.issue || !resolved.row) {
        rows.push({
          index,
          op: action.op,
          ids: [],
          labels: [],
          before: [],
          after: [],
          deleteIds: [],
          issues: resolved.issue ? [resolved.issue] : [issue('chat.targetNotFound')],
        });
        return;
      }
      const before = resolved.row;
      let parent: TeamEditableRow | null = null;
      if (action.parent !== null) {
        const parentResolved = resolveRef(action.parent, working);
        if (parentResolved.issue || !parentResolved.row) {
          rows.push({
            index,
            op: action.op,
            ids: [before.id],
            labels: [labelOf(before)],
            before: [before],
            after: [before],
            deleteIds: [],
            issues: parentResolved.issue ? [parentResolved.issue] : [issue('validation.parentMissing')],
            baseRevs: [before.teamTask.rev],
          });
          return;
        }
        parent = parentResolved.row;
      }
      const nextParentId = parent?.id ?? null;
      if ((before.parentId ?? null) === nextParentId) {
        issues.push(issue('chat.noChanges', 'parentId'));
      } else if (parent && (parent.id === before.id || subtreeIds(before.id, working).has(parent.id))) {
        issues.push(issue('team.import.parentCycle', 'parentId'));
      } else if (!canModifyHint(ctx.identity, before.teamTask, tasksOf(working))) {
        issues.push(issue('chat.teamForbiddenHint'));
      } else if (parent && !canCreateChildHint(ctx.identity, parent.teamTask, tasksOf(working))) {
        issues.push(issue('chat.teamForbiddenHint', 'parentId'));
      } else if (!parent && !canCreateRootHint(ctx.identity)) {
        issues.push(issue('chat.teamForbiddenHint', 'parentId'));
      }
      const fromParent = before.parentId
        ? working.find(row => row.id === before.parentId)
        : undefined;
      const after: TeamEditableRow = {
        ...before,
        parentId: nextParentId,
        teamTask: { ...before.teamTask, parentId: nextParentId },
      };
      const at = working.findIndex(row => row.id === before.id);
      if (at >= 0) working[at] = after;
      rows.push({
        index,
        op: action.op,
        ids: [before.id],
        labels: [labelOf(before)],
        before: [before],
        after: [after],
        deleteIds: [],
        issues,
        baseRevs: [before.teamTask.rev],
        parentLabels: {
          from: before.parentId ? (fromParent ? labelOf(fromParent) : before.parentId) : null,
          to: parent ? labelOf(parent) : null,
        },
      });
      return;
    }

    // delete：团队台账中表示归档（软删除，含子树）
    const resolved = resolveTargets(action.targets, working);
    issues.push(...resolved.issues);
    const targetIds = new Set(resolved.rows.map(row => row.id));
    const topLevel = resolved.rows.filter(row => !hasTargetAncestor(row, targetIds, working));
    const ids: string[] = [];
    const labels: string[] = [];
    const baseRevs: number[] = [];
    const deleteCounts: number[] = [];
    const deleteIds = new Set<string>();
    for (const row of topLevel) {
      ids.push(row.id);
      labels.push(labelOf(row));
      baseRevs.push(row.teamTask.rev);
      const subtree = subtreeIds(row.id, working);
      deleteIds.add(row.id);
      for (const childId of subtree) deleteIds.add(childId);
      deleteCounts.push(subtree.size + 1);
      if (!canModifyHint(ctx.identity, row.teamTask, tasksOf(working))) {
        issues.push(issue('chat.teamForbiddenHint'));
      }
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
      baseRevs,
      deleteCounts,
    });
  });

  return { rows };
}

function buildCreatePayload(after: TeamEditableRow): TaskCreatePayload {
  return {
    code: after.taskId.trim(),
    name: after.name.trim(),
    parent_id: after.parentId,
    owner_id: after.teamTask.ownerId,
    task_type: after.taskType.trim() || null,
    task_tag: after.taskTag.trim() || null,
    status: after.status,
    planned_date: after.plannedDate,
    actual_date: after.actualDate,
    workload: after.workload,
    co_owners: after.coOwner.trim() || null,
    progress: after.progress,
    risk_next: after.riskNext,
    deliverable: after.deliverable,
  };
}

function buildPatchPayload(
  before: TeamEditableRow,
  after: TeamEditableRow,
  baseRev: number,
): TaskPatchPayload | null {
  const payload: Record<string, unknown> = { base_rev: baseRev };
  let changed = false;
  const set = (key: string, value: unknown) => {
    payload[key] = value;
    changed = true;
  };
  if (after.name !== before.name) set('name', after.name.trim());
  if (after.taskId !== before.taskId) set('code', after.taskId.trim());
  if (after.taskType !== before.taskType) set('task_type', after.taskType.trim() || null);
  if (after.coOwner !== before.coOwner) set('co_owners', after.coOwner.trim() || null);
  if (after.status !== before.status) set('status', after.status);
  if (after.plannedDate !== before.plannedDate) set('planned_date', after.plannedDate);
  if (after.actualDate !== before.actualDate) set('actual_date', after.actualDate);
  if (after.workload !== before.workload) set('workload', after.workload);
  if (after.progress !== before.progress) set('progress', after.progress);
  if (after.riskNext !== before.riskNext) set('risk_next', after.riskNext);
  if (after.deliverable !== before.deliverable) set('deliverable', after.deliverable);
  if (after.taskTag !== before.taskTag) set('task_tag', after.taskTag.trim() || null);
  return changed ? payload as TaskPatchPayload : null;
}

/**
 * 团队动作无法跨 API 组成单事务：按计划顺序逐条执行，失败即停止并返回已成功数量。
 * 使用计划阶段的 rev 作为 base_rev，409 时刷新缓存并提示重试，不自动合并。
 */
export async function executeTeamPlan(
  plan: TeamPlanResult,
  ctx: TeamActionContext,
): Promise<TeamExecuteResult> {
  if (plan.rows.length === 0) return { ok: false, applied: 0, messageKey: 'chat.rejected' };
  if (plan.rows.some(row => row.issues.length > 0)) {
    return { ok: false, applied: 0, messageKey: 'chat.rejected' };
  }
  if (!ctx.online) return { ok: false, applied: 0, messageKey: 'team.offlineWrite' };

  let applied = 0;
  for (const row of plan.rows) {
    try {
      if (row.op === 'create') {
        const after = row.after[0];
        if (!after) return { ok: false, applied, messageKey: 'chat.rejected' };
        await createTeamTask(buildCreatePayload(after));
        applied += 1;
      } else if (row.op === 'update' || row.op === 'batchUpdate') {
        for (let i = 0; i < row.after.length; i++) {
          const before = row.before[i];
          const after = row.after[i];
          if (!before || !after) continue;
          const baseRev = row.baseRevs?.[i] ?? before.teamTask.rev;
          const payload = buildPatchPayload(before, after, baseRev);
          if (!payload) {
            applied += 1;
            continue;
          }
          await patchTeamTask(before.teamTask.id, payload);
          applied += 1;
        }
      } else if (row.op === 'assign') {
        const before = row.before[0];
        const after = row.after[0];
        if (!before || !after) return { ok: false, applied, messageKey: 'chat.rejected' };
        await assignTeamTask(
          before.teamTask.id,
          row.baseRevs?.[0] ?? before.teamTask.rev,
          after.teamTask.ownerId,
        );
        applied += 1;
      } else if (row.op === 'move') {
        const before = row.before[0];
        const after = row.after[0];
        if (!before || !after) return { ok: false, applied, messageKey: 'chat.rejected' };
        await moveTeamTask(
          before.teamTask.id,
          row.baseRevs?.[0] ?? before.teamTask.rev,
          after.parentId ?? null,
        );
        applied += 1;
      } else if (row.op === 'delete') {
        for (let i = 0; i < row.ids.length; i++) {
          const baseRev = row.baseRevs?.[i];
          if (baseRev === undefined) return { ok: false, applied, messageKey: 'chat.rejected' };
          await archiveTeamTask(row.ids[i], baseRev);
          applied += row.deleteCounts?.[i] ?? 1;
        }
      } else {
        return { ok: false, applied, messageKey: 'chat.rejected' };
      }
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 409 && err.payload?.task) {
        await applyTaskResponse(err.payload.task as TeamTaskDto);
        return { ok: false, applied, messageKey: 'team.conflictRetry' };
      }
      if (err instanceof ApiRequestError) {
        return { ok: false, applied, detail: err.message };
      }
      return {
        ok: false,
        applied,
        detail: err instanceof Error ? err.message : undefined,
      };
    }
  }
  return { ok: true, applied };
}
