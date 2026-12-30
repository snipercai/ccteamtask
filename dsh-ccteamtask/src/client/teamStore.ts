import { api, ApiRequestError, type ApiSchemas } from './api';
import { suggestTaskId } from './compute';
import { getTeamDb, type TeamTaskDto } from './db';
import type { TaskRecord } from './types';

export type TaskCreatePayload = ApiSchemas['TaskCreate'];
export type TaskPatchPayload = ApiSchemas['TaskPatch'];

/** 建议团队任务 ID：复用个人台账 suggestTaskId 规则（根：类型编码-01；子：父任务ID-01）。 */
export function suggestTeamTaskId(
  taskType: string,
  parentId: string | null,
  tasks: readonly TeamTaskDto[],
  excludeId?: string,
): string {
  const records = tasks.map(task => ({
    id: task.id,
    parentId: task.parentId,
    taskType: task.taskType ?? '',
    taskId: task.code,
  })) as unknown as TaskRecord[];
  return suggestTaskId(taskType, parentId, records, excludeId);
}

export interface UserSummary {
  id: number;
  name: string;
  role: string;
  status: string;
  tokenStatus?: string;
  tokenPrefix?: string | null;
  tokenResetAt?: string | null;
  lastUsedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface TaskTypeSummary {
  id: number;
  code: string;
  name: string;
  createdBy?: number;
  createdAt?: string;
}

export interface HistoryEntry {
  id: number;
  at: string;
  actorId: number;
  actorName: string;
  action: string;
  entityType: string;
  entityId: string;
  entityLabel: string | null;
  changes: Record<string, [unknown, unknown]> | null;
  note: string | null;
}

const KEY_LAST_REV = 'lastRev';
const KEY_CACHE_VERSION = 'taskCacheVersion';
const TEAM_CACHE_VERSION = 2;
const KEY_USERS = 'users';
const KEY_USERS_FETCHED = 'usersFetchedAt';
const KEY_ME = 'me';
const KEY_TASK_TYPES = 'taskTypes';

async function getKv<T>(key: string): Promise<T | undefined> {
  const row = await getTeamDb().kv.get(key);
  return row ? (row.value as T) : undefined;
}

async function setKv(key: string, value: unknown): Promise<void> {
  await getTeamDb().kv.put({ key, value });
}

export async function getCachedUsers(): Promise<UserSummary[]> {
  return (await getKv<UserSummary[]>(KEY_USERS)) ?? [];
}

export async function getLastRev(): Promise<number> {
  return (await getKv<number>(KEY_LAST_REV)) ?? 0;
}

async function bumpLastRev(rev: number): Promise<void> {
  const current = await getLastRev();
  if (rev > current) await setKv(KEY_LAST_REV, rev);
}

export async function refreshUsers(): Promise<UserSummary[]> {
  const data = await api.get<{ users: UserSummary[] }>('/api/v1/users');
  await setKv(KEY_USERS, data.users);
  await setKv(KEY_USERS_FETCHED, new Date().toISOString());
  return data.users;
}

export async function fetchAssignableUsers(): Promise<UserSummary[]> {
  const data = await api.get<{ users: UserSummary[] }>('/api/v1/users', { assignable: true });
  return data.users;
}

export async function getCachedTaskTypes(): Promise<TaskTypeSummary[]> {
  return (await getKv<TaskTypeSummary[]>(KEY_TASK_TYPES)) ?? [];
}

export async function refreshTaskTypes(): Promise<TaskTypeSummary[]> {
  const data = await api.get<{ taskTypes: TaskTypeSummary[] }>('/api/v1/task-types');
  await setKv(KEY_TASK_TYPES, data.taskTypes);
  return data.taskTypes;
}

export async function createTeamTaskType(code: string, name: string): Promise<TaskTypeSummary[]> {
  const created = await api.post<TaskTypeSummary>('/api/v1/task-types', { code, name });
  const cached = await getCachedTaskTypes();
  const next = cached.some(t => t.code === created.code)
    ? cached
    : [...cached, created].sort((a, b) => a.id - b.id);
  await setKv(KEY_TASK_TYPES, next);
  return next;
}

export async function updateTeamTaskType(
  originalCode: string,
  patch: { code?: string; name?: string },
): Promise<TaskTypeSummary> {
  const updated = await api.patch<TaskTypeSummary>(
    `/api/v1/task-types/${encodeURIComponent(originalCode)}`,
    patch,
  );
  const cached = await getCachedTaskTypes();
  const next = cached
    .map(t => (t.id === updated.id || t.code === originalCode ? updated : t))
    .sort((a, b) => a.id - b.id);
  await setKv(KEY_TASK_TYPES, next);
  return updated;
}

export async function deleteTeamTaskType(code: string): Promise<TaskTypeSummary[]> {
  await api.delete<TaskTypeSummary>(`/api/v1/task-types/${encodeURIComponent(code)}`);
  const next = (await getCachedTaskTypes()).filter(t => t.code !== code);
  await setKv(KEY_TASK_TYPES, next);
  return next;
}

/** 写操作成功后用响应更新团队缓存并推进 lastRev；归档任务从缓存移除但不删 taskExt。 */
export async function applyTaskResponse(task: TeamTaskDto): Promise<void> {
  const db = getTeamDb();
  if (task.deletedAt) {
    await db.teamTasks.delete(task.id);
  } else {
    await db.teamTasks.put(task);
  }
  await bumpLastRev(task.rev);
}

/** since=0 全量同步：清空 teamTasks 后写入未删除全量，并记录 lastRev 与用户目录。 */
export async function fullSync(): Promise<number> {
  const data = await api.get<{ rev: number; tasks: TeamTaskDto[] }>('/api/v1/tasks', { since: 0 });
  const db = getTeamDb();
  await db.transaction('rw', db.teamTasks, db.kv, async () => {
    await db.teamTasks.clear();
    if (data.tasks.length) await db.teamTasks.bulkPut(data.tasks);
    await db.kv.put({ key: KEY_LAST_REV, value: data.rev });
    await db.kv.put({ key: KEY_CACHE_VERSION, value: TEAM_CACHE_VERSION });
  });
  try {
    await refreshUsers();
  } catch (err) {
    if (err instanceof ApiRequestError && err.status === 401) throw err;
  }
  try {
    await refreshTaskTypes();
  } catch (err) {
    if (err instanceof ApiRequestError && err.status === 401) throw err;
  }
  return data.tasks.length;
}

/** 增量同步：GET /tasks?since=lastRev，写入/移除缓存并记录新 lastRev。 */
export async function incrementalSync(): Promise<number> {
  const lastRev = await getLastRev();
  const data = await api.get<{ rev: number; tasks: TeamTaskDto[] }>('/api/v1/tasks', { since: lastRev });
  // 服务端 rev 回退（如管理员整库恢复）时增量结果为空，改为全量重建缓存。
  if (data.rev < lastRev) return fullSync();
  const db = getTeamDb();
  await db.transaction('rw', db.teamTasks, db.kv, async () => {
    for (const task of data.tasks) {
      if (task.deletedAt) await db.teamTasks.delete(task.id);
      else await db.teamTasks.put(task);
    }
    await db.kv.put({ key: KEY_LAST_REV, value: data.rev });
  });
  try {
    await refreshUsers();
  } catch (err) {
    if (err instanceof ApiRequestError && err.status === 401) throw err;
  }
  try {
    await refreshTaskTypes();
  } catch (err) {
    if (err instanceof ApiRequestError && err.status === 401) throw err;
  }
  return data.tasks.length;
}

/** 登录后或启动校验成功后同步：已有 lastRev 则增量，否则全量。 */
export async function syncNow(forceFull = false): Promise<number> {
  const version = await getKv<number>(KEY_CACHE_VERSION);
  if (forceFull || version !== TEAM_CACHE_VERSION) return fullSync();
  const hasRev = (await getKv<number>(KEY_LAST_REV)) !== undefined;
  if (!hasRev) return fullSync();
  return incrementalSync();
}

export async function markMe(me: { id: number; name: string; role: string }): Promise<void> {
  await setKv(KEY_ME, me);
}

/** 定时（30s）与窗口 focus 增量同步；返回停止函数。 */
export function startSyncLoop(onStatus: (ok: boolean, error?: ApiRequestError) => void): () => void {
  let stopped = false;
  let running = false;
  const run = async (forceFull = false) => {
    if (stopped || running) return;
    running = true;
    try {
      await syncNow(forceFull);
      if (!stopped) onStatus(true);
    } catch (err) {
      if (err instanceof ApiRequestError) {
        if (err.status !== 401) onStatus(false, err);
      } else {
        onStatus(false);
      }
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => {
    if (typeof document !== 'undefined' && document.hidden) return;
    void run();
  }, 30000);
  const onFocus = () => void run();
  if (typeof window !== 'undefined') window.addEventListener('focus', onFocus);
  return () => {
    stopped = true;
    clearInterval(timer);
    if (typeof window !== 'undefined') window.removeEventListener('focus', onFocus);
  };
}

export async function createTeamTask(payload: TaskCreatePayload): Promise<TeamTaskDto> {
  const task = await api.post<TeamTaskDto>('/api/v1/tasks', payload);
  await applyTaskResponse(task);
  return task;
}

export async function patchTeamTask(taskId: string, payload: TaskPatchPayload): Promise<TeamTaskDto> {
  const task = await api.patch<TeamTaskDto>(`/api/v1/tasks/${taskId}`, payload);
  await applyTaskResponse(task);
  return task;
}

export async function assignTeamTask(taskId: string, baseRev: number, ownerId: number): Promise<TeamTaskDto> {
  const task = await api.post<TeamTaskDto>(`/api/v1/tasks/${taskId}/assign`, {
    base_rev: baseRev,
    owner_id: ownerId,
  });
  await applyTaskResponse(task);
  return task;
}

export async function moveTeamTask(
  taskId: string,
  baseRev: number,
  parentId: string | null,
): Promise<TeamTaskDto> {
  const task = await api.post<TeamTaskDto>(`/api/v1/tasks/${taskId}/move`, {
    base_rev: baseRev,
    parent_id: parentId,
  });
  await applyTaskResponse(task);
  return task;
}

/** 从团队缓存移除目标任务及其缓存中的全部后代（不删 taskExt）。 */
async function removeCachedSubtree(taskId: string): Promise<void> {
  const db = getTeamDb();
  const tasks = await db.teamTasks.toArray();
  const ids = new Set<string>([taskId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const task of tasks) {
      if (!ids.has(task.id) && task.parentId && ids.has(task.parentId)) {
        ids.add(task.id);
        grew = true;
      }
    }
  }
  await db.teamTasks.bulkDelete(Array.from(ids));
}

export async function archiveTeamTask(taskId: string, baseRev: number): Promise<TeamTaskDto> {
  const task = await api.delete<TeamTaskDto>(`/api/v1/tasks/${taskId}`, { base_rev: baseRev });
  // 服务端整树归档只返回根任务 DTO，需同步移除缓存中的全部后代。
  await removeCachedSubtree(taskId);
  await applyTaskResponse(task);
  return task;
}

export async function restoreTeamTask(taskId: string, baseRev: number): Promise<TeamTaskDto> {
  const task = await api.post<TeamTaskDto>(`/api/v1/tasks/${taskId}/restore`, { base_rev: baseRev });
  // 恢复按 delete_batch 整批生效，只返回根任务 DTO，全量同步带回同批子任务。
  await fullSync();
  return task;
}

export async function purgeTeamTask(
  taskId: string,
  baseRev: number,
): Promise<{ taskId: string; code: string; purgedCount: number }> {
  const result = await api.delete<{ taskId: string; code: string; purgedCount: number }>(
    `/api/v1/archive/${encodeURIComponent(taskId)}`,
    { base_rev: baseRev },
  );
  await removeCachedSubtree(taskId);
  return result;
}

export async function fetchHistory(taskId: string): Promise<HistoryEntry[]> {
  const data = await api.get<{ taskId: string; history: HistoryEntry[] }>(`/api/v1/tasks/${taskId}/history`);
  return data.history;
}

export async function fetchArchive(): Promise<TeamTaskDto[]> {
  const data = await api.get<{ tasks: TeamTaskDto[] }>('/api/v1/archive');
  return data.tasks;
}
