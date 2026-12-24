import { db, getActiveUserId, getTeamDb, LOCAL_USER_ID, type SyncBaseRow, type TeamTaskDto } from './db';
import { allTaskTypes, getCustomTaskTypes, mergeCustomTaskTypes } from './options';
import type { TaskTypeSummary, UserSummary } from './teamStore';
import {
  fingerprintTasks,
  mergeTasks,
  sameTask,
  toPlainTasks,
  type MergeStats,
  type SyncConflict,
} from './merge';
import { TASK_STATUSES, taskTypeCode, taskTypeLabel, type TaskRecord, type TaskStatus, type TaskTypeOption } from './types';
import { log } from './logger';
import { scopedGetItem, scopedSetItem } from './userStorage';

const CONFIG_KEY = 'dsh-ccteamtask:gitlab-sync';
const STATE_KEY = 'dsh-ccteamtask:gitlab-sync-state';
const LEDGERS_KEY = 'dsh-ccteamtask:gitlab-sync-ledgers';
const BASE_KEY = 'base';
const CHECK_INTERVAL_MS = 60_000;

/** 支持 GitLab 同步的台账种类：个人台账双向同步，团队台账仅单向推送备份。 */
export type SyncLedger = 'personal' | 'team';
export const SYNC_LEDGERS: readonly SyncLedger[] = ['personal', 'team'];

function configKey(ledger: SyncLedger): string {
  return ledger === 'personal' ? CONFIG_KEY : `${CONFIG_KEY}:${ledger}`;
}

function stateKey(ledger: SyncLedger): string {
  return ledger === 'personal' ? STATE_KEY : `${STATE_KEY}:${ledger}`;
}

export interface SyncConfig {
  baseUrl: string;
  project: string;
  branch: string;
  filePath: string;
  token: string;
  /** 兼容模式：令牌走查询参数、请求体用表单编码，避免浏览器触发 CORS 预检。 */
  queryToken: boolean;
  intervalHours: number;
  scopeAll: boolean;
  scopeTypes: string[];
}

export type SyncMode = 'sync' | 'pull';
export type SyncResultMode = SyncMode | 'restore' | 'cleanup';

export interface SyncResultSummary {
  at: string;
  mode: SyncResultMode;
  added: number;
  updated: number;
  deleted: number;
  conflicts: number;
  pushed: boolean;
  skipped: boolean;
  items: SyncConflict[];
}

export interface SyncState {
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastErrorKey: string | null;
  lastErrorDetail: string | null;
  needsInitialChoice: boolean;
  lastResult: SyncResultSummary | null;
}

export interface SyncOutcome {
  needsChoice: boolean;
  result: SyncResultSummary | null;
}

export interface SharedTypeInfo {
  code: string;
  name: string;
  rootCount: number;
  taskCount: number;
}

export interface SyncHistoryEntry {
  id: string;
  shortId: string;
  title: string;
  author: string;
  date: string;
}

export interface CleanupResult {
  roots: number;
  tasks: number;
  localDeleted: number;
}

interface RemoteFileInfo {
  tasks: TaskRecord[];
  taskTypes: TaskTypeOption[];
  lastCommitId: string | null;
}

function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = scopedGetItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(key: string, value: unknown): void {
  scopedSetItem(key, JSON.stringify(value));
}

export function getDefaultSyncConfig(ledger: SyncLedger = 'personal'): SyncConfig {
  return {
    baseUrl: '',
    project: '',
    branch: 'main',
    filePath: ledger === 'team' ? 'data/ccteamtask-team.json' : 'data/ccteamtask.json',
    token: '',
    queryToken: false,
    intervalHours: 0,
    scopeAll: true,
    scopeTypes: [],
  };
}

function normalizeConfig(raw: Partial<SyncConfig> | null | undefined, ledger: SyncLedger): SyncConfig {
  const d = getDefaultSyncConfig(ledger);
  const merged = { ...d, ...(raw ?? {}) };
  return {
    baseUrl: String(merged.baseUrl ?? '').trim(),
    project: String(merged.project ?? '').trim(),
    branch: String(merged.branch ?? '').trim() || d.branch,
    filePath: String(merged.filePath ?? '').trim().replace(/^\/+/, '') || d.filePath,
    token: String(merged.token ?? ''),
    queryToken: merged.queryToken === true,
    intervalHours: [0, 6, 24, 72, 168].includes(Number(merged.intervalHours)) ? Number(merged.intervalHours) : 0,
    scopeAll: merged.scopeAll !== false,
    scopeTypes: Array.isArray(merged.scopeTypes)
      ? [...new Set(merged.scopeTypes.map(c => taskTypeCode(String(c))).filter(Boolean))]
      : [],
  };
}

export function getSyncConfig(ledger: SyncLedger = 'personal'): SyncConfig {
  return normalizeConfig(readJSON<Partial<SyncConfig>>(configKey(ledger), {}), ledger);
}

export function saveSyncConfig(config: SyncConfig, ledger: SyncLedger = 'personal'): void {
  writeJSON(configKey(ledger), normalizeConfig(config, ledger));
}

/** 已启用同步的台账种类；默认仅个人台账，兼容旧版本配置。 */
export function getEnabledSyncLedgers(): SyncLedger[] {
  const raw = readJSON<unknown>(LEDGERS_KEY, null);
  if (!Array.isArray(raw)) return ['personal'];
  const list = SYNC_LEDGERS.filter(ledger => raw.includes(ledger));
  return list.length ? list : ['personal'];
}

