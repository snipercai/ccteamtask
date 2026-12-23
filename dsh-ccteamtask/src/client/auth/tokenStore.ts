/**
 * 认证与身份快照存储：唯一接触 Token 的文件。
 * 键值由 hostStorage 写入 $DSH_HOME/storages/dsh-ccteamtask/kv.json：
 * - dsh-ccteamtask:auth = { baseUrl, token }
 * - dsh-ccteamtask:identity = { userId, name, role, baseUrl }
 * Token 不得进入 URL query、console.log、错误上报或 fetch query 参数。
 */
import { kvGetItem, kvRemoveItem, kvSetItem } from '../hostStorage';

const AUTH_KEY = 'dsh-ccteamtask:auth';
const IDENTITY_KEY = 'dsh-ccteamtask:identity';

export interface StoredAuth {
  baseUrl: string;
  token: string;
}

export interface Identity {
  userId: number;
  name: string;
  role: string;
  baseUrl: string;
}

export type RepeatedRole = 'system_admin' | 'task_admin' | 'task_owner';

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export function getAuth(): StoredAuth | null {
  try {
    const raw = kvGetItem(AUTH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredAuth>;
    if (typeof parsed.baseUrl !== 'string' || typeof parsed.token !== 'string') return null;
    if (!parsed.baseUrl || !parsed.token) return null;
    return { baseUrl: normalizeBaseUrl(parsed.baseUrl), token: parsed.token };
  } catch {
    return null;
  }
}

export function saveAuth(baseUrl: string, token: string): void {
  kvSetItem(AUTH_KEY, JSON.stringify({ baseUrl: normalizeBaseUrl(baseUrl), token }));
}

export function clearAuth(): void {
  kvRemoveItem(AUTH_KEY);
}

export function getIdentity(): Identity | null {
  try {
    const raw = kvGetItem(IDENTITY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Identity>;
    if (typeof parsed.userId !== 'number' || typeof parsed.name !== 'string' || typeof parsed.role !== 'string') {
      return null;
    }
    return {
      userId: parsed.userId,
      name: parsed.name,
      role: parsed.role,
      baseUrl: normalizeBaseUrl(typeof parsed.baseUrl === 'string' ? parsed.baseUrl : ''),
    };
  } catch {
    return null;
  }
}

export function saveIdentity(identity: Identity): void {
  kvSetItem(
    IDENTITY_KEY,
    JSON.stringify({
      userId: identity.userId,
      name: identity.name,
      role: identity.role,
      baseUrl: normalizeBaseUrl(identity.baseUrl),
    }),
  );
}

export function clearIdentity(): void {
  kvRemoveItem(IDENTITY_KEY);
}

/** 401：清 Token 与身份快照并通知上层回到未登录工作台。 */
export function handleUnauthorized(): void {
  clearAuth();
  clearIdentity();
  try {
    unauthorizedHandler?.();
  } catch {
    /* 忽略上层处理异常 */
  }
}

/** 退出登录 / 清除凭据。 */
export function clearSession(): void {
  clearAuth();
  clearIdentity();
}
