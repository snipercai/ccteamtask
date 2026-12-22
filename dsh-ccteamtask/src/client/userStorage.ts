/**
 * 按 userId 隔离的键值访问层（底层由 hostStorage 写入 DSH 家目录 kv.json）。
 * 仅管理 dsh-task-ledger:* 键；认证与身份快照（dsh-ccteamtask:auth / identity）
 * 由 auth/tokenStore.ts 全局管理，不在此处隔离。
 * 键格式：<原键>:u<userId>；未登录时 scopedKey 返回 null，禁止读写任何用户数据。
 */
import { kvGetItem, kvRemoveItem, kvSetItem } from './hostStorage';

type StorageUserListener = (userId: number | null) => void | Promise<void>;

let activeUserId: number | null = null;
const listeners = new Set<StorageUserListener>();

/** 当前用户的隔离键；未登录时返回 null。 */
function scopedKey(baseKey: string): string | null {
  if (activeUserId === null) return null;
  return `${baseKey}:u${activeUserId}`;
}

export function scopedGetItem(baseKey: string): string | null {
  const key = scopedKey(baseKey);
  if (!key) return null;
  return kvGetItem(key);
}

export function scopedSetItem(baseKey: string, value: string): void {
  const key = scopedKey(baseKey);
  if (!key) return;
  kvSetItem(key, value);
}

export function scopedRemoveItem(baseKey: string): void {
  const key = scopedKey(baseKey);
  if (!key) return;
  kvRemoveItem(key);
}

export function onStorageUserChange(listener: StorageUserListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 打开用户库时激活该用户的键值命名空间，并等待偏好等监听器完成加载。 */
export async function activateUserStorage(userId: number): Promise<void> {
  if (activeUserId === userId) return;
  activeUserId = userId;
  for (const listener of [...listeners]) {
    try {
      await listener(userId);
    } catch {
      /* 忽略单个监听器异常 */
    }
  }
}

/** 关闭用户库或退出登录时清空当前用户命名空间。 */
export function deactivateUserStorage(): void {
  if (activeUserId === null) return;
  activeUserId = null;
  for (const listener of [...listeners]) {
    try {
      const result = listener(null);
      if (result && typeof (result as Promise<void>).catch === 'function') {
        void (result as Promise<void>).catch(() => {});
      }
    } catch {
      /* 忽略单个监听器异常 */
    }
  }
}