export function saveEnabledSyncLedgers(ledgers: readonly SyncLedger[]): void {
  const list = SYNC_LEDGERS.filter(ledger => ledgers.includes(ledger));
  writeJSON(LEDGERS_KEY, list.length ? list : ['personal']);
}

function defaultState(): SyncState {
  return {
    lastAttemptAt: null,
    lastSuccessAt: null,
    lastErrorKey: null,
    lastErrorDetail: null,
    needsInitialChoice: false,
    lastResult: null,
  };
}

export function getSyncState(ledger: SyncLedger = 'personal'): SyncState {
  const raw = readJSON<Partial<SyncState>>(stateKey(ledger), {});
  return { ...defaultState(), ...(raw ?? {}) };
}

function saveSyncState(state: SyncState, ledger: SyncLedger = 'personal'): void {
  writeJSON(stateKey(ledger), state);
}

export async function getSyncBase(): Promise<SyncBaseRow | undefined> {
  return db.sync.get(BASE_KEY);
}

async function saveSyncBase(tasks: TaskRecord[]): Promise<void> {
  await db.sync.put({ key: BASE_KEY, tasks, syncedAt: new Date().toISOString() });
}

export class SyncError extends Error {
  constructor(
    public key: string,
    public detail = '',
    public status?: number,
  ) {
    super(key);
    this.name = 'SyncError';
  }
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  try {
    return String(error);
  } catch {
    return '';
  }
}

function stamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} `
    + `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function validateConnection(config: SyncConfig): string[] {
  const keys: string[] = [];
  const base = config.baseUrl.trim();
  if (!base) keys.push('sync.err.required');
  else if (!/^https?:\/\//i.test(base)) keys.push('sync.err.baseUrl');
  if (!config.project.trim() || !config.branch.trim() || !config.filePath.trim()) keys.push('sync.err.required');
  if (!config.token.trim()) keys.push('sync.err.token');
  return [...new Set(keys)];
}

export function validateSyncConfig(config: SyncConfig): string[] {
  const keys = validateConnection(config);
  if (!config.scopeAll && config.scopeTypes.length === 0) keys.push('sync.err.scope');
  return [...new Set(keys)];
}

function assertConnection(config: SyncConfig): void {
  const keys = validateConnection(config);
  if (keys.length) throw new SyncError(keys[0]);
}

function assertSync(config: SyncConfig): void {
  const keys = validateSyncConfig(config);
  if (keys.length) throw new SyncError(keys[0]);
}

/* ---------------------------------- 范围 ---------------------------------- */

export interface ScopeInfo {
  ids: Set<string>;
  roots: string[];
}

/**
 * 以根任务的任务类型计算同步范围：命中类型的根任务及其全部后代整棵纳入。
 * 同一根任务在本地/远端/基准任一份中类型命中即视为在范围内。
 */
export function computeScope(
  local: readonly TaskRecord[],
  remote: readonly TaskRecord[],
  base: readonly TaskRecord[],
  config: Pick<SyncConfig, 'scopeAll' | 'scopeTypes'>,
): ScopeInfo {
  const view = new Map<string, TaskRecord>();
  for (const r of base) view.set(r.id, r);
  for (const r of remote) view.set(r.id, r);
  for (const r of local) view.set(r.id, r);

  if (config.scopeAll || config.scopeTypes.length === 0) {
    const roots = [...view.values()]
      .filter(r => !r.parentId || !view.has(r.parentId))
      .map(r => r.id)
      .sort((a, b) => a.localeCompare(b));
    return { ids: new Set(view.keys()), roots };
  }
  const selected = new Set(config.scopeTypes.map(c => taskTypeCode(c)).filter(Boolean));
  const codesById = new Map<string, Set<string>>();
  for (const list of [base, remote, local]) {
    for (const r of list) {
      const set = codesById.get(r.id) ?? new Set<string>();
      const code = taskTypeCode(r.taskType);
      if (code) set.add(code);
      codesById.set(r.id, set);
    }
  }
  const children = new Map<string, string[]>();
  for (const r of view.values()) {
    if (!r.parentId || !view.has(r.parentId)) continue;
    const arr = children.get(r.parentId) ?? [];
    arr.push(r.id);
    children.set(r.parentId, arr);
  }
  const ids = new Set<string>();
  const roots: string[] = [];
  for (const r of view.values()) {
    if (r.parentId && view.has(r.parentId)) continue;
    const codes = codesById.get(r.id);
    if (!codes || ![...codes].some(code => selected.has(code))) continue;
    roots.push(r.id);
    const stack = [r.id];
    while (stack.length) {
      const id = stack.pop()!;
      if (ids.has(id)) continue;
      ids.add(id);
      for (const child of children.get(id) ?? []) stack.push(child);
    }
  }
  roots.sort((a, b) => a.localeCompare(b));
  return { ids, roots };
}

export function computeScopePreview(records: readonly TaskRecord[], config: SyncConfig): ScopeInfo {
  return computeScope(records, [], [], config);
}

/* -------------------------------- 远端解析 -------------------------------- */

function decodeBase64Utf8(value: string): string {
  const binary = atob(value.replace(/\s+/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asTextOrNull(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null;
}

function normalizeRemoteTask(raw: Record<string, unknown>, id: string): TaskRecord {
  const status = asText(raw.status);
  return {
    id,
    parentId: typeof raw.parentId === 'string' && raw.parentId ? raw.parentId : null,
    taskType: taskTypeCode(asText(raw.taskType)) || 'SP',
    taskId: asText(raw.taskId) || id,
    name: asText(raw.name),
    owner: asText(raw.owner),
    coOwner: asText(raw.coOwner),
    status: (TASK_STATUSES.includes(status as TaskStatus) ? status : '待启动') as TaskStatus,
    plannedDate: asTextOrNull(raw.plannedDate),
    actualDate: asTextOrNull(raw.actualDate),
    workload: typeof raw.workload === 'number' && Number.isFinite(raw.workload) ? raw.workload : null,
    progress: asText(raw.progress),
    riskNext: asText(raw.riskNext),
    deliverable: asText(raw.deliverable),
    taskTag: asText(raw.taskTag),
    lastUpdated: asTextOrNull(raw.lastUpdated),
    history: asText(raw.history),
  };
}

function normalizeRemoteTaskTypes(value: unknown): TaskTypeOption[] {
  if (!Array.isArray(value)) return [];
  const byCode = new Map<string, string>();
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    const code = asText(raw.code).trim().toUpperCase();
    const name = asText(raw.name).trim();
    if (!/^[A-Z]{1,4}$/.test(code) || !name) continue;
    byCode.set(code, name);
  }
  return [...byCode].map(([code, name]) => ({ code, name }));
}

export interface RemotePayload {
  tasks: TaskRecord[];
  taskTypes: TaskTypeOption[];
}

export function parseRemotePayload(text: string): RemotePayload {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new SyncError('sync.err.invalidRemote');
  }
  const list = Array.isArray(data)
    ? data
    : data && typeof data === 'object' && Array.isArray((data as { tasks?: unknown }).tasks)
      ? (data as { tasks: unknown[] }).tasks
      : null;
  if (!list) throw new SyncError('sync.err.invalidRemote');
  const taskTypes = data && typeof data === 'object' && !Array.isArray(data)
    ? normalizeRemoteTaskTypes((data as { taskTypes?: unknown }).taskTypes)
    : [];
  const seen = new Set<string>();
  const tasks: TaskRecord[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    const id = asText(raw.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    tasks.push(normalizeRemoteTask(raw, id));
  }
  return { tasks, taskTypes };
}

export function parseRemoteTasks(text: string): TaskRecord[] {
  return parseRemotePayload(text).tasks;
}

/* --------------------------------- GitLab -------------------------------- */

function projectPath(config: SyncConfig): string {
  return encodeURIComponent(config.project.trim().replace(/^\/+|\/+$/g, '').replace(/\.git$/i, ''));
}

function encodedFilePath(config: SyncConfig): string {
  return encodeURIComponent(config.filePath.trim().replace(/^\/+/, ''));
}

/** 兼容模式下的表单编码体：把 JSON 字符串转成 x-www-form-urlencoded。 */
function formEncode(json: string): string {
  const data = JSON.parse(json) as Record<string, unknown>;
  const form = new URLSearchParams();
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined || value === null) continue;
    form.set(key, typeof value === 'string' ? value : JSON.stringify(value));
  }
  return form.toString();
}

/** 兼容模式把令牌放在查询串里，展示与日志必须脱敏。 */
function maskUrl(url: string): string {
  return url.replace(/private_token=[^&]*/i, 'private_token=***');
}

async function request(config: SyncConfig, path: string, init?: RequestInit): Promise<Response> {
  const base = config.baseUrl.trim().replace(/\/+$/, '');
  const token = config.token.trim();
  const url = config.queryToken
    ? `${base}/api/v4${path}${path.includes('?') ? '&' : '?'}private_token=${encodeURIComponent(token)}`
    : `${base}/api/v4${path}`;
  const headers: Record<string, string> = {};
  if (!config.queryToken) headers.Authorization = `Bearer ${token}`;
  let body = init?.body as string | undefined;
  if (body) {
    if (config.queryToken) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      body = formEncode(body);
    } else {
      headers['Content-Type'] = 'application/json';
    }
  }
  try {
    const response = await fetch(url, { ...init, body, headers, credentials: 'omit' });
    const marked = response as Response & { requestUrl?: string };
    marked.requestUrl = maskUrl(url);
    return marked;
  } catch (error) {
    throw new SyncError('sync.err.network', `${init?.method ?? 'GET'} ${maskUrl(url)} · ${errorText(error)}`);
  }
}

