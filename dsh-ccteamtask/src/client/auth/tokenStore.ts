/**
 * 认证与身份快照存储：唯一接触 Token 的文件。
 * localStorage key：
 * - dsh-ccteamtask:auth = { baseUrl, token }
 * - dsh-ccteamtask:identity = { userId, name, role, baseUrl }
 * Token 不得进入 URL query、console.log、错误上报或 fetch query 参数。
 */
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
    const raw = localStorage.getItem(AUTH_KEY);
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
  try {
    localStorage.setItem(AUTH_KEY, JSON.stringify({ baseUrl: normalizeBaseUrl(baseUrl), token }));
  } catch {
    /* 忽略存储失败 */
  }
}

export function clearAuth(): void {
  try {
    localStorage.removeItem(AUTH_KEY);
  } catch {
    /* 忽略 */
  }
}

export function getIdentity(): Identity | null {
  try {
    const raw = localStorage.getItem(IDENTITY_KEY);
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
  try {
    localStorage.setItem(
      IDENTITY_KEY,
      JSON.stringify({
        userId: identity.userId,
        name: identity.name,
        role: identity.role,
        baseUrl: normalizeBaseUrl(identity.baseUrl),
      }),
    );
  } catch {
    /* 忽略存储失败 */
  }
}

export function clearIdentity(): void {
  try {
    localStorage.removeItem(IDENTITY_KEY);
  } catch {
    /* 忽略 */
  }
}

/** 401：清 Token 与身份快照并通知上层回登录页。 */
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
