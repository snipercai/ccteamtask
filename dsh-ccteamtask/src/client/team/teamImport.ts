import { ApiRequestError } from '../api';
import type { Identity } from '../auth/tokenStore';
import { isValidStatus, parseDate, type ValidationIssue } from '../compute';
import type { TeamTaskDto } from '../db';
import { tr } from '../i18n';
import {
  cellsFromRecord,
  cleanDate,
  cleanNullableString,
  cleanString,
  cleanWorkload,
  resolveStatus,
  resolveTaskType,
  type FieldKey,
  type FieldMapping,
  type ImportAnalysis,
  type ImportRowResult,
} from '../import';
import { createTeamTask, type TaskCreatePayload, type UserSummary } from '../teamStore';
import { taskTypeCode, type TaskRecord } from '../types';
import { canCreateChildHint, canCreateRootHint } from './perm';

export interface TeamImportContext {
  identity: Identity;
  users: readonly UserSummary[];
  tasks: readonly TeamTaskDto[];
  online: boolean;
}

/** 仅匹配可被指派为负责人的用户（active 且非系统管理员）。 */
function findAssignable(users: readonly UserSummary[], name: string): UserSummary | undefined {
  const target = name.trim();
  if (!target) return undefined;
  return users.find(u => u.name === target && u.status === 'active' && u.role !== 'system_admin');
}

function len(value: string): number {
  return Array.from(value).length;
}

function existingIndex(tasks: readonly TeamTaskDto[]): Map<string, TeamTaskDto> {
  const map = new Map<string, TeamTaskDto>();
  for (const task of tasks) {
    map.set(task.id, task);
    map.set(task.code, task);
  }
  return map;
}

/**
 * 为空的任务 ID 分配值：复刻个人台账导入规则（根：任务类型缩写-NN；子：父任务 ID-NN），
 * 避开已有团队任务编号与批内显式任务 ID；按层迭代，父级先于子级。
 */
function assignTeamTaskIds(records: TaskRecord[], existing: readonly TeamTaskDto[]): void {
  const existingByKey = existingIndex(existing);
  const used = new Set<string>(existing.map(task => task.code));
  for (const rec of records) if (rec.taskId) used.add(rec.taskId);
  const batchById = new Map<string, TaskRecord>();
  for (const rec of records) if (!batchById.has(rec.id)) batchById.set(rec.id, rec);
  const batchByTaskId = new Map<string, TaskRecord>();
  for (const rec of records) if (rec.taskId && !batchByTaskId.has(rec.taskId)) batchByTaskId.set(rec.taskId, rec);
  const parentOf = (rec: TaskRecord): TaskRecord | undefined => {
    if (!rec.parentId) return undefined;
    return batchById.get(rec.parentId) ?? batchByTaskId.get(rec.parentId);
  };
  const fallbackBase = (rec: TaskRecord): string => taskTypeCode(rec.taskType) || 'X';
  const allocate = (base: string): string => {
    let idx = 1;
    let value = '';
    do {
      value = `${base}-${String(idx).padStart(2, '0')}`;
      idx++;
    } while (used.has(value));
    used.add(value);
    return value;
  };
  const remaining = records.filter(rec => !rec.taskId);
  let guard = remaining.length * 2 + 1;
  while (remaining.length && guard-- > 0) {
    let progressed = false;
    for (let i = 0; i < remaining.length; i++) {
      const rec = remaining[i];
      let base: string;
      if (!rec.parentId) {
        base = fallbackBase(rec);
      } else {
        const batchParent = parentOf(rec);
        if (batchParent) {
          if (batchParent !== rec && !batchParent.taskId) continue;
          base = batchParent !== rec && batchParent.taskId ? batchParent.taskId : fallbackBase(rec);
        } else {
          const existingParent = existingByKey.get(rec.parentId);
          base = existingParent ? existingParent.code : fallbackBase(rec);
        }
      }
      rec.taskId = allocate(base);
      remaining.splice(i, 1);
      i--;
      progressed = true;
    }
    if (!progressed) break;
  }
  for (const rec of remaining) rec.taskId = allocate(fallbackBase(rec));
}