async function httpError(response: Response): Promise<SyncError> {
  let detail = '';
  try {
    const body = await response.text();
    if (body) {
      try {
        const json = JSON.parse(body) as { message?: unknown };
        detail = typeof json.message === 'string' ? json.message : JSON.stringify(json.message ?? body);
      } catch {
        detail = body;
      }
    }
  } catch {
    /* 忽略响应体读取失败 */
  }
  const suffix = `HTTP ${response.status}${detail ? ` - ${detail.slice(0, 300)}` : ''}`;
  if (response.status === 401) return new SyncError('sync.err.unauthorized', suffix, 401);
  if (response.status === 403) return new SyncError('sync.err.forbidden', suffix, 403);
  if (response.status === 404) return new SyncError('sync.err.notFound', suffix, 404);
  return new SyncError('sync.err.http', suffix, response.status);
}

/** 读取 JSON 响应；网关/登录页常返回 HTML 且状态码为 200，需给出可诊断的提示。 */
async function readJson<T>(response: Response): Promise<T> {
  const body = await response.text();
  try {
    return JSON.parse(body) as T;
  } catch {
    const requested = (response as Response & { requestUrl?: string }).requestUrl;
    const url = response.redirected ? `${requested ?? ''} → ${response.url}` : (requested ?? response.url);
    const snippet = body.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
    throw new SyncError('sync.err.notJson', `HTTP ${response.status} · ${url} · ${snippet}`, response.status);
  }
}

