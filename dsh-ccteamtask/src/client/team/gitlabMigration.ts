import { scopedGetItem, scopedSetItem } from '../userStorage';

const CONFIG_KEY = 'dsh-ccteamtask:gitlab-migration';

export interface GitLabMigrationConfig {
  baseUrl: string;
  project: string;
  branch: string;
  filePath: string;
  token: string;
  queryToken: boolean;
}

export interface GitLabSnapshotCommit {
  id: string;
  shortId: string;
  title: string;
  author: string;
  date: string;
}

export class GitLabError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
    this.name = 'GitLabError';
  }
}

export function getDefaultMigrationConfig(): GitLabMigrationConfig {
  return {
    baseUrl: '',
    project: '',
    branch: 'main',
    filePath: 'data/ccteamtask-server-backup.json',
    token: '',
    queryToken: false,
  };
}

function normalizeConfig(raw: Partial<GitLabMigrationConfig> | null | undefined): GitLabMigrationConfig {
  const defaults = getDefaultMigrationConfig();
  const merged = { ...defaults, ...(raw ?? {}) };
  return {
    baseUrl: String(merged.baseUrl ?? '').trim().replace(/\/+$/, ''),
    project: String(merged.project ?? '').trim(),
    branch: String(merged.branch ?? '').trim() || defaults.branch,
    filePath: String(merged.filePath ?? '').trim().replace(/^\/+/, '') || defaults.filePath,
    token: String(merged.token ?? ''),
    queryToken: merged.queryToken === true,
  };
}

export function getMigrationConfig(): GitLabMigrationConfig {
  try {
    const raw = scopedGetItem(CONFIG_KEY);
    return normalizeConfig(raw ? (JSON.parse(raw) as Partial<GitLabMigrationConfig>) : null);
  } catch {
    return normalizeConfig(null);
  }
}

export function saveMigrationConfig(config: GitLabMigrationConfig): void {
  scopedSetItem(CONFIG_KEY, JSON.stringify(normalizeConfig(config)));
}

export function validateMigrationConfig(config: GitLabMigrationConfig): string[] {
  const errors: string[] = [];
  const base = config.baseUrl.trim();
  if (!base) errors.push('请填写 GitLab 服务地址');
  else if (!/^https?:\/\//i.test(base)) errors.push('GitLab 服务地址必须以 http:// 或 https:// 开头');
  if (!config.project.trim()) errors.push('请填写 GitLab 项目');
  if (!config.branch.trim()) errors.push('请填写分支');
  if (!config.filePath.trim()) errors.push('请填写快照文件路径');
  if (!config.token.trim()) errors.push('请填写 GitLab Token');
  return errors;
}

function projectPath(config: GitLabMigrationConfig): string {
  return encodeURIComponent(config.project.trim().replace(/^\/+|\/+$/g, '').replace(/\.git$/i, ''));
}

function encodedFilePath(config: GitLabMigrationConfig): string {
  return encodeURIComponent(config.filePath.trim().replace(/^\/+/, ''));
}

function maskUrl(url: string): string {
  return url.replace(/private_token=[^&]*/i, 'private_token=***');
}

function formEncode(payload: Record<string, unknown>): string {
  const form = new URLSearchParams();
  for (const [key, value] of Object.entries(payload)) {
    if (value === undefined || value === null) continue;
    form.set(key, typeof value === 'string' ? value : JSON.stringify(value));
  }
  return form.toString();
}

async function request(
  config: GitLabMigrationConfig,
  path: string,
  init?: { method?: string; body?: Record<string, unknown> },
): Promise<Response> {
  const base = config.baseUrl.trim().replace(/\/+$/, '');
  const token = config.token.trim();
  const url = config.queryToken
    ? `${base}/api/v4${path}${path.includes('?') ? '&' : '?'}private_token=${encodeURIComponent(token)}`
    : `${base}/api/v4${path}`;
  const headers: Record<string, string> = {};
  if (!config.queryToken) headers.Authorization = `Bearer ${token}`;
  let body: string | undefined;
  if (init?.body) {
    if (config.queryToken) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      body = formEncode(init.body);
    } else {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(init.body);
    }
  }
  try {
    const response = await fetch(url, {
      method: init?.method ?? 'GET',
      headers,
      body,
      credentials: 'omit',
    });
    const marked = response as Response & { requestUrl?: string };
    marked.requestUrl = maskUrl(url);
    return marked;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new GitLabError(
      `无法连接 GitLab：${init?.method ?? 'GET'} ${maskUrl(url)} · ${detail}`,
    );
  }
}

