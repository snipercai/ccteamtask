import { yyyyMMdd } from './compute';
import { ensureHostStorage, loadUserDb, saveUserDb } from './hostStorage';
import type { TaskRecord } from './types';
import { activateUserStorage, deactivateUserStorage } from './userStorage';

/** GitLab 同步基准快照（三向合并的共同祖先），存于当前用户的个人库。 */
export interface SyncBaseRow {
  key: 'base';
  tasks: TaskRecord[];
  syncedAt: string;
}

/** 团队任务 DTO（服务端响应，驼峰字段）；teamTasks 表只读缓存。 */
export interface TeamTaskDto {
  id: string;
  code: string;
  parentId: string | null;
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
  teamTaskId: string;
  note: string;
  nextAction: string;
  personalStatus: string;
  updatedAt: string;
}

/** 个人台账归档任务：从 tasks 移至 archive 表，不参与同步与活跃视图。 */
export interface ArchivedPersonalTask {
  task: TaskRecord;
  archivedAt: string;
  archiveBatch: string;
}

interface PersonalData {
  tasks: TaskRecord[];
  sync: SyncBaseRow[];
  archive: ArchivedPersonalTask[];
}

interface TeamData {
  teamTasks: TeamTaskDto[];
  kv: KvRow[];
  taskExt: TaskExtRow[];
}

type MutationHandler = () => Promise<void>;

class MemoryTable<T, K> {
  private rows = new Map<K, T>();

  constructor(
    private readonly keyOf: (row: T) => K,
    private readonly onMutation: MutationHandler,
  ) {}

  load(rows: readonly T[]): void {
    this.rows.clear();
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      const key = this.keyOf(row);
      if (key !== undefined && key !== null) this.rows.set(key, row);
    }
  }

  snapshot(): Map<K, T> {
    return new Map(this.rows);
  }

  restore(snapshot: Map<K, T>): void {
    this.rows = new Map(snapshot);
  }

  values(): T[] {
    return Array.from(this.rows.values());
  }

  async toArray(): Promise<T[]> {
    return this.values();
  }

  async get(key: K): Promise<T | undefined> {
    return this.rows.get(key);
  }

  async put(row: T): Promise<K> {
    const key = this.keyOf(row);
    this.rows.set(key, row);
    await this.onMutation();
    return key;
  }

  async add(row: T): Promise<K> {
    const key = this.keyOf(row);
    if (this.rows.has(key)) throw new Error(`duplicate key: ${String(key)}`);
    this.rows.set(key, row);
    await this.onMutation();
    return key;
  }

  async update(key: K, changes: Partial<T>): Promise<number> {
    const current = this.rows.get(key);
    if (!current) return 0;
    this.rows.set(key, { ...current, ...changes });
    await this.onMutation();
    return 1;
  }

  async bulkPut(rows: readonly T[]): Promise<K[]> {
    const keys: K[] = [];
    for (const row of rows) {
      const key = this.keyOf(row);
      this.rows.set(key, row);
      keys.push(key);
    }
    if (rows.length) await this.onMutation();
    return keys;
  }

  async bulkAdd(rows: readonly T[]): Promise<K[]> {
    for (const row of rows) {
      const key = this.keyOf(row);
      if (this.rows.has(key)) throw new Error(`duplicate key: ${String(key)}`);
    }
    const keys: K[] = [];
    for (const row of rows) {
      const key = this.keyOf(row);
      this.rows.set(key, row);
      keys.push(key);
    }
    if (rows.length) await this.onMutation();
    return keys;
  }

  async bulkDelete(keys: readonly K[]): Promise<void> {
    let changed = false;
    for (const key of keys) {
      if (this.rows.delete(key)) changed = true;
    }
    if (changed) await this.onMutation();
  }

  async delete(key: K): Promise<void> {
    if (this.rows.delete(key)) await this.onMutation();
  }

  async clear(): Promise<void> {
    if (this.rows.size === 0) return;
    this.rows.clear();
    await this.onMutation();
  }
}