async function readRemote(config: SyncConfig): Promise<RemoteFileInfo | null> {
  const response = await request(
    config,
    `/projects/${projectPath(config)}/repository/files/${encodedFilePath(config)}?ref=${encodeURIComponent(config.branch.trim())}`,
  );
  if (response.status === 404) return null;
  if (!response.ok) throw await httpError(response);
  const data = await readJson<{ content?: unknown; last_commit_id?: unknown }>(response);
  const parsed = parseRemotePayload(decodeBase64Utf8(String(data.content ?? '')));
  return {
    tasks: parsed.tasks,
    taskTypes: parsed.taskTypes,
    lastCommitId: typeof data.last_commit_id === 'string' ? data.last_commit_id : null,
  };
}

async function readRemoteAt(config: SyncConfig, ref: string): Promise<{ tasks: TaskRecord[]; taskTypes: TaskTypeOption[]; text: string }> {
  const response = await request(
    config,
    `/projects/${projectPath(config)}/repository/files/${encodedFilePath(config)}?ref=${encodeURIComponent(ref)}`,
  );
  if (!response.ok) throw await httpError(response);
  const data = await readJson<{ content?: unknown }>(response);
  const text = decodeBase64Utf8(String(data.content ?? ''));
  const parsed = parseRemotePayload(text);
  return { tasks: parsed.tasks, taskTypes: parsed.taskTypes, text };
}

interface PutFileOptions {
  /** 覆盖写入文件的任务类型定义（团队台账使用服务端全局类型，个人台账沿用本地自定义类型）。 */
  types?: readonly TaskTypeOption[];
  ledger?: SyncLedger;
}

function buildPayload(
  tasks: readonly TaskRecord[],
  config: SyncConfig,
  options: PutFileOptions = {},
): Record<string, unknown> {
  const sorted = tasks.slice().sort((a, b) => a.id.localeCompare(b.id));
  const taskTypes = (options.types ?? getCustomTaskTypes())
    .map(item => ({ code: (item.code ?? '').trim().toUpperCase(), name: (item.name ?? '').trim() }))
    .filter(item => /^[A-Z]{1,4}$/.test(item.code) && item.name)
    .sort((a, b) => a.code.localeCompare(b.code));
  return {
    schema: 'dsh-ccteamtask-sync',
    version: 1,
    ...(options.ledger === 'team' ? { ledger: 'team' } : {}),
    createdAt: new Date().toISOString(),
    taskCount: sorted.length,
    scope: {
      mode: config.scopeAll ? 'all' : 'types',
      types: config.scopeAll ? [] : config.scopeTypes,
    },
    taskTypes,
    tasks: toPlainTasks(sorted),
  };
}

async function putFile(
  config: SyncConfig,
  tasks: readonly TaskRecord[],
  lastCommitId: string | null,
  message: string,
  options: PutFileOptions = {},
): Promise<void> {
  const content = JSON.stringify(buildPayload(tasks, config, options), null, 2);
  if (config.queryToken) {
    // 兼容模式：PUT 会触发预检，改用 Commits API（POST + 表单编码）写入。
    const response = await request(config, `/projects/${projectPath(config)}/repository/commits`, {
      method: 'POST',
      body: JSON.stringify({
        branch: config.branch.trim(),
        commit_message: message,
        'actions[][action]': lastCommitId ? 'update' : 'create',
        'actions[][file_path]': config.filePath.trim().replace(/^\/+/, ''),
        'actions[][content]': content,
      }),
    });
    if (!response.ok) throw await httpError(response);
    return;
  }
  const body: Record<string, unknown> = {
    branch: config.branch.trim(),
    content,
    commit_message: message,
  };
  if (lastCommitId) body.last_commit_id = lastCommitId;
  const response = await request(
    config,
    `/projects/${projectPath(config)}/repository/files/${encodedFilePath(config)}`,
    { method: lastCommitId ? 'PUT' : 'POST', body: JSON.stringify(body) },
  );
  if (!response.ok) throw await httpError(response);
}

function isConcurrencyError(error: unknown): boolean {
  return error instanceof SyncError && (error.status === 400 || error.status === 409);
}

export async function testConnection(config: SyncConfig): Promise<{
  project: string;
  branch: string;
  commit: string;
  user: string;
}> {
  assertConnection(config);
  const project = projectPath(config);
  const projectRes = await request(config, `/projects/${project}`);
  if (!projectRes.ok) throw await httpError(projectRes);
  const projectData = await readJson<{ name_with_namespace?: unknown; path_with_namespace?: unknown }>(projectRes);
  const branchRes = await request(config, `/projects/${project}/repository/branches/${encodeURIComponent(config.branch.trim())}`);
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
    project: String(projectData.name_with_namespace ?? projectData.path_with_namespace ?? config.project),
    branch: config.branch.trim(),
    commit: String(branchData.commit?.short_id ?? ''),
    user,
  };
}

/* -------------------------------- 同步执行 -------------------------------- */

let running = false;

export function isSyncRunning(): boolean {
  return running;
}

async function withLock<T>(fn: () => Promise<T>): Promise<T> {
  if (running) throw new SyncError('sync.err.busy');
  running = true;
  try {
    return await fn();
  } finally {
    running = false;
  }
}

function zeroStats(): MergeStats {
  return { added: 0, updated: 0, deleted: 0, conflicts: 0 };
}

function statsVsLocal(merged: readonly TaskRecord[], local: readonly TaskRecord[]): MergeStats {
  const localMap = new Map(local.map(r => [r.id, r]));
  const mergedMap = new Map(merged.map(r => [r.id, r]));
  let added = 0;
  let updated = 0;
  let deleted = 0;
  for (const record of merged) {
    const before = localMap.get(record.id);
    if (!before) added++;
    else if (!sameTask(before, record)) updated++;
  }
  for (const id of localMap.keys()) {
    if (!mergedMap.has(id)) deleted++;
  }
  return { added, updated, deleted, conflicts: 0 };
}

