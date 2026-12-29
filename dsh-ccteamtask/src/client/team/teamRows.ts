import { computeDelay } from '../compute';
import type { TeamTaskDto } from '../db';
import type { UserSummary } from '../teamStore';
import { taskTypeCode, type TaskDerived, type TaskRecord, type TaskStatus } from '../types';
import { displayUserName } from '../userDisplay';

/** 团队任务行：复用个人台账 TaskDerived 字段模型，附带原始服务端 DTO 用于写操作。 */
export interface TeamEditableRow extends TaskDerived {
  teamTask: TeamTaskDto;
}

export type TeamLedgerRow = TeamEditableRow;

function ownerLabel(users: readonly UserSummary[], id: number): string {
  const hit = users.find(u => u.id === id);
  if (!hit) return `用户#${id}`;
  const name = displayUserName(hit.name, hit.role);
  return hit.status === 'deleted' ? `${name}（已删除）` : name;
}

/** 将团队任务 DTO 映射为个人台账字段模型并计算派生字段（延期/叶子）。 */
export function buildTeamRows(tasks: readonly TeamTaskDto[], users: readonly UserSummary[], today: string): TeamLedgerRow[] {
  const parentIds = new Set<string>();
  for (const task of tasks) {
    if (task.parentId != null) parentIds.add(task.parentId);
  }
  return tasks.map(task => {
    const base: TaskRecord = {
      id: task.id,
      parentId: task.parentId,
      taskType: taskTypeCode(task.taskType) || (task.taskType ?? '').trim(),
      taskId: task.code,
      name: task.name,
      owner: ownerLabel(users, task.ownerId),
      coOwner: task.coOwners ?? '',
      status: task.status as TaskStatus,
      plannedDate: task.plannedDate,
      actualDate: task.actualDate,
      workload: task.workload,
      progress: task.progress ?? '',
      riskNext: task.riskNext ?? '',
      deliverable: task.deliverable ?? '',
      taskTag: task.taskTag ?? '',
      lastUpdated: task.updatedAt ? task.updatedAt.slice(0, 10) : null,
      history: '',
    };
    const delay = computeDelay(base, today);
    return {
      ...base,
      isLeaf: !parentIds.has(task.id),
      isDelayed: delay.isDelayed,
      delayDays: delay.delayDays,
      teamTask: task,
    };
  });
}
