import { scopedGetItem, scopedRemoveItem, scopedSetItem } from '../userStorage';

/** 帮助文档 DTO（与 GET /api/v1/help 返回一致）。 */
export interface HelpDoc {
  title: string;
  content: string;
  updatedBy: number;
  updatedByName: string | null;
  updatedAt: string;
}

const HELP_CACHE_KEY = 'dsh-ccteamtask:help-doc';

/** 解析本地缓存；缺失或结构非法返回 null，由调用方回退在线读取。 */
export function parseCachedHelp(raw: string | null): HelpDoc | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<HelpDoc> | null;
    if (
      !parsed ||
      typeof parsed.title !== 'string' ||
      typeof parsed.content !== 'string' ||
      typeof parsed.updatedBy !== 'number' ||
      typeof parsed.updatedAt !== 'string'
    ) {
      return null;
    }
    return {
      title: parsed.title,
      content: parsed.content,
      updatedBy: parsed.updatedBy,
      updatedByName: typeof parsed.updatedByName === 'string' ? parsed.updatedByName : null,
      updatedAt: parsed.updatedAt,
    };
  } catch {
    return null;
  }
}

export function readCachedHelp(): HelpDoc | null {
  return parseCachedHelp(scopedGetItem(HELP_CACHE_KEY));
}

export function writeCachedHelp(help: HelpDoc | null): void {
  if (help === null) {
    scopedRemoveItem(HELP_CACHE_KEY);
    return;
  }
  scopedSetItem(HELP_CACHE_KEY, JSON.stringify(help));
}

/** 服务端文档与本地缓存是否不同（含服务端无文档的场景）。 */
export function isHelpChanged(cached: HelpDoc | null, fresh: HelpDoc | null): boolean {
  if (cached === null || fresh === null) return cached !== fresh;
  return (
    cached.title !== fresh.title ||
    cached.content !== fresh.content ||
    cached.updatedBy !== fresh.updatedBy ||
    cached.updatedByName !== fresh.updatedByName ||
    cached.updatedAt !== fresh.updatedAt
  );
}