function shorten(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  return value.length > 200 ? value.slice(0, 200) : value;
}

function finish(
  mode: SyncResultMode,
  stats: MergeStats,
  conflicts: SyncConflict[],
  pushed: boolean,
  skipped: boolean,
  ledger: SyncLedger = 'personal',
): SyncOutcome {
  const state = getSyncState(ledger);
  const at = new Date().toISOString();
  const result: SyncResultSummary = {
    at,
    mode,
    added: stats.added,
    updated: stats.updated,
    deleted: stats.deleted,
    conflicts: conflicts.length,
    pushed,
    skipped,
    items: conflicts.slice(0, 100).map(c => ({
      ...c,
      local: shorten(c.local),
      remote: shorten(c.remote),
    })),
  };
  state.lastSuccessAt = at;
  state.lastErrorKey = null;
  state.lastErrorDetail = null;
  state.needsInitialChoice = false;
  state.lastResult = result;
  saveSyncState(state, ledger);
  return { needsChoice: false, result };
}

function recordFailure(error: unknown, ledger: SyncLedger = 'personal'): SyncError {
  const err = error instanceof SyncError ? error : new SyncError('sync.err.http', errorText(error));
  const state = getSyncState(ledger);
  state.lastErrorKey = err.key;
  state.lastErrorDetail = err.detail || '';
  saveSyncState(state, ledger);
  log('warn', 'sync', 'sync failed', { ledger, key: err.key, detail: err.detail });
  return err;
}

async function writeScopedLocal(merged: readonly TaskRecord[], localScope: readonly TaskRecord[]): Promise<void> {
  const keep = new Set(merged.map(r => r.id));
  const remove = localScope.filter(r => !keep.has(r.id)).map(r => r.id);
  await db.transaction('rw', db.tasks, async () => {
    if (merged.length) await db.tasks.bulkPut(merged.slice());
    if (remove.length) await db.tasks.bulkDelete(remove);
  });
}

function commitMessage(count: number): string {
  return `chore(sync): 个人台账同步（${count} 条） ${stamp()}`;
}

function cleanupMessage(codes: readonly string[]): string {
  return `chore(sync): 清理个人台账类型 ${codes.join(',')} ${stamp()}`;
}

function restoreMessage(shortId: string): string {
  return `chore(sync): 回滚个人台账到 ${shortId} ${stamp()}`;
}

interface SyncOptions {
  firstMode?: 'merge' | 'remote';
}

export async function syncNow(config: SyncConfig, mode: SyncMode = 'sync', options: SyncOptions = {}): Promise<SyncOutcome> {
  assertSync(config);
  return withLock(async () => {
    const state = getSyncState();
    state.lastAttemptAt = new Date().toISOString();
    state.lastErrorKey = null;
    state.lastErrorDetail = null;
    saveSyncState(state);
    try {
      return await runSync(config, mode, options);
    } catch (error) {
      throw recordFailure(error);
    }
  });
}

async function runSync(config: SyncConfig, mode: SyncMode, options: SyncOptions): Promise<SyncOutcome> {
  let concurrency: SyncError | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const remote = await readRemote(config);
    if (remote && remote.taskTypes.length) mergeCustomTaskTypes(remote.taskTypes);
    const local = await db.tasks.toArray();
    const base = await getSyncBase();
    const scope = computeScope(local, remote?.tasks ?? [], base?.tasks ?? [], config);
    const localScope = local.filter(r => scope.ids.has(r.id));
    const remoteScope = (remote?.tasks ?? []).filter(r => scope.ids.has(r.id));
    const baseScope = (base?.tasks ?? []).filter(r => scope.ids.has(r.id));

    if (!base) {
      if (remote && localScope.length > 0 && options.firstMode !== 'merge') {
        const state = getSyncState();
        state.needsInitialChoice = true;
        saveSyncState(state);
        return { needsChoice: true, result: null };
      }
      if (!remote && localScope.length === 0) {
        return finish(mode, zeroStats(), [], false, true);
      }
      if (remote && localScope.length === 0) {
        await writeScopedLocal(remoteScope, localScope);
        await saveSyncBase(remoteScope);
        return finish(mode, statsVsLocal(remoteScope, localScope), [], false, false);
      }
      if (!remote) {
        try {
          await putFile(config, localScope, null, commitMessage(localScope.length));
        } catch (error) {
          if (isConcurrencyError(error) && attempt < 2) {
            concurrency = error as SyncError;
            continue;
          }
          throw error;
        }
        await saveSyncBase(localScope);
        return finish(mode, statsVsLocal(localScope, localScope), [], true, false);
      }
    }

    if (remote && base) {
      const localChanged = fingerprintTasks(localScope) !== fingerprintTasks(baseScope);
      const remoteChanged = fingerprintTasks(remoteScope) !== fingerprintTasks(baseScope);
      if (!localChanged && !remoteChanged) {
        return finish(mode, zeroStats(), [], false, true);
      }
    }

    let merged: TaskRecord[];
    const conflicts: SyncConflict[] = [];
    if (remote) {
      const result = mergeTasks(base ? baseScope : null, localScope, remoteScope);
      merged = result.tasks;
      conflicts.push(...result.conflicts);
    } else {
      merged = localScope;
    }

    // 写回前再读一次本地，避免同步期间用户的修改被覆盖。
    const local2 = await db.tasks.toArray();
    const scope2 = computeScope(local2, remote?.tasks ?? [], base?.tasks ?? [], config);
    const localScope2 = local2.filter(r => scope2.ids.has(r.id));
    if (fingerprintTasks(localScope2) !== fingerprintTasks(localScope)) {
      if (attempt < 2) continue;
    }

    await writeScopedLocal(merged, localScope2);

    if (mode === 'pull') {
      if (remote) await saveSyncBase(remoteScope);
      return finish(mode, statsVsLocal(merged, localScope2), conflicts, false, false);
    }

    if (!remote && merged.length === 0) {
      return finish(mode, zeroStats(), [], false, true);
    }

    const outside = (remote?.tasks ?? []).filter(r => !scope.ids.has(r.id));
    const fileTasks = [...outside, ...merged].sort((a, b) => a.id.localeCompare(b.id));
    if (remote && fingerprintTasks(fileTasks) === fingerprintTasks(remote.tasks)) {
      await saveSyncBase(remoteScope);
      return finish(mode, statsVsLocal(merged, localScope2), conflicts, false, false);
    }
    try {
      await putFile(config, fileTasks, remote?.lastCommitId ?? null, commitMessage(fileTasks.length));
    } catch (error) {
      if (isConcurrencyError(error) && attempt < 2) {
        concurrency = error as SyncError;
        continue;
      }
      throw error;
    }
    await saveSyncBase(merged);
    return finish(mode, statsVsLocal(merged, localScope2), conflicts, true, false);
  }
  throw concurrency ?? new SyncError('sync.err.concurrent');
}