class StorePersistence {
  private chain: Promise<void> = Promise.resolve();
  private txDepth = 0;
  private txDirty = false;

  constructor(
    private readonly userId: number,
    private readonly kind: 'personal' | 'team-cache',
    private readonly tables: MemoryTable<any, any>[],
    private readonly serialize: () => unknown,
  ) {}

  async afterMutation(): Promise<void> {
    if (this.txDepth > 0) {
      this.txDirty = true;
      return;
    }
    notifyDbChange();
    await this.enqueuePersist();
  }

  private enqueuePersist(): Promise<void> {
    const data = this.serialize();
    const save = () => saveUserDb(this.userId, this.kind, data);
    const task = this.chain.then(save, save);
    this.chain = task.then(
      () => undefined,
      () => undefined,
    );
    return task;
  }

  async transaction<T>(fn: () => Promise<T> | T): Promise<T> {
    if (this.txDepth > 0) return fn();
    const snapshot = this.tables.map(table => [table, table.snapshot()] as const);
    this.txDepth = 1;
    this.txDirty = false;
    try {
      const result = await fn();
      this.txDepth = 0;
      if (this.txDirty) {
        this.txDirty = false;
        notifyDbChange();
        await this.enqueuePersist();
      }
      return result;
    } catch (error) {
      for (const [table, snap] of snapshot) table.restore(snap);
      this.txDepth = 0;
      this.txDirty = false;
      notifyDbChange();
      throw error;
    }
  }
}

/**
 * 个人库：$DSH_HOME/storages/dsh-ccteamtask/users/u<userId>/personal.json。
 * 字段模型仍沿用个人版任务模型（原插件视图与 compute/filter/sync 复用），
 * 不含 ownerId / rev / deleted 等团队字段。旧浏览器 IndexedDB 不读取、不迁移、不删除。
 */
export class PersonalDB {
  readonly tasks: MemoryTable<TaskRecord, string>;
  readonly sync: MemoryTable<SyncBaseRow, string>;
  readonly archive: MemoryTable<ArchivedPersonalTask, string>;
  private readonly persistence!: StorePersistence;

  constructor(readonly userId: number) {
    const tasks = new MemoryTable<TaskRecord, string>(row => row.id, () => this.persistence.afterMutation());
    const sync = new MemoryTable<SyncBaseRow, string>(row => row.key, () => this.persistence.afterMutation());
    const archive = new MemoryTable<ArchivedPersonalTask, string>(row => row.task.id, () => this.persistence.afterMutation());
    this.tasks = tasks;
    this.sync = sync;
    this.archive = archive;
    this.persistence = new StorePersistence(userId, 'personal', [tasks, sync, archive], () => this.serialize());
  }

  private serialize(): PersonalData {
    return { tasks: this.tasks.values(), sync: this.sync.values(), archive: this.archive.values() };
  }

  async open(): Promise<void> {
    const data = await loadUserDb<Partial<PersonalData>>(this.userId, 'personal');
    const tasks = Array.isArray(data?.tasks) ? data.tasks : [];
    // 旧文件缺少 history 字段时按空串读取，不迁移、不主动写回。
    this.tasks.load(tasks.map(task => ({ ...task, history: typeof task?.history === 'string' ? task.history : '' })));
    this.sync.load(Array.isArray(data?.sync) ? data.sync : []);
    this.archive.load(Array.isArray(data?.archive) ? data.archive : []);
  }

  close(): void {
    /* 文件存储无连接可关；数据已按写入持久化。 */
  }

  transaction(_mode: string, ...args: unknown[]): Promise<unknown> {
    const fn = args[args.length - 1];
    if (typeof fn !== 'function') throw new Error('transaction requires callback');
    return this.persistence.transaction(fn as () => Promise<unknown> | unknown);
  }
}

