/**
 * 任务台账日志器：内存环形缓冲 + 宿主 kv 持久化，捕获未处理异常与 console 输出，
 * 供「导出日志」按钮输出为 .log 文件排查白屏等问题。
 */
import { onStorageUserChange, scopedGetItem, scopedSetItem } from './userStorage';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogEntry {
  ts: string;
  level: LogLevel;
  tag: string;
  msg: string;
  meta?: string;
}

const STORAGE_KEY = 'dsh-task-ledger:logs';
const MAX_MEMORY = 2000;
const MAX_PERSIST = 500;

let buffer: LogEntry[] = [];
let installed = false;

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function nowTs(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} `
    + `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, '0')}`;
}

function replacer(_key: string, value: unknown): unknown {
  if (value instanceof Error) return { name: value.name, message: value.message, stack: value.stack };
  if (typeof value === 'function') return '[Function]';
  if (typeof value === 'bigint') return String(value);
  if (typeof value === 'symbol') return String(value);
  return value;
}

function stringifyMeta(meta: unknown): string | undefined {
  if (meta === undefined || meta === null) return undefined;
  try {
    if (typeof meta === 'string') return meta;
    return JSON.stringify(meta, replacer, 2);
  } catch {
    try {
      return String(meta);
    } catch {
      return undefined;
    }
  }
}

function persist(): void {
  scopedSetItem(STORAGE_KEY, JSON.stringify(buffer.slice(-MAX_PERSIST)));
}

/** 切换用户时清空内存缓冲并加载该用户命名空间下持久化的日志。 */
function loadPersisted(): void {
  buffer = [];
  try {
    const saved = scopedGetItem(STORAGE_KEY);
    if (!saved) return;
    const arr = JSON.parse(saved);
    if (Array.isArray(arr)) {
      buffer = arr.filter((e): e is LogEntry => !!e && typeof e.ts === 'string' && typeof e.msg === 'string');
    }
  } catch {
    // 忽略恢复失败。
  }
}

function append(level: LogLevel, tag: string, msg: string, meta?: unknown): void {
  const entry: LogEntry = { ts: nowTs(), level, tag, msg, meta: stringifyMeta(meta) };
  buffer.push(entry);
  if (buffer.length > MAX_MEMORY) buffer = buffer.slice(-MAX_MEMORY);
  persist();
}

/** 主动记录一条日志（也可不 install 直接调用）。 */
export function log(level: LogLevel, tag: string, msg: string, meta?: unknown): void {
  append(level, tag, msg, meta);
}

/**
 * 安装全局捕获：window error / unhandledrejection / console.error / console.warn。
 * 幂等，应在插件 apply 入口最先调用。
 */
export function installLogger(): void {
  if (installed) return;
  installed = true;

  onStorageUserChange(userId => {
    if (userId === null) {
      buffer = [];
      return;
    }
    loadPersisted();
  });

  if (typeof window !== 'undefined') {
    window.addEventListener('error', (e: ErrorEvent) => {
      const meta = e.error && (e.error.stack || e.error.message)
        ? { name: e.error.name, message: e.error.message, stack: e.error.stack }
        : undefined;
      append('error', 'window.onerror', `${e.message} @ ${e.filename ?? ''}:${e.lineno ?? ''}:${e.colno ?? ''}`, meta);
    });

    window.addEventListener('unhandledrejection', (e: PromiseRejectionEvent) => {
      const reason = e.reason;
      append('error', 'unhandledrejection', stringifyMeta(reason) ?? String(reason));
    });
  }

  const origError = console.error.bind(console);
  const origWarn = console.warn.bind(console);
  console.error = (...args: unknown[]) => {
    append('error', 'console.error', args.map(a => stringifyMeta(a) ?? String(a)).join(' '));
    origError(...args);
  };
  console.warn = (...args: unknown[]) => {
    append('warn', 'console.warn', args.map(a => stringifyMeta(a) ?? String(a)).join(' '));
    origWarn(...args);
  };

  append('info', 'boot', 'task-ledger logger installed');
}

export function getLogEntries(): readonly LogEntry[] {
  return buffer;
}

export function exportLogText(): string {
  const header = `# dsh-task-ledger log\n# exported ${nowTs()}\n# entries: ${buffer.length}\n\n`;
  const lines = buffer.map(e => {
    const meta = e.meta ? '\n' + e.meta.split('\n').map(l => '    ' + l).join('\n') : '';
    return `[${e.ts}] [${e.level.toUpperCase()}] [${e.tag}] ${e.msg}${meta}`;
  });
  return header + lines.join('\n') + '\n';
}

export function clearLogs(): void {
  buffer = [];
  persist();
}

/** 将日志导出为 .log 文件下载。 */
export function downloadLog(): void {
  try {
    const text = exportLogText();
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const d = new Date();
    const name = `task-ledger-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`
      + `-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.log`;
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (err) {
    append('error', 'downloadLog', '导出日志失败', err);
  }
}