/* ------------------------------ 团队台账备份 ------------------------------ */

export interface TeamLedgerSyncSnapshot {
  records: TaskRecord[];
  taskTypes: TaskTypeOption[];
}

function teamOwnerName(users: readonly UserSummary[], id: number): string {
  const hit = users.find(u => u.id === id);
  if (!hit) return `用户#${id}`;
  return hit.status === 'deleted' ? `${hit.name}（已删除）` : hit.name;
}

/** 团队任务 DTO 映射为任务记录格式（负责人转为用户名，不含 Token 等敏感信息）。 */
export function mapTeamTasksToRecords(
  tasks: readonly TeamTaskDto[],
  users: readonly UserSummary[],
): TaskRecord[] {
  return tasks.map(task => ({
    id: task.id,
    parentId: task.parentId,
    taskType: taskTypeCode(task.taskType) || (task.taskType ?? '').trim(),
    taskId: task.code,
    name: task.name,
    owner: teamOwnerName(users, task.ownerId),
    coOwner: task.coOwners ?? '',
    status: task.status as TaskStatus,
    plannedDate: task.plannedDate,
    actualDate: task.actualDate,
    workload: task.workload,
    progress: task.progress ?? '',
    riskNext: task.riskNext ?? '',
    deliverable: task.deliverable ?? '',
    taskTag: task.taskTag ?? '',
    lastUpdated: task.updatedAt ? task.updatedAt.slice(0, 10) : null,
    history: '',
  }));
}

/** 读取当前用户团队缓存快照（任务映射记录 + 全局任务类型），供备份推送与范围预览使用。 */
export async function getTeamLedgerSyncSnapshot(): Promise<TeamLedgerSyncSnapshot> {
  const teamDb = getTeamDb();
  const tasks = await teamDb.teamTasks.toArray();
  const userRow = await teamDb.kv.get('users');
  const typeRow = await teamDb.kv.get('taskTypes');
  const users = Array.isArray(userRow?.value) ? (userRow.value as UserSummary[]) : [];
  const rawTypes = Array.isArray(typeRow?.value) ? (typeRow.value as TaskTypeSummary[]) : [];
  const taskTypes = rawTypes
    .map(item => ({ code: String(item.code ?? '').trim().toUpperCase(), name: String(item.name ?? '').trim() }))
    .filter(item => /^[A-Z]{1,4}$/.test(item.code) && item.name)
    .sort((a, b) => a.code.localeCompare(b.code));
  return { records: mapTeamTasksToRecords(tasks, users), taskTypes };
}

function teamBackupMessage(count: number): string {
  return `chore(sync): 团队台账备份（${count} 条） ${stamp()}`;
}

/** 团队台账单向推送备份：读取团队缓存映射后写入独立 GitLab 文件，不拉取、不改本地缓存。 */
export async function pushTeamBackup(config: SyncConfig): Promise<SyncOutcome> {
  assertSync(config);
  return withLock(async () => {
    const ledger: SyncLedger = 'team';
    const state = getSyncState(ledger);
    state.lastAttemptAt = new Date().toISOString();
    state.lastErrorKey = null;
    state.lastErrorDetail = null;
    saveSyncState(state, ledger);
    try {
      return await runTeamPush(config);
    } catch (error) {
      throw recordFailure(error, ledger);
    }
  });
}

