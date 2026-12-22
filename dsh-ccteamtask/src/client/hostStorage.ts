/**
 * 前端持久化访问层：通过宿主路由读写 $DSH_HOME/storages/dsh-ccteamtask/ 下的 JSON 文件。
 * - kv.json：认证/身份与个人台账偏好等键值（字符串值）
 * - users/u<userId>/personal.json、team-cache.json：个人库与团队缓存库
 * 不再使用浏览器 IndexedDB 或 localStorage 持久化。
 */
const STORAGE_ROUTE = 'api/dsh-ccteamtask/storage';

type DbKind = 'personal' | 'team-cache';

interface StorageEnvelope<T> {
  ok?: boolean;
  value?: T;
  error?: { code?: string; message?: string };
}

let kv: Record<string, string> = {};
let initialized = false;
let initPromise: Promise<void> | null = null;
let writeChain: Promise<void> = Promise.resolve();

async function call<T>(payload: unknown): Promise<T> {
  const response = await fetch(STORAGE_ROUTE, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    cache: 'no-store',
  });
  if (!response.ok) throw new Error(`host storage HTTP ${response.status}`);
  const envelope = (await response.json()) as StorageEnvelope<T> | null;
  if (!envelope || envelope.ok !== true) {
    throw new Error(envelope?.error?.message ?? 'host storage request failed');
  }
  return envelope.value as T;
}

/** 启动时加载 kv.json；失败时保持未初始化并抛出，由调用方决定回退。 */
export function ensureHostStorage(): Promise<void> {
  if (initPromise === null) {
    initPromise = (async () => {
      const data = await call<{ kv?: Record<string, string> }>({ op: 'init' });
      const loaded = data?.kv;
      const loadedKv = loaded && typeof loaded === 'object' && !Array.isArray(loaded) ? loaded : {};
      kv = { ...loadedKv, ...kv };
      initialized = true;
    })().catch(error => {
      initPromise = null;
      throw error;
    });
  }
  return initPromise;
}

export function isHostStorageReady(): boolean {
  return initialized;
}

export function kvGetItem(key: string): string | null {
  return Object.prototype.hasOwnProperty.call(kv, key) ? kv[key] : null;
}

export function kvSetItem(key: string, value: string): void {
  kv[key] = value;
  enqueueWrite({ op: 'kvSet', key, value });
}

export function kvRemoveItem(key: string): void {
  if (Object.prototype.hasOwnProperty.call(kv, key)) delete kv[key];
  enqueueWrite({ op: 'kvRemove', key });
}

function enqueueWrite(payload: unknown): void {
  writeChain = writeChain.then(async () => {
    try {
      await call(payload);
    } catch (error) {
      console.error('[task-ledger] host storage write failed', error);
    }
  });
}

export function flushHostStorage(): Promise<void> {
  return writeChain;
}

export async function loadUserDb<T>(userId: number, kind: DbKind): Promise<T | null> {
  await ensureHostStorage();
  return call<T | null>({ op: 'dbLoad', userId, kind });
}

export async function saveUserDb(userId: number, kind: DbKind, data: unknown): Promise<void> {
  await ensureHostStorage();
  await call({ op: 'dbSave', userId, kind, data });
}
