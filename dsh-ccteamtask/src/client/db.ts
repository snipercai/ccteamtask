import Dexie, { type Table } from 'dexie';
import { yyyyMMdd } from './compute';
import type { TaskRecord } from './types';

/** GitLab 同步基准快照（三向合并的共同祖先），存于当前用户的个人库。 */
export interface SyncBaseRow {
  key: 'base';
  tasks: TaskRecord[];
  syncedAt: string;
}

/** 团队任务 DTO（服务端响应，驼峰字段）；teamTasks 表只读缓存。 */
export interface TeamTaskDto {
  id: number;
  code: string;
  parentId: number | null;
  ownerId: number;
  name: string;
  taskType: string | null;
  taskTag: string | null;
  status: string;
  plannedDate: string | null;
  actualDate: string | null;
  workload: number | null;
  coOwners: string | null;
  progress: string | null;
  riskNext: string | null;
  deliverable: string | null;
  rev: number;
  createdBy: number;
  createdAt: string;
  updatedBy: number;
  updatedAt: string;
  deletedAt: string | null;
  deletedBy: number | null;
  deleteBatch: string | null;
}

export interface KvRow {
  key: string;
  value: unknown;
}

/** 团队任务本地扩展，永不上传。 */
export interface TaskExtRow {
  teamTaskId: number;
  note: string;
  nextAction: string;
  personalStatus: string;
  updatedAt: string;
}

/**
 * 个人库：dsh-ccteamtask:personal:u<userId>，全新设计，version(1) 起步。
 * 字段模型仍沿用个人版任务模型（原插件视图与 compute/filter/sync 复用），
 * 不含 ownerId / rev / deleted 等团队字段。旧个人库不打开、不迁移、不删除。
 */
export class PersonalDB extends Dexie {
  tasks!: Table<TaskRecord, string>;
  sync!: Table<SyncBaseRow, string>;

  constructor(userId: number) {
    super(`dsh-ccteamtask:personal:u${userId}`);
    this.version(1).stores({
      tasks: 'id, parentId, status, taskType, owner, taskTag, taskId, plannedDate',
      sync: 'key',
    });
  }
}

/** 团队缓存库：dsh-ccteamtask:team:u<userId>，version(1) 起步。 */
export class TeamCacheDB extends Dexie {
  teamTasks!: Table<TeamTaskDto, number>;
  kv!: Table<KvRow, string>;
  taskExt!: Table<TaskExtRow, number>;

  constructor(userId: number) {
    super(`dsh-ccteamtask:team:u${userId}`);
    this.version(1).stores({
      teamTasks: 'id, parentId, ownerId',
      kv: 'key',
      taskExt: 'teamTaskId',
    });
  }
}

let activeUserId: number | null = null;
let activePersonal: PersonalDB | null = null;
let activeTeam: TeamCacheDB | null = null;

/** 打开当前用户的两库；切换用户时先关闭旧连接但不清库。 */
export async function openUserDbs(userId: number): Promise<void> {
  if (activeUserId === userId && activePersonal && activeTeam) {
    await Promise.all([activePersonal.open(), activeTeam.open()]);
    return;
  }
  closeUserDbs();
  activeUserId = userId;
  activePersonal = new PersonalDB(userId);
  activeTeam = new TeamCacheDB(userId);
  await Promise.all([activePersonal.open(), activeTeam.open()]);
}

/** 关闭两库连接（不清库）。 */
export function closeUserDbs(): void {
  const p = activePersonal;
  const t = activeTeam;
  activePersonal = null;
  activeTeam = null;
  activeUserId = null;
  try {
    p?.close();
  } catch {
    /* 忽略关闭异常 */
  }
  try {
    t?.close();
  } catch {
    /* 忽略关闭异常 */
  }
}

export function getActiveUserId(): number | null {
  return activeUserId;
}

export function getPersonalDb(): PersonalDB {
  if (!activePersonal) throw new Error('个人库尚未打开');
  return activePersonal;
}

export function getTeamDb(): TeamCacheDB {
  if (!activeTeam) throw new Error('团队缓存库尚未打开');
  return activeTeam;
}

/**
 * 兼容原有个人台账视图与同步模块的 `db` 引用：始终转发到当前已打开的个人库。
 * 视图通过 TeamRoot 以用户为 key 重新挂载，切换用户后不会命中旧库。
 */
class PersonalDbFacade {
  get tasks(): Table<TaskRecord, string> {
    return getPersonalDb().tasks;
  }

  get sync(): Table<SyncBaseRow, string> {
    return getPersonalDb().sync;
  }

  transaction(mode: 'r' | 'rw' | 'r!' | 'rw!' | 'rx' | 'rwx', ...rest: any[]): any {
    return (getPersonalDb().transaction as any)(mode, ...rest);
  }

  open(): Promise<Dexie> {
    return getPersonalDb().open();
  }
}

export const db = new PersonalDbFacade() as unknown as PersonalDB;

/** 生成不可变主键 T-YYYYMMDD-三位序号（同日递增，全局唯一）。 */
export function nextTaskId(existingIds: ReadonlySet<string> | ReadonlyArray<string>, today?: string): string {
  const ids = Array.isArray(existingIds) ? existingIds : Array.from(existingIds);
  const date = today ? today.replace(/\D/g, '').slice(0, 8) : yyyyMMdd(new Date());
  const prefix = `T-${date}-`;
  let max = 0;
  for (const id of ids) {
    if (id.startsWith(prefix)) {
      const m = /^T-\d{8}-(\d+)$/.exec(id);
      if (m) max = Math.max(max, Number(m[1]));
    }
  }
  return `${prefix}${String(max + 1).padStart(3, '0')}`;
}