/**
 * 团队台账导入行校验：字段映射沿用个人台账列，任务 ID 为空时按个人台账规则在前端生成，
 * 最后更新由服务端生成；负责人按用户名匹配用户目录，上级可引用批内 id/taskId 或已有团队任务 id/code。
 */
export function analyzeTeamImport(
  sourceRows: Record<string, unknown>[],
  mapping: FieldMapping,
  _existing: readonly TaskRecord[],
  now: string,
  ctx: TeamImportContext,
): ImportAnalysis {
  const get = (src: Record<string, unknown>, f: FieldKey): unknown => (mapping[f] ? src[mapping[f] as string] : undefined);

  const records: TaskRecord[] = sourceRows.map((src, i) => {
    const rawId = mapping.id ? cleanNullableString(get(src, 'id')) : null;
    return {
      id: rawId ?? `IMP-${i + 1}`,
      taskId: cleanString(get(src, 'taskId')),
      parentId: cleanNullableString(get(src, 'parentId')),
      taskType: resolveTaskType(cleanString(get(src, 'taskType'))),
      name: cleanString(get(src, 'name')),
      owner: cleanString(get(src, 'owner')),
      coOwner: cleanString(get(src, 'coOwner')),
      status: resolveStatus(get(src, 'status')),
      plannedDate: cleanDate(get(src, 'plannedDate')),
      actualDate: cleanDate(get(src, 'actualDate')),
      workload: cleanWorkload(get(src, 'workload')),
      progress: cleanString(get(src, 'progress')),
      riskNext: cleanString(get(src, 'riskNext')),
      deliverable: cleanString(get(src, 'deliverable')),
      taskTag: cleanString(get(src, 'taskTag')),
      lastUpdated: cleanDate(get(src, 'lastUpdated')) ?? now.slice(0, 10),
      history: '',
    };
  });

  assignTeamTaskIds(records, ctx.tasks);

  const rowCount = new Map<string, number>();
  for (const rec of records) rowCount.set(rec.id, (rowCount.get(rec.id) ?? 0) + 1);
  const batchById = new Map<string, TaskRecord>();
  for (const rec of records) if (!batchById.has(rec.id)) batchById.set(rec.id, rec);
  const batchByTaskId = new Map<string, TaskRecord>();
  for (const rec of records) if (rec.taskId && !batchByTaskId.has(rec.taskId)) batchByTaskId.set(rec.taskId, rec);
  const existingByKey = existingIndex(ctx.tasks);

  const batchParentOf = (rec: TaskRecord): TaskRecord | undefined => {
    if (!rec.parentId) return undefined;
    const byId = batchById.get(rec.parentId);
    if (byId) return byId;
    const byTaskId = batchByTaskId.get(rec.parentId);
    return byTaskId && byTaskId.id !== rec.id ? byTaskId : undefined;
  };
  const ownerIdOf = (rec: TaskRecord): number | null => {
    if (rec.owner) return findAssignable(ctx.users, rec.owner)?.id ?? null;
    return ctx.identity.role === 'system_admin' ? null : ctx.identity.userId;
  };
  const hasOwnedAncestor = (start: TaskRecord): boolean => {
    const seen = new Set<string>();
    let cur: TaskRecord | undefined = start;
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      if (ownerIdOf(cur) === ctx.identity.userId) return true;
      cur = batchParentOf(cur);
    }
    return false;
  };

  const pushLimit = (issues: ValidationIssue[], id: string, field: FieldKey, value: string, max: number) => {
    if (len(value) > max) {
      issues.push({
        id,
        field,
        messageKey: 'team.import.tooLong',
        params: { field: tr(`columns.${field}`), max: String(max) },
      });
    }
  };

  const rows: ImportRowResult[] = [];
  let validCount = 0;
  const seenTaskIds = new Set<string>(ctx.tasks.map(task => task.code));
  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    const issues: ValidationIssue[] = [];

    if ((rowCount.get(rec.id) ?? 0) > 1) {
      issues.push({ id: rec.id, field: 'id', messageKey: 'validation.duplicateId', params: { value: rec.id } });
    }
    if (rec.taskId && seenTaskIds.has(rec.taskId)) {
      issues.push({
        id: rec.id,
        field: 'taskId',
        messageKey: 'team.import.duplicateTaskId',
        params: { value: rec.taskId },
      });
    } else if (rec.taskId) {
      seenTaskIds.add(rec.taskId);
    }
    if (!rec.name.trim()) {
      issues.push({ id: rec.id, field: 'name', messageKey: 'validation.nameRequired' });
    }
    pushLimit(issues, rec.id, 'taskId', rec.taskId.trim(), 100);
    pushLimit(issues, rec.id, 'name', rec.name.trim(), 200);
    pushLimit(issues, rec.id, 'taskType', rec.taskType, 64);
    pushLimit(issues, rec.id, 'taskTag', rec.taskTag, 500);
    pushLimit(issues, rec.id, 'coOwner', rec.coOwner, 500);
    pushLimit(issues, rec.id, 'progress', rec.progress, 5000);
    pushLimit(issues, rec.id, 'riskNext', rec.riskNext, 5000);
    pushLimit(issues, rec.id, 'deliverable', rec.deliverable, 5000);

    if (!isValidStatus(rec.status)) {
      issues.push({ id: rec.id, field: 'status', messageKey: 'validation.badStatus', params: { value: rec.status } });
    }
    if (rec.plannedDate !== null && !parseDate(rec.plannedDate)) {
      issues.push({ id: rec.id, field: 'plannedDate', messageKey: 'validation.badDate', params: { value: rec.plannedDate } });
    }
    if (rec.actualDate !== null && !parseDate(rec.actualDate)) {
      issues.push({ id: rec.id, field: 'actualDate', messageKey: 'validation.badDate', params: { value: rec.actualDate } });
    }
    if (rec.workload !== null && rec.workload < 0) {
      issues.push({ id: rec.id, field: 'workload', messageKey: 'team.validation.badWorkload' });
    }

    if (rec.owner.trim()) {
      if (!findAssignable(ctx.users, rec.owner)) {
        issues.push({ id: rec.id, field: 'owner', messageKey: 'team.import.ownerUnknown', params: { value: rec.owner } });
      }
    } else if (ctx.identity.role === 'system_admin') {
      issues.push({ id: rec.id, field: 'owner', messageKey: 'team.import.ownerRequired' });
    }

    if (rec.parentId) {
      const selfRef = rec.parentId === rec.id || (!!rec.taskId && rec.parentId === rec.taskId);
      if (selfRef) {
        issues.push({ id: rec.id, field: 'parentId', messageKey: 'validation.parentSelf' });
      } else {
        const batchParent = batchParentOf(rec);
        if (batchParent) {
          let cycle = false;
          const seen = new Set<string>([rec.id]);
          let cur: TaskRecord | undefined = batchParent;
          while (cur) {
            if (seen.has(cur.id)) {
              cycle = true;
              break;
            }
            seen.add(cur.id);
            cur = batchParentOf(cur);
          }
          if (cycle) {
            issues.push({ id: rec.id, field: 'parentId', messageKey: 'team.import.parentCycle' });
          } else if (ctx.identity.role !== 'system_admin' && !hasOwnedAncestor(batchParent)) {
            issues.push({ id: rec.id, field: 'parentId', messageKey: 'team.import.forbiddenChild' });
          }
        } else {
          const existingParent = existingByKey.get(rec.parentId);
          if (!existingParent) {
            issues.push({ id: rec.id, field: 'parentId', messageKey: 'validation.parentMissing', params: { value: rec.parentId } });
          } else if (!canCreateChildHint(ctx.identity, existingParent, ctx.tasks)) {
            issues.push({ id: rec.id, field: 'parentId', messageKey: 'team.import.forbiddenChild' });
          }
        }
      }
    } else if (!canCreateRootHint(ctx.identity)) {
      issues.push({ id: rec.id, field: 'parentId', messageKey: 'team.import.forbiddenRoot' });
    }

    const ok = issues.length === 0;
    if (ok) validCount++;
    rows.push({ rowIndex: i, id: rec.id, record: ok ? rec : null, cells: cellsFromRecord(rec), issues });
  }
  return { rows, validCount, invalidCount: sourceRows.length - validCount };
}