async function runTeamPush(config: SyncConfig): Promise<SyncOutcome> {
  const active = getActiveUserId();
  if (active === null || active === LOCAL_USER_ID) throw new SyncError('sync.err.teamLogin');
  let concurrency: SyncError | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const remote = await readRemote(config);
    let snapshot: TeamLedgerSyncSnapshot;
    try {
      snapshot = await getTeamLedgerSyncSnapshot();
    } catch {
      throw new SyncError('sync.err.teamLogin');
    }
    const scope = computeScope(snapshot.records, remote?.tasks ?? [], [], config);
    const localScope = snapshot.records.filter(r => scope.ids.has(r.id));
    // 团队缓存为空时（未登录、登录后尚未同步或正在全量刷新）不推送空备份，避免清空远端历史备份。
    if (localScope.length === 0) {
      return finish('sync', zeroStats(), [], false, true, 'team');
    }
    const outside = (remote?.tasks ?? []).filter(r => !scope.ids.has(r.id));
    const fileTasks = [...outside, ...localScope].sort((a, b) => a.id.localeCompare(b.id));
    if (remote && fingerprintTasks(fileTasks) === fingerprintTasks(remote.tasks)) {
      return finish('sync', zeroStats(), [], false, true, 'team');
    }
    try {
      await putFile(config, fileTasks, remote?.lastCommitId ?? null, teamBackupMessage(fileTasks.length), {
        types: snapshot.taskTypes,
        ledger: 'team',
      });
    } catch (error) {
      if (isConcurrencyError(error) && attempt < 2) {
        concurrency = error as SyncError;
        continue;
      }
      throw error;
    }
    return finish('sync', statsVsLocal(fileTasks, remote?.tasks ?? []), [], true, false, 'team');
  }
  throw concurrency ?? new SyncError('sync.err.concurrent');
}

export async function initializeSyncRemote(config: SyncConfig): Promise<SyncOutcome> {
  assertSync(config);
  return withLock(async () => {
    try {
      const remote = await readRemote(config);
      if (!remote) throw new SyncError('sync.err.noFile');
      if (remote.taskTypes.length) mergeCustomTaskTypes(remote.taskTypes);
      const local = await db.tasks.toArray();
      const base = await getSyncBase();
      const scope = computeScope(local, remote.tasks, base?.tasks ?? [], config);
      const localScope = local.filter(r => scope.ids.has(r.id));
      const remoteScope = remote.tasks.filter(r => scope.ids.has(r.id));
      await db.transaction('rw', db.tasks, db.sync, async () => {
        const keep = new Set(remoteScope.map(r => r.id));
        const remove = localScope.filter(r => !keep.has(r.id)).map(r => r.id);
        if (remove.length) await db.tasks.bulkDelete(remove);
        if (remoteScope.length) await db.tasks.bulkPut(remoteScope.slice());
        await db.sync.put({ key: BASE_KEY, tasks: remoteScope, syncedAt: new Date().toISOString() });
      });
      return finish('sync', statsVsLocal(remoteScope, localScope), [], false, false);
    } catch (error) {
      throw recordFailure(error);
    }
  });
}

export async function initializeSyncMerge(config: SyncConfig): Promise<SyncOutcome> {
  return syncNow(config, 'sync', { firstMode: 'merge' });
}

/* ------------------------------- 历史与回滚 ------------------------------- */

export async function listHistory(config: SyncConfig): Promise<SyncHistoryEntry[]> {
  assertConnection(config);
  const params = new URLSearchParams({
    path: config.filePath.trim(),
    ref_name: config.branch.trim(),
    per_page: '30',
  });
  const response = await request(
    config,
    `/projects/${projectPath(config)}/repository/commits?${params.toString()}`,
  );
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

export async function fetchVersion(
  config: SyncConfig,
  commitId: string,
): Promise<{ tasks: TaskRecord[]; createdAt: string; taskCount: number }> {
  assertConnection(config);
  const { tasks, text } = await readRemoteAt(config, commitId);
  let createdAt = '';
  try {
    const data = JSON.parse(text) as { createdAt?: unknown };
    if (data && !Array.isArray(data) && typeof data.createdAt === 'string') createdAt = data.createdAt;
  } catch {
    /* 解析失败时仅缺少元信息 */
  }
  return { tasks, createdAt, taskCount: tasks.length };
}

export async function restoreVersion(config: SyncConfig, commitId: string): Promise<SyncOutcome> {
  assertSync(config);
  return withLock(async () => {
    try {
      let concurrency: SyncError | null = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        const current = await readRemote(config);
        if (!current) throw new SyncError('sync.err.noFile');
        const target = await readRemoteAt(config, commitId);
        if (target.taskTypes.length) mergeCustomTaskTypes(target.taskTypes);
        const local = await db.tasks.toArray();
        const base = await getSyncBase();
        const currentScope = computeScope(local, current.tasks, base?.tasks ?? [], config);
        const targetScope = computeScope(target.tasks, [], [], config);
        const targetTasks = target.tasks.filter(r => targetScope.ids.has(r.id));
        const localScope = local.filter(r => currentScope.ids.has(r.id));
        const outside = current.tasks.filter(r => !currentScope.ids.has(r.id));
        const fileTasks = [...outside, ...targetTasks].sort((a, b) => a.id.localeCompare(b.id));
        const sameContent = fingerprintTasks(fileTasks) === fingerprintTasks(current.tasks);
        if (!sameContent) {
          try {
            await putFile(config, fileTasks, current.lastCommitId, restoreMessage(commitId.slice(0, 8)));
          } catch (error) {
            if (isConcurrencyError(error) && attempt < 2) {
              concurrency = error as SyncError;
              continue;
            }
            throw error;
          }
        }
        await writeScopedLocal(targetTasks, localScope);
        await saveSyncBase(targetTasks);
        return finish('restore', statsVsLocal(targetTasks, localScope), [], !sameContent, false);
      }
      throw concurrency ?? new SyncError('sync.err.concurrent');
    } catch (error) {
      throw recordFailure(error);
    }
  });
}

/* -------------------------------- 共享类型 -------------------------------- */

