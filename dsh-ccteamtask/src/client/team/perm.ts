/**
 * 仅用于前端按钮显隐的权限提示；服务端 ccteamtask/app/permissions.py 为唯一安全边界。
 * 判定口径与服务端保持一致：own(t) / under(t) / isRoot(t)。
 */
import type { Identity } from '../auth/tokenStore';
import type { TeamTaskDto } from '../db';

export function isSystemAdmin(identity: Identity | null): boolean {
  return identity?.role === 'system_admin';
}

export function isTaskAdmin(identity: Identity | null): boolean {
  return identity?.role === 'task_admin';
}

function ownerMap(tasks: readonly TeamTaskDto[]): Map<number, TeamTaskDto> {
  const map = new Map<number, TeamTaskDto>();
  for (const t of tasks) map.set(t.id, t);
  return map;
}

function underOwned(identity: Identity, task: TeamTaskDto, byId: Map<number, TeamTaskDto>): boolean {
  let current = task.parentId != null ? byId.get(task.parentId) : undefined;
  const seen = new Set<number>();
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    if (current.ownerId === identity.userId) return true;
    current = current.parentId != null ? byId.get(current.parentId) : undefined;
  }
  return false;
}

export function canManageTaskTypesHint(identity: Identity | null): boolean {
  return identity?.role === 'system_admin' || identity?.role === 'task_admin';
}

export function canCreateRootHint(identity: Identity | null): boolean {
  return identity?.role === 'system_admin' || identity?.role === 'task_admin';
}

export function canCreateChildHint(
  identity: Identity | null,
  parent: TeamTaskDto,
  tasks: readonly TeamTaskDto[],
): boolean {
  if (!identity) return false;
  if (identity.role === 'system_admin') return true;
  if (identity.role !== 'task_admin' && identity.role !== 'task_owner') return false;
  return parent.ownerId === identity.userId || underOwned(identity, parent, ownerMap(tasks));
}

export function canModifyHint(
  identity: Identity | null,
  task: TeamTaskDto,
  tasks: readonly TeamTaskDto[],
): boolean {
  if (!identity) return false;
  if (identity.role === 'system_admin') return true;
  if (identity.role === 'task_admin' && task.parentId === null) return true;
  if (identity.role !== 'task_admin' && identity.role !== 'task_owner') return false;
  return task.ownerId === identity.userId || underOwned(identity, task, ownerMap(tasks));
}