/** 团队缓存库：$DSH_HOME/storages/dsh-ccteamtask/users/u<userId>/team-cache.json。 */
export class TeamCacheDB {
  readonly teamTasks: MemoryTable<TeamTaskDto, string>;
  readonly kv: MemoryTable<KvRow, string>;
  readonly taskExt: MemoryTable<TaskExtRow, string>;
  private readonly persistence!: StorePersistence;

  constructor(readonly userId: number) {
    const teamTasks = new MemoryTable<TeamTaskDto, string>(row => row.id, () => this.persistence.afterMutation());
    const kv = new MemoryTable<KvRow, string>(row => row.key, () => this.persistence.afterMutation());
    const taskExt = new MemoryTable<TaskExtRow, string>(row => row.teamTaskId, () => this.persistence.afterMutation());
    this.teamTasks = teamTasks;
    this.kv = kv;
    this.taskExt = taskExt;
    this.persistence = new StorePersistence(userId, 'team-cache', [teamTasks, kv, taskExt], () => this.serialize());
  }

  private serialize(): TeamData {
    return {
      teamTasks: this.teamTasks.values(),
      kv: this.kv.values(),
      taskExt: this.taskExt.values(),
    };
  }

  async open(): Promise<void> {
    const data = await loadUserDb<Partial<TeamData>>(this.userId, 'team-cache');
    this.teamTasks.load(Array.isArray(data?.teamTasks) ? data.teamTasks : []);
    this.kv.load(Array.isArray(data?.kv) ? data.kv : []);
    this.taskExt.load(Array.isArray(data?.taskExt) ? data.taskExt : []);
  }

  close(): void {
    /* 文件存储无连接可关；数据已按写入持久化。 */
  }

  transaction(_mode: string, ...args: unknown[]): Promise<unknown> {
    const fn = args[args.length - 1];
    if (typeof fn !== 'function') throw new Error('transaction requires callback');
    return this.persistence.transaction(fn as () => Promise<unknown> | unknown);
  }
}

type DbChangeListener = () => void;
const changeListeners = new Set<DbChangeListener>();

/** 订阅内存表变更（替代 Dexie liveQuery），用于驱动视图重算。 */
export function subscribeDbChange(listener: DbChangeListener): () => void {
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
}

function notifyDbChange(): void {
  for (const listener of [...changeListeners]) {
    try {
      listener();
    } catch {
      /* 忽略单个监听器异常 */
    }
  }
}

/** 未登录时使用的本地个人库命名空间（users/u0/），避免与真实用户数据混用。 */
export const LOCAL_USER_ID = 0;

let activeUserId: number | null = null;
let activePersonal: PersonalDB | null = null;
let activeTeam: TeamCacheDB | null = null;

/** 打开当前用户的两库；切换用户时先关闭旧连接但不清库。 */
export async function openUserDbs(userId: number): Promise<void> {
  await ensureHostStorage();
  if (activeUserId === userId && activePersonal && activeTeam) {
    await activateUserStorage(userId);
    return;
  }
  closeUserDbs();
  activeUserId = userId;
  activePersonal = new PersonalDB(userId);
  activeTeam = new TeamCacheDB(userId);
  try {
    await Promise.all([activePersonal.open(), activeTeam.open()]);
  } catch (error) {
    closeUserDbs();
    throw error;
  }
  await activateUserStorage(userId);
  notifyDbChange();
}

/** 关闭两库（不清库）。 */
export function closeUserDbs(): void {
  deactivateUserStorage();
  const had = activePersonal !== null || activeTeam !== null;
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
  if (had) notifyDbChange();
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
  get tasks(): MemoryTable<TaskRecord, string> {
    return getPersonalDb().tasks;
  }

  get sync(): MemoryTable<SyncBaseRow, string> {
    return getPersonalDb().sync;
  }

  get archive(): MemoryTable<ArchivedPersonalTask, string> {
    return getPersonalDb().archive;
  }

  transaction(mode: 'r' | 'rw' | 'r!' | 'rw!' | 'rx' | 'rwx', ...rest: any[]): any {
    return (getPersonalDb().transaction as any)(mode, ...rest);
  }

  open(): Promise<void> {
    return getPersonalDb().open();
  }
}

