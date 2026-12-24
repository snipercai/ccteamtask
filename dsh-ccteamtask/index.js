/**
 * Host half of dsh-ccteamtask.
 * 为客户端提供 $DSH_HOME/storages/dsh-ccteamtask/ 下的 JSON 文件存储路由，
 * 取代浏览器 IndexedDB / localStorage 持久化。
 */
import { promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export const id = 'dsh-ccteamtask';

const STORAGE_ROUTE = '/api/dsh-ccteamtask/storage';
const PLUGIN_STORAGE_DIR = 'dsh-ccteamtask';
const DB_KINDS = new Set(['personal', 'team-cache']);

let kvCache = null;
let kvLoading = null;
let writeChain = Promise.resolve();

function expandHome(value) {
  if (value === '~') return homedir();
  if (value.startsWith('~/') || value.startsWith('~\\')) return join(homedir(), value.slice(2));
  return value;
}

function resolveDshHome() {
  const configured = typeof process.env.DSH_HOME === 'string' ? process.env.DSH_HOME.trim() : '';
  return expandHome(configured || join(homedir(), '.dsh'));
}

function storageRoot() {
  return join(resolveDshHome(), 'storages', PLUGIN_STORAGE_DIR);
}

function kvFile() {
  return join(storageRoot(), 'kv.json');
}

function userDbFile(userId, kind) {
  return join(storageRoot(), 'users', `u${userId}`, `${kind}.json`);
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function jsonResponse(value) {
  return Response.json({ ok: true, value }, { headers: { 'cache-control': 'no-store' } });
}

function errorResponse(status, code, message) {
  return Response.json(
    { ok: false, error: { code, message } },
    { status, headers: { 'cache-control': 'no-store' } },
  );
}

function enqueueWrite(task) {
  const next = writeChain.then(task, task);
  writeChain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

async function atomicWriteJson(file, value) {
  await fs.mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    await fs.writeFile(tmp, JSON.stringify(value, null, 2), 'utf8');
    await fs.rename(tmp, file);
  } catch (error) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw error;
  }
}

async function loadKv() {
  if (kvCache !== null) return kvCache;
  if (kvLoading === null) {
    kvLoading = (async () => {
      try {
        const raw = await fs.readFile(kvFile(), 'utf8');
        const parsed = JSON.parse(raw);
        kvCache = isPlainObject(parsed) ? parsed : {};
      } catch (error) {
        if (error && error.code !== 'ENOENT') {
          console.warn(`[dsh-ccteamtask] failed to read kv.json: ${error.message}`);
        }
        kvCache = {};
      }
      return kvCache;
    })();
  }
  return kvLoading;
}

async function handleInit() {
  const kv = await loadKv();
  return jsonResponse({ kv: { ...kv } });
}

async function handleKvSet(body) {
  const { key, value } = body;
  if (typeof key !== 'string' || key.length === 0 || typeof value !== 'string') {
    return errorResponse(400, 'bad-request', 'kvSet requires string key and value');
  }
  await loadKv();
  await enqueueWrite(async () => {
    kvCache[key] = value;
    await atomicWriteJson(kvFile(), kvCache);
  });
  return jsonResponse(null);
}

async function handleKvRemove(body) {
  const { key } = body;
  if (typeof key !== 'string' || key.length === 0) {
    return errorResponse(400, 'bad-request', 'kvRemove requires string key');
  }
  await loadKv();
  await enqueueWrite(async () => {
    if (!Object.prototype.hasOwnProperty.call(kvCache, key)) return;
    delete kvCache[key];
    await atomicWriteJson(kvFile(), kvCache);
  });
  return jsonResponse(null);
}

function parseDbTarget(body) {
  const userId = body.userId;
  const kind = body.kind;
  if (!Number.isSafeInteger(userId) || userId < 0) {
    return { error: errorResponse(400, 'bad-request', 'invalid userId') };
  }
  if (typeof kind !== 'string' || !DB_KINDS.has(kind)) {
    return { error: errorResponse(400, 'bad-request', 'invalid db kind') };
  }
  return { userId, kind };
}

async function handleDbLoad(body) {
  const target = parseDbTarget(body);
  if (target.error) return target.error;
  await writeChain;
  const file = userDbFile(target.userId, target.kind);
  try {
    const raw = await fs.readFile(file, 'utf8');
    return jsonResponse(JSON.parse(raw));
  } catch (error) {
    if (error && error.code === 'ENOENT') return jsonResponse(null);
    throw error;
  }
}

async function handleDbSave(body) {
  const target = parseDbTarget(body);
  if (target.error) return target.error;
  const file = userDbFile(target.userId, target.kind);
  await enqueueWrite(() => atomicWriteJson(file, body.data));
  return jsonResponse(null);
}

async function handleStorageRequest(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(400, 'bad-request', 'body is not JSON');
  }
  if (!isPlainObject(body) || typeof body.op !== 'string') {
    return errorResponse(400, 'bad-request', 'missing op');
  }
  try {
    switch (body.op) {
      case 'init':
        return await handleInit();
      case 'kvSet':
        return await handleKvSet(body);
      case 'kvRemove':
        return await handleKvRemove(body);
      case 'dbLoad':
        return await handleDbLoad(body);
      case 'dbSave':
        return await handleDbSave(body);
      default:
        return errorResponse(400, 'bad-request', `unknown op: ${body.op}`);
    }
  } catch (error) {
    console.error(`[dsh-ccteamtask] storage request failed: ${error instanceof Error ? error.message : String(error)}`);
    return errorResponse(500, 'storage-failed', 'storage operation failed');
  }
}

export function apply(ctx) {
  // 客户端创建台账会话工作区时要求目录已存在，这里提前创建 ~/.dsh/ccteamtask。
  fs.mkdir(join(resolveDshHome(), 'ccteamtask'), { recursive: true }).catch(error => {
    console.warn(`[dsh-ccteamtask] failed to prepare ledger workspace: ${error instanceof Error ? error.message : String(error)}`);
  });
  ctx.inject(['connection'], scope => {
    const connection = typeof scope.get === 'function' ? scope.get('connection') : scope.connection;
    const register = connection?.fetch?.register;
    if (typeof register !== 'function') return;
    scope.effect(
      () =>
        register({
          path: STORAGE_ROUTE,
          methods: ['POST'],
          requestBody: 'buffered',
          fetch: handleStorageRequest,
        }),
      'dsh-ccteamtask: storage route',
    );
  });
}