/** 逐行调用 POST /tasks 创建团队任务：父级先建，子级复用服务端返回 id。 */
export async function importTeamRecords(records: readonly TaskRecord[], ctx: TeamImportContext): Promise<number> {
  if (!ctx.online) throw new Error(tr('team.import.offline'));
  if (!records.length) return 0;

  const batchById = new Map<string, TaskRecord>();
  for (const rec of records) batchById.set(rec.id, rec);
  const batchByTaskId = new Map<string, TaskRecord>();
  for (const rec of records) if (rec.taskId && !batchByTaskId.has(rec.taskId)) batchByTaskId.set(rec.taskId, rec);
  const existingByKey = existingIndex(ctx.tasks);

  const createdIdByRecord = new Map<string, string>();
  const pending = [...records];
  let created = 0;
  let guard = pending.length * pending.length + pending.length + 1;

  while (pending.length && guard-- > 0) {
    let progressed = false;
    for (let i = 0; i < pending.length; i++) {
      const rec = pending[i];
      let parentId: string | null = null;
      if (rec.parentId) {
        const batchParent = batchById.get(rec.parentId) ?? batchByTaskId.get(rec.parentId);
        if (batchParent) {
          const pid = createdIdByRecord.get(batchParent.id);
          if (pid === undefined) continue; // 等待父级先创建
          parentId = pid;
        } else {
          const existing = existingByKey.get(rec.parentId);
          if (!existing) throw new Error(tr('validation.parentMissing', { value: rec.parentId }));
          parentId = existing.id;
        }
      }

      let ownerId: number | undefined;
      if (rec.owner.trim()) {
        const owner = findAssignable(ctx.users, rec.owner);
        if (!owner) throw new Error(tr('team.import.ownerUnknown', { value: rec.owner }));
        ownerId = owner.id;
      }

      const payload: TaskCreatePayload = {
        code: rec.taskId.trim(),
        name: rec.name.trim(),
        task_type: rec.taskType || null,
        task_tag: rec.taskTag || null,
        status: rec.status,
        planned_date: rec.plannedDate,
        actual_date: rec.actualDate,
        workload: rec.workload,
        co_owners: rec.coOwner || null,
        progress: rec.progress,
        risk_next: rec.riskNext,
        deliverable: rec.deliverable,
      };
      if (parentId !== null) payload.parent_id = parentId;
      if (ownerId !== undefined) payload.owner_id = ownerId;

      try {
        const task = await createTeamTask(payload);
        createdIdByRecord.set(rec.id, task.id);
        created++;
      } catch (err) {
        const message = err instanceof ApiRequestError
          ? err.message
          : err instanceof Error ? err.message : tr('import.failed', { message: '' });
        throw new Error(tr('team.import.rowFailed', {
          row: String(i + 1),
          name: rec.name,
          message,
          count: String(created),
        }));
      }
      pending.splice(i, 1);
      i--;
      progressed = true;
    }
    if (!progressed) throw new Error(tr('team.import.parentCycle'));
  }
  return created;
}