async function httpError(response: Response): Promise<GitLabError> {
  let detail = '';
  try {
    const text = await response.text();
    if (text) {
      try {
        const data = JSON.parse(text) as { message?: unknown };
        detail =
          typeof data.message === 'string' ? data.message : JSON.stringify(data.message ?? text);
      } catch {
        detail = text;
      }
    }
  } catch {
    /* 忽略响应体读取失败 */
  }
  const shown = `${maskUrl((response as Response & { requestUrl?: string }).requestUrl ?? response.url)}`;
  const suffix = `HTTP ${response.status}${detail ? ` - ${String(detail).slice(0, 300)}` : ''}`;
  if (response.status === 401) return new GitLabError(`GitLab Token 无效（${suffix} · ${shown}）`, 401);
  if (response.status === 403) return new GitLabError(`GitLab 权限不足（${suffix}）`, 403);
  if (response.status === 404) return new GitLabError(`GitLab 资源不存在（${suffix}）`, 404);
  return new GitLabError(`GitLab 请求失败（${suffix}）`, response.status);
}

function assertConfig(config: GitLabMigrationConfig): void {
  const errors = validateMigrationConfig(config);
  if (errors.length) throw new GitLabError(errors[0]);
}

async function readJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    const snippet = text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
    throw new GitLabError(`GitLab 返回了无法解析的内容：HTTP ${response.status}${snippet ? ` · ${snippet}` : ''}`);
  }
}

function decodeBase64Utf8(value: string): string {
  const binary = atob(value.replace(/\s+/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}

async function readRemoteFile(
  config: GitLabMigrationConfig,
  ref: string,
): Promise<{ text: string; lastCommitId: string | null } | null> {
  const response = await request(
    config,
    `/projects/${projectPath(config)}/repository/files/${encodedFilePath(config)}?ref=${encodeURIComponent(ref)}`,
  );
  if (response.status === 404) return null;
  if (!response.ok) throw await httpError(response);
  const data = await readJson<{ content?: unknown; last_commit_id?: unknown }>(response);
  return {
    text: decodeBase64Utf8(String(data.content ?? '')),
    lastCommitId: typeof data.last_commit_id === 'string' ? data.last_commit_id : null,
  };
}

export async function testMigrationConnection(config: GitLabMigrationConfig): Promise<{
  project: string;
  branch: string;
  commit: string;
  user: string;
}> {
  assertConfig(config);
  const project = projectPath(config);
  const projectRes = await request(config, `/projects/${project}`);
  if (!projectRes.ok) throw await httpError(projectRes);
  const projectData = await readJson<{ name_with_namespace?: unknown; path_with_namespace?: unknown }>(
    projectRes,
  );
  const branchRes = await request(
    config,
    `/projects/${project}/repository/branches/${encodeURIComponent(config.branch.trim())}`,
  );
  if (!branchRes.ok) throw await httpError(branchRes);
  const branchData = await readJson<{ commit?: { short_id?: unknown } }>(branchRes);
  let user = '';
  try {
    const userRes = await request(config, '/user');
    if (userRes.ok) {
      const data = await readJson<{ username?: unknown }>(userRes);
      user = typeof data.username === 'string' ? data.username : '';
    }
  } catch {
    /* 用户信息不影响连接判断 */
  }
  return {
    project: String(projectData.path_with_namespace ?? projectData.name_with_namespace ?? config.project),
    branch: config.branch.trim(),
    commit: String(branchData.commit?.short_id ?? ''),
    user,
  };
}

export async function listMigrationSnapshots(
  config: GitLabMigrationConfig,
): Promise<GitLabSnapshotCommit[]> {
  assertConfig(config);
  const params = new URLSearchParams({
    path: config.filePath.trim().replace(/^\/+/, ''),
    ref_name: config.branch.trim(),
    per_page: '30',
  });
  const response = await request(
    config,
    `/projects/${projectPath(config)}/repository/commits?${params.toString()}`,
  );
  if (response.status === 404) return [];
  if (!response.ok) throw await httpError(response);
  const list = await readJson<Array<Record<string, unknown>>>(response);
  if (!Array.isArray(list)) return [];
  return list.map(item => ({
    id: String(item.id ?? ''),
    shortId: String(item.short_id ?? ''),
    title: String(item.title ?? ''),
    author: String(item.author_name ?? ''),
    date: String(item.created_at ?? ''),
  }));
}

export async function readOfflineMigrationSnapshot(file: File): Promise<unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    throw new GitLabError('离线快照文件不是有效的 JSON');
  }
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const snapshot = (parsed as { snapshot?: unknown }).snapshot;
    if (snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot)) return snapshot;
  }
  return parsed;
}