export async function listSharedTypes(config: SyncConfig): Promise<SharedTypeInfo[]> {
  assertConnection(config);
  const remote = await readRemote(config);
  if (!remote) return [];
  const local = await db.tasks.toArray();
  const options = allTaskTypes(local);
  for (const remoteType of remote.taskTypes) {
    const hit = options.find(o => o.code === remoteType.code);
    if (hit) hit.name = remoteType.name;
    else options.push(remoteType);
  }
  const view = new Map(remote.tasks.map(r => [r.id, r]));
  const children = new Map<string, string[]>();
  for (const record of view.values()) {
    if (!record.parentId || !view.has(record.parentId)) continue;
    const arr = children.get(record.parentId) ?? [];
    arr.push(record.id);
    children.set(record.parentId, arr);
  }
  const groups = new Map<string, { roots: number; tasks: number }>();
  for (const record of view.values()) {
    if (record.parentId && view.has(record.parentId)) continue;
    const code = taskTypeCode(record.taskType) || 'SP';
    const group = groups.get(code) ?? { roots: 0, tasks: 0 };
    group.roots++;
    const stack = [record.id];
    const seen = new Set<string>();
    while (stack.length) {
      const id = stack.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      group.tasks++;
      for (const child of children.get(id) ?? []) stack.push(child);
    }
    groups.set(code, group);
  }
  return [...groups.entries()]
    .map(([code, group]) => ({
      code,
      name: taskTypeLabel(code, options),
      rootCount: group.roots,
      taskCount: group.tasks,
    }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
}

export async function cleanupTypes(
  config: SyncConfig,
  codes: readonly string[],
): Promise<CleanupResult & SyncOutcome> {
  assertConnection(config);
  const selected = [...new Set(codes.map(c => taskTypeCode(c)).filter(Boolean))];
  if (!selected.length) throw new SyncError('sync.err.scope');
  return withLock(async () => {
    try {
      const cleanupConfig: SyncConfig = { ...config, scopeAll: false, scopeTypes: selected };
      let pushed = false;
      let remoteRoots = 0;
      let remoteTasks = 0;
      let lastError: SyncError | null = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        const remote = await readRemote(config);
        if (!remote) throw new SyncError('sync.err.noFile');
        const remoteScope = computeScope(remote.tasks, [], [], cleanupConfig);
        remoteRoots = remoteScope.roots.length;
        remoteTasks = remoteScope.ids.size;
        const fileTasks = remote.tasks.filter(r => !remoteScope.ids.has(r.id));
        if (fingerprintTasks(fileTasks) === fingerprintTasks(remote.tasks)) break;
        try {
          await putFile(config, fileTasks, remote.lastCommitId, cleanupMessage(selected));
          pushed = true;
          break;
        } catch (error) {
          if (isConcurrencyError(error) && attempt < 2) {
            lastError = error as SyncError;
            continue;
          }
          throw error;
        }
      }
      if (!pushed && lastError) throw lastError;

      const local = await db.tasks.toArray();
      const localScope = computeScope(local, [], [], cleanupConfig);
      const base = await getSyncBase();
      await db.transaction('rw', db.tasks, db.sync, async () => {
        const ids = [...localScope.ids];
        if (ids.length) await db.tasks.bulkDelete(ids);
        if (base) {
          const remain = base.tasks.filter(r => !localScope.ids.has(r.id));
          await db.sync.put({ ...base, tasks: remain, syncedAt: new Date().toISOString() });
        }
      });
      const stats: MergeStats = {
        added: 0,
        updated: 0,
        deleted: localScope.ids.size,
        conflicts: 0,
      };
      const outcome = finish('cleanup', stats, [], pushed, false);
      return {
        roots: remoteRoots,
        tasks: remoteTasks,
        localDeleted: localScope.ids.size,
        ...outcome,
      };
    } catch (error) {
      throw recordFailure(error);
    }
  });
}

/* -------------------------------- 调度器 -------------------------------- */

export function getNextSyncTime(config: SyncConfig, state: SyncState): string | null {
  if (!config.intervalHours) return null;
  if (!state.lastAttemptAt) return null;
  const last = Date.parse(state.lastAttemptAt);
  if (!Number.isFinite(last)) return null;
  return new Date(last + config.intervalHours * 3_600_000).toISOString();
}

function isDue(config: SyncConfig, state: SyncState): boolean {
  if (!config.intervalHours) return false;
  if (!state.lastAttemptAt) return true;
  const last = Date.parse(state.lastAttemptAt);
  if (!Number.isFinite(last)) return true;
  return Date.now() - last >= config.intervalHours * 3_600_000;
}

let scheduler: ReturnType<typeof setInterval> | null = null;

async function autoTick(): Promise<void> {
  for (const ledger of getEnabledSyncLedgers()) {
    const config = getSyncConfig(ledger);
    if (!config.intervalHours) continue;
    if (validateSyncConfig(config).length) continue;
    const state = getSyncState(ledger);
    if (state.needsInitialChoice) continue;
    if (running || !isDue(config, state)) continue;
    if (ledger === 'team') {
      const active = getActiveUserId();
      if (active === null || active === LOCAL_USER_ID) continue;
    }
    try {
      if (ledger === 'team') await pushTeamBackup(config);
      else await syncNow(config, 'sync');
      log('info', 'sync', `auto sync completed (${ledger})`);
    } catch (error) {
      log('warn', 'sync', `auto sync failed (${ledger})`, error instanceof SyncError ? { key: error.key, detail: error.detail } : errorText(error));
    }
  }
}

/** 安装自动同步定时器；返回清理函数。DSH 运行期间才生效。 */
export function startSyncScheduler(): () => void {
  if (scheduler) return () => {};
  void autoTick();
  scheduler = setInterval(() => {
    void autoTick();
  }, CHECK_INTERVAL_MS);
  return () => {
    if (scheduler) clearInterval(scheduler);
    scheduler = null;
  };
}