export const db = new PersonalDbFacade() as unknown as PersonalDB;

/** 将个人台账任务移入归档表；ids 需包含待归档任务及其后代。 */
export async function archivePersonalTasks(ids: readonly string[]): Promise<number> {
  const uniqueIds = Array.from(new Set(ids));
  if (!uniqueIds.length) return 0;
  const archivedAt = new Date().toISOString();
  const archiveBatch = `PB-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return (await db.transaction('rw', db.tasks, db.archive, async () => {
    let moved = 0;
    for (const id of uniqueIds) {
      const task = await db.tasks.get(id);
      if (!task) continue;
      await db.archive.put({ task, archivedAt, archiveBatch });
      await db.tasks.delete(id);
      moved++;
    }
    return moved;
  })) as number;
}

/** 按归档批次恢复个人台账任务；父任务仍归档或缺失时拒绝。 */
export async function restorePersonalArchive(taskId: string): Promise<number> {
  return (await db.transaction('rw', db.tasks, db.archive, async () => {
    const target = await db.archive.get(taskId);
    if (!target) throw new Error('归档任务不存在');
    const batchRows = (await db.archive.toArray()).filter(row => row.archiveBatch === target.archiveBatch);
    const batchIds = new Set(batchRows.map(row => row.task.id));
    for (const row of batchRows) {
      const parentId = row.task.parentId;
      if (parentId && !batchIds.has(parentId) && !(await db.tasks.get(parentId))) {
        throw new Error('父任务仍处于归档状态，无法恢复');
      }
    }
    for (const row of batchRows) {
      await db.tasks.put(row.task);
      await db.archive.delete(row.task.id);
    }
    return batchRows.length;
  })) as number;
}

/** 彻底删除个人归档任务及其全部归档后代。 */
export async function purgePersonalArchive(taskId: string): Promise<number> {
  return (await db.transaction('rw', db.archive, async () => {
    const rows = await db.archive.toArray();
    if (!rows.some(row => row.task.id === taskId)) throw new Error('归档任务不存在');
    const remove = new Set<string>([taskId]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const row of rows) {
        if (remove.has(row.task.id)) continue;
        if (row.task.parentId && remove.has(row.task.parentId)) {
          remove.add(row.task.id);
          changed = true;
        }
      }
    }
    await db.archive.bulkDelete(Array.from(remove));
    return remove.size;
  })) as number;
}

const TASK_ID_FIRST = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const TASK_ID_REST = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function randomTaskIdChar(chars: string): string {
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    const buf = new Uint8Array(1);
    globalThis.crypto.getRandomValues(buf);
    return chars[buf[0] % chars.length];
  }
  return chars[Math.floor(Math.random() * chars.length)];
}

/** 生成统一任务内部 ID：T-YYYYMMDD-XXXXXXXX（首字母 + 7 位 Base32 随机码）。 */
export function nextTaskId(existingIds: ReadonlySet<string> | ReadonlyArray<string>, today?: string): string {
  const existing = existingIds instanceof Set ? existingIds : new Set(existingIds);
  const raw = today ? today.replace(/\D/g, '').slice(0, 8) : '';
  const date = /^\d{8}$/.test(raw) ? raw : yyyyMMdd(new Date());
  let id = '';
  do {
    const suffix = randomTaskIdChar(TASK_ID_FIRST)
      + Array.from({ length: 7 }, () => randomTaskIdChar(TASK_ID_REST)).join('');
    id = `T-${date}-${suffix}`;
  } while (existing.has(id));
  return id;
}