export async function fetchMigrationSnapshot(
  config: GitLabMigrationConfig,
  ref?: string,
): Promise<{ snapshot: unknown; commitId: string | null }> {
  assertConfig(config);
  const targetRef = (ref ?? config.branch).trim();
  const file = await readRemoteFile(config, targetRef);
  if (!file) {
    throw new GitLabError('GitLab 仓库中尚未找到迁移快照文件，请先执行备份');
  }
  let snapshot: unknown;
  try {
    snapshot = JSON.parse(file.text);
  } catch {
    throw new GitLabError('GitLab 中的快照文件不是有效的 JSON');
  }
  return { snapshot, commitId: ref ? ref.trim() : file.lastCommitId };
}

function stamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function uploadMessage(snapshot: unknown): string {
  const data = (snapshot as { data?: { tasks?: unknown[]; users?: unknown[]; auditLogs?: unknown[] } })?.data;
  if (!data) return `chore(migration): 团队数据迁移备份 ${stamp()}`;
  return `chore(migration): 团队数据迁移备份（用户 ${data.users?.length ?? 0} / 任务 ${data.tasks?.length ?? 0} / 审计 ${data.auditLogs?.length ?? 0}） ${stamp()}`;
}

function isConflict(error: unknown): boolean {
  return error instanceof GitLabError && (error.status === 400 || error.status === 409);
}

export async function uploadMigrationSnapshot(
  config: GitLabMigrationConfig,
  snapshot: unknown,
): Promise<void> {
  assertConfig(config);
  const content = JSON.stringify(snapshot, null, 2);
  const cleanPath = config.filePath.trim().replace(/^\/+/, '');
  const branch = config.branch.trim();
  const message = uploadMessage(snapshot);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const current = await readRemoteFile(config, branch);
    const lastCommitId = current?.lastCommitId ?? null;
    try {
      if (config.queryToken) {
        const response = await request(
          config,
          `/projects/${projectPath(config)}/repository/commits`,
          {
            method: 'POST',
            body: {
              branch,
              commit_message: message,
              'actions[][action]': lastCommitId ? 'update' : 'create',
              'actions[][file_path]': cleanPath,
              'actions[][content]': content,
            },
          },
        );
        if (!response.ok) throw await httpError(response);
        return;
      }
      const body: Record<string, unknown> = {
        branch,
        content,
        commit_message: message,
      };
      if (lastCommitId) body.last_commit_id = lastCommitId;
      const response = await request(
        config,
        `/projects/${projectPath(config)}/repository/files/${encodedFilePath(config)}`,
        { method: lastCommitId ? 'PUT' : 'POST', body },
      );
      if (!response.ok) throw await httpError(response);
      return;
    } catch (error) {
      if (isConflict(error) && attempt < 2) continue;
      throw error;
    }
  }
}
