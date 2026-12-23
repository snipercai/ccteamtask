import * as XLSX from 'xlsx';
import { nameTooLong, validateTask, yyyyMMdd, type ValidationIssue } from './compute';
import { taskTypeCode, TASK_TYPE_PRESETS, type TaskRecord, type TaskStatus } from './types';

export type ImportFormat = 'json' | 'csv' | 'excel';
export type FieldKey = keyof TaskRecord;

/** 16 个持久化字段顺序（导入导出共用）。 */
export const FIELD_ORDER: readonly FieldKey[] = [
  'id', 'parentId', 'taskType', 'taskId', 'name', 'owner', 'coOwner', 'status',
  'plannedDate', 'actualDate', 'workload', 'progress', 'riskNext',
  'deliverable', 'taskTag', 'lastUpdated',
];

/** 可参与映射的字段（即全部持久化字段）。 */
export const MAPPABLE_FIELDS: readonly FieldKey[] = FIELD_ORDER;

/** 字段 → 来源列键。null 表示未映射。 */
export type FieldMapping = Record<FieldKey, string | null>;

/** 解析后的二维数据（统一格式，供映射 / 预览 / 校验使用）。 */
export interface SourceGrid {
  sheetName: string;
  sheets: string[];
  headers: string[];
  rows: Record<string, unknown>[];
  hasHeader: boolean;
}

/** 单行校验结果。 */
export interface ImportRowResult {
  rowIndex: number;
  id: string;
  record: TaskRecord | null;
  cells: Record<FieldKey, string>;
  issues: ValidationIssue[];
}

export interface ImportAnalysis {
  rows: ImportRowResult[];
  validCount: number;
  invalidCount: number;
}

/** 带批内父子依赖关系的导入分析结果。 */
export interface LinkedImportAnalysis extends ImportAnalysis {
  /** 行索引 → 批内父行索引（仅当上级引用命中本批其他行）。 */
  parentOf: Map<number, number>;
}

/**
 * 为导入分析结果建立批内父子依赖：
 * - 上级引用命中本批行（按 id 或 taskId）时记录 parentOf；
 * - 批内存在上级环时，环上行标记为无效；
 * - 上级行无效时，下级行一并标记无效，避免只选子行导致悬空引用。
 */
export function linkImportAnalysis(analysis: ImportAnalysis): LinkedImportAnalysis {
  const rows = analysis.rows.map(r => ({ ...r, issues: [...r.issues] }));
  const byKey = new Map<string, number>();
  for (const row of rows) {
    if (row.id && !byKey.has(row.id)) byKey.set(row.id, row.rowIndex);
  }
  for (const row of rows) {
    const keys = [row.record?.taskId, row.cells?.taskId].filter(Boolean) as string[];
    for (const key of keys) if (!byKey.has(key)) byKey.set(key, row.rowIndex);
  }
  const parentOf = new Map<number, number>();
  for (const row of rows) {
    const pid = row.record?.parentId ?? (row.cells?.parentId || null);
    if (!pid) continue;
    const p = byKey.get(pid);
    if (p !== undefined && p !== row.rowIndex) parentOf.set(row.rowIndex, p);
  }

  const cycleRows = new Set<number>();
  for (const row of rows) {
    const seen = new Set<number>([row.rowIndex]);
    let p = parentOf.get(row.rowIndex);
    while (p !== undefined) {
      if (seen.has(p)) {
        for (const idx of seen) cycleRows.add(idx);
        break;
      }
      seen.add(p);
      p = parentOf.get(p);
    }
  }
  for (const row of rows) {
    if (cycleRows.has(row.rowIndex) && row.record) {
      row.record = null;
      row.issues.push({ id: row.id, field: 'parentId', messageKey: 'import.parentCycle' });
    }
  }

  const byIndex = new Map(rows.map(r => [r.rowIndex, r]));
  let changed = true;
  let guard = rows.length + 5;
  while (changed && guard-- > 0) {
    changed = false;
    for (const row of rows) {
      if (!row.record) continue;
      const p = parentOf.get(row.rowIndex);
      const parent = p !== undefined ? byIndex.get(p) : undefined;
      if (parent && !parent.record) {
        row.record = null;
        row.issues.push({ id: row.id, field: 'parentId', messageKey: 'import.parentRowInvalid' });
        changed = true;
      }
    }
  }

  const validCount = rows.filter(r => r.record).length;
  return { rows, validCount, invalidCount: rows.length - validCount, parentOf };
}

export function cleanStatus(raw: unknown): string {
  const s = String(raw ?? '').trim();
  // 状态清洗只拆枚举："已完成-延迟" → "已完成"；延期由系统重算。
  return s.split('-')[0].split('（')[0].split('(')[0].trim();
}

function excelSerialToDate(serial: number): string | null {
  // Excel 1900 日期系统：1899-12-30 起算，序列号 >= 60 时需修正 1900 闰年 bug。
  const ms = Math.round((serial - (serial >= 60 ? 1 : 0)) * 86400000);
  const d = new Date(Date.UTC(1899, 11, 30) + ms);
  if (Number.isNaN(d.getTime())) return null;
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${d.getUTCFullYear()}-${m}-${day}`;
}

export function cleanDate(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return null;
    const m = String(raw.getMonth() + 1).padStart(2, '0');
    const d = String(raw.getDate()).padStart(2, '0');
    return `${raw.getFullYear()}-${m}-${d}`;
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) return excelSerialToDate(raw);
  const s = String(raw).trim();
  if (!s) return null;
  // 兼容 Excel 常见日期串与 / . 分隔，可选带时间后缀。
  const m = /^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})(?:[ T].*)?$/.exec(s);
  if (m) return `${m[1]}-${String(Number(m[2])).padStart(2, '0')}-${String(Number(m[3])).padStart(2, '0')}`;
  return s;
}

export function cleanWorkload(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

export function cleanNullableString(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  return s || null;
}

export function cleanString(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  return String(raw).trim();
}

/** 状态：未映射或为空时默认「待启动」；否则清洗后交校验判断枚举合法性。 */
export function resolveStatus(raw: unknown): TaskStatus {
  const s = cleanStatus(raw);
  return (s ? s : '待启动') as TaskStatus;
}

/**
 * 任务类型：把导入值归一为编码。
 * - 已有编码（DS）→ 原样；
 * - 预置分类名称（数据安全）或「数据安全(DS)」→ 对应编码；
 * - 其他旧格式「名称(缩写)」→ 取缩写；无法识别则原样保留（交由校验报错）。
 */
export function resolveTaskType(raw: string): string {
  const v = raw.trim();
  if (!v) return '';
  if (/^[A-Z]{1,4}$/.test(v)) return v;
  const named = TASK_TYPE_PRESETS.find(p => p.name === v || `${p.name}（${p.code}）` === v || `${p.name}(${p.code})` === v);
  if (named) return named.code;
  const m = /^\s*(.+?)\s*[(（]([A-Z]{1,4})[)）]\s*$/.exec(v);
  return m ? m[2] : v;
}

// ---------- 解析 ----------

function columnLetter(index: number): string {
  let n = index;
  let s = '';
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

/** 把二维数组（首行可为表头）整理成统一 SourceGrid。 */
function buildGrid(aoa: unknown[][], sheetName: string, sheets: string[], hasHeader: boolean): SourceGrid {
  let maxCols = 0;
  for (const row of aoa) if (row.length > maxCols) maxCols = row.length;
  const headerRow = hasHeader && aoa.length > 0 ? aoa[0] : null;
  const dataStart = headerRow ? 1 : 0;

  const headers: string[] = [];
  const seenHeader = new Map<string, number>();
  for (let c = 0; c < maxCols; c++) {
    let h = headerRow ? String(headerRow[c] ?? '').trim() : '';
    if (!h) h = columnLetter(c);
    const n = seenHeader.get(h) ?? 0;
    seenHeader.set(h, n + 1);
    headers.push(n > 0 ? `${h}_${n + 1}` : h);
  }

  const rows: Record<string, unknown>[] = [];
  for (let r = dataStart; r < aoa.length; r++) {
    const rowData = aoa[r];
    const allEmpty = !rowData || rowData.every(v => v === null || v === undefined || String(v).trim() === '');
    if (allEmpty) continue;
    const obj: Record<string, unknown> = {};
    for (let c = 0; c < maxCols; c++) obj[headers[c]] = rowData?.[c] ?? null;
    rows.push(obj);
  }
  return { sheetName, sheets, headers, rows, hasHeader };
}

async function parseExcel(file: File, opts: { sheetName?: string | null; hasHeader: boolean }): Promise<SourceGrid> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });
  const sheets = wb.SheetNames;
  const sheetName = opts.sheetName && sheets.includes(opts.sheetName) ? opts.sheetName : sheets[0];
  const ws = wb.Sheets[sheetName];
  const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null, raw: true, blankrows: false }) as unknown[][];
  return buildGrid(aoa, sheetName, sheets, opts.hasHeader);
}

async function parseCsvFile(file: File, opts: { hasHeader: boolean }): Promise<SourceGrid> {
  const text = await file.text();
  const aoa = parseCsv(text) as unknown[][];
  return buildGrid(aoa, 'csv', ['csv'], opts.hasHeader);
}

async function parseJsonFile(file: File): Promise<SourceGrid> {
  const text = await file.text();
  const data = JSON.parse(text);
  if (!Array.isArray(data)) throw new Error('import.invalidJson');
  const keys: string[] = [];
  for (const obj of data) {
    if (obj && typeof obj === 'object') {
      for (const k of Object.keys(obj)) if (!keys.includes(k)) keys.push(k);
    }
  }
  const rows: Record<string, unknown>[] = data.map(obj => {
    const o: Record<string, unknown> = {};
    const src = obj && typeof obj === 'object' ? (obj as Record<string, unknown>) : {};
    for (const k of keys) o[k] = src[k] ?? null;
    return o;
  });
  return { sheetName: 'json', sheets: ['json'], headers: keys, rows, hasHeader: true };
}

/** 统一入口：按扩展名解析文件为 SourceGrid。 */
export async function parseFileToGrid(
  file: File,
  opts: { sheetName?: string | null; hasHeader: boolean },
): Promise<SourceGrid> {
  const name = file.name.toLowerCase();
  if (/\.xlsx?$/.test(name) || name.endsWith('.xlsm')) return parseExcel(file, opts);
  if (name.endsWith('.csv')) return parseCsvFile(file, opts);
  if (name.endsWith('.json')) return parseJsonFile(file);
  throw new Error('import.unsupportedFormat');
}

/** 极简 RFC4180 CSV 解析。 */
export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      row.push(field);
      out.push(row);
      row = [];
      field = '';
    } else if (c === '\r') {
      // 跳过
    } else {
      field += c;
    }
  }
  if (field.length || row.length) {
    row.push(field);
    out.push(row);
  }
  return out;
}

// ---------- 映射 ----------

const FIELD_ALIASES: Record<FieldKey, string[]> = {
  id: ['id'],
  parentId: ['parentid', 'parent id', '上级id', '父级id', '上级', '父任务', '父任务id', '上级任务'],
  taskType: ['tasktype', 'task type', '任务类型', '类型', 'type'],
  taskId: ['taskid', 'task id', '任务id', '任务编号', '展示id', '展示编号', '显示id', 'displayid', 'display id'],
  name: ['name', '名称', '任务名称', '任务', '标题', 'title', '任务名'],
  owner: ['owner', '负责人', '责任人', '主责', '主责人'],
  coOwner: ['coowner', 'co owner', '协办人', '协办', '协作者', '协作', '参与人'],
  status: ['status', '状态', '任务状态', '进度状态'],
  plannedDate: ['planneddate', 'planned', '计划完成', '计划日期', '计划完成日期', '计划', '预计完成', '预计完成日期'],
  actualDate: ['actualdate', 'actual', '实际完成', '实际日期', '实际完成日期', '实际', '完成日期'],
  workload: ['workload', '工作量', '工作量小时', '小时', '工时'],
  progress: ['progress', '进展', '进度'],
  riskNext: ['risknext', 'risk', '风险', '下一步', '风险下一步', '风险与下一步', '备注', 'remark', 'remarks', 'note', 'notes'],
  deliverable: ['deliverable', '交付物', '产出', '成果'],
  taskTag: ['tasktag', 'task tag', '任务标签', '标签', 'tag', '分类', '主标签', 'maintag', 'main tag'],
  lastUpdated: ['lastupdated', '最后更新', '最后更新时间', '最近更新', '最近更新时间'],
};

function normalize(s: string): string {
  return s.toLowerCase().replace(/[\s\-_/\\（）()【】[\]：:./]+/g, '');
}

/** 依据表头自动猜测映射：先精确匹配别名，再做包含式模糊匹配。 */
export function guessMapping(headers: string[]): FieldMapping {
  const mapping = {} as FieldMapping;
  for (const f of MAPPABLE_FIELDS) mapping[f] = null;
  const norm = headers.map(normalize);
  const used = new Set<number>();

  for (const f of MAPPABLE_FIELDS) {
    const aliases = FIELD_ALIASES[f].map(normalize);
    const idx = norm.findIndex((h, i) => !used.has(i) && h !== '' && aliases.includes(h));
    if (idx >= 0) {
      mapping[f] = headers[idx];
      used.add(idx);
    }
  }
  for (const f of MAPPABLE_FIELDS) {
    if (mapping[f]) continue;
    for (const alias of FIELD_ALIASES[f]) {
      const na = normalize(alias);
      if (na.length < 2) continue;
      const idx = norm.findIndex((h, i) => !used.has(i) && h !== '' && (h.includes(na) || na.includes(h)));
      if (idx >= 0) {
        mapping[f] = headers[idx];
        used.add(idx);
        break;
      }
    }
  }
  return mapping;
}

// ---------- 清洗 + 校验 ----------

function buildRecord(src: Record<string, unknown>, mapping: FieldMapping, id: string, now: string): TaskRecord {
  const get = (f: FieldKey): unknown => (mapping[f] ? src[mapping[f] as string] : undefined);
  return {
    id,
    taskId: cleanString(get('taskId')), // 空则由后处理自动生成
    parentId: cleanNullableString(get('parentId')),
    taskType: resolveTaskType(cleanString(get('taskType'))),
    name: String(get('name') ?? '').trim(),
    owner: String(get('owner') ?? '').trim(),
    coOwner: String(get('coOwner') ?? '').trim(),
    status: resolveStatus(get('status')),
    plannedDate: cleanDate(get('plannedDate')),
    actualDate: cleanDate(get('actualDate')),
    workload: cleanWorkload(get('workload')),
    progress: String(get('progress') ?? '').trim(),
    riskNext: String(get('riskNext') ?? '').trim(),
    deliverable: String(get('deliverable') ?? '').trim(),
    taskTag: cleanString(get('taskTag')),
    lastUpdated: cleanDate(get('lastUpdated')) ?? now.slice(0, 10),
  };
}

export function cellsFromRecord(rec: TaskRecord): Record<FieldKey, string> {
  const c = {} as Record<FieldKey, string>;
  for (const f of FIELD_ORDER) {
    const v = rec[f];
    c[f] = v === null || v === undefined ? '' : String(v);
  }
  return c;
}

/** 日期戳：从 now（YYYY-MM-DD HH:mm）取 YYYYMMDD。 */
function dateStamp(now: string): string {
  const d = now.replace(/\D/g, '').slice(0, 8);
  return /^\d{8}$/.test(d) ? d : yyyyMMdd(new Date());
}

/**
 * 后处理：为空的任务 ID 自动生成（根：任务类型缩写-NN；子：父任务 ID-NN），
 * 避免与已有及批内显式任务 ID 撞号。按层迭代，处理父级先于子级。
 */
function assignTaskIds(records: TaskRecord[], existing: readonly TaskRecord[]): void {
  const used = new Set<string>(existing.map(r => r.taskId).filter(Boolean));
  for (const r of records) if (r.taskId) used.add(r.taskId);
  const findRecord = (rid: string): TaskRecord | undefined =>
    existing.find(x => x.id === rid) ?? records.find(x => x.id === rid);
  const remaining = records.filter(r => !r.taskId);
  let guard = remaining.length * 2 + 1;
  while (remaining.length && guard-- > 0) {
    let progressed = false;
    for (let i = 0; i < remaining.length; i++) {
      const r = remaining[i];
      const parent = r.parentId ? findRecord(r.parentId) : undefined;
      if (r.parentId && parent && !parent.taskId) continue; // 等父级先分配
      const abbr = taskTypeCode(r.taskType) || 'X';
      const base = r.parentId && parent && parent.taskId ? parent.taskId : abbr;
      let idx = 1;
      while (used.has(`${base}-${String(idx).padStart(2, '0')}`)) idx++;
      r.taskId = `${base}-${String(idx).padStart(2, '0')}`;
      used.add(r.taskId);
      remaining.splice(i, 1);
      i--;
      progressed = true;
    }
    if (!progressed) break; // 环引用
  }
  for (const r of remaining) {
    const abbr = taskTypeCode(r.taskType) || 'X';
    let idx = 1;
    while (used.has(`${abbr}-${String(idx).padStart(2, '0')}`)) idx++;
    r.taskId = `${abbr}-${String(idx).padStart(2, '0')}`;
    used.add(r.taskId);
  }
}

/**
 * 阶段一：纯内存清洗 + 逐行校验，不碰个人库。
 * id 未映射/为空时自动生成 T-YYYYMMDD-NNN；重复 id 标记为错误行；跨行引用上级任务按「已有 + 本批」判定。
 */
export function analyzeImport(
  sourceRows: Record<string, unknown>[],
  mapping: FieldMapping,
  existing: readonly TaskRecord[],
  now: string,
): ImportAnalysis {
  const existingIds = new Set(existing.map(r => r.id));
  const date = dateStamp(now);
  const prefix = `T-${date}-`;
  const resolvedIds: string[] = [];
  const dupIdx = new Set<number>();

  // 第一遍：收集所有显式原始 id 统一预留，避免生成的 id 与文件内后续显式 id 撞号。
  const reserved = new Set<string>(existingIds);
  const rawIds: (string | null)[] = [];
  for (let i = 0; i < sourceRows.length; i++) {
    const rawId = mapping.id ? cleanNullableString(sourceRows[i][mapping.id]) : null;
    rawIds[i] = rawId;
    if (rawId) reserved.add(rawId);
  }
  let nextSeq = 1;
  for (const id of reserved) {
    if (id.startsWith(prefix)) {
      const m = /^T-\d{8}-(\d+)$/.exec(id);
      if (m) nextSeq = Math.max(nextSeq, Number(m[1]) + 1);
    }
  }

  // 第二遍：判重（已有 + 批内首现之后），空 id 生成唯一 T-YYYYMMDD-NNN（跳过已预留）。
  const seenRaw = new Set<string>(existingIds);
  for (let i = 0; i < sourceRows.length; i++) {
    const rawId = rawIds[i];
    if (!rawId) {
      let id = '';
      do { id = `${prefix}${String(nextSeq++).padStart(3, '0')}`; } while (reserved.has(id));
      reserved.add(id);
      resolvedIds[i] = id;
    } else if (seenRaw.has(rawId)) {
      dupIdx.add(i);
      resolvedIds[i] = rawId;
    } else {
      seenRaw.add(rawId);
      resolvedIds[i] = rawId;
    }
  }

  const records: TaskRecord[] = [];
  const allRecords: TaskRecord[] = [...existing];
  for (let i = 0; i < sourceRows.length; i++) {
    const rec = buildRecord(sourceRows[i], mapping, resolvedIds[i], now);
    records[i] = rec;
    if (!dupIdx.has(i)) allRecords.push(rec);
  }

  // 后处理：为空的任务 ID 自动生成（records 与 allRecords 共享同一对象引用）。
  assignTaskIds(records, existing);

  const rows: ImportRowResult[] = [];
  let validCount = 0;
  for (let i = 0; i < sourceRows.length; i++) {
    const id = resolvedIds[i];
    const issues: ValidationIssue[] = [];
    if (dupIdx.has(i)) issues.push({ id, field: 'id', messageKey: 'validation.duplicateId', params: { value: id } });
    issues.push(...validateTask(records[i], allRecords, { forId: id }));
    if (nameTooLong(records[i].name)) issues.push({ id, field: 'name', messageKey: 'validation.nameTooLong' });
    const ok = issues.length === 0;
    if (ok) validCount++;
    rows.push({ rowIndex: i, id, record: ok ? records[i] : null, cells: cellsFromRecord(records[i]), issues });
  }

  return { rows, validCount, invalidCount: sourceRows.length - validCount };
}

/**
 * 阶段二：事务内 bulkAdd，不捕获 BulkError，任何冲突整批回滚。
 */
export async function commitImport(table: { bulkAdd: (items: TaskRecord[]) => Promise<unknown> }, rows: TaskRecord[]): Promise<number> {
  await table.bulkAdd(rows);
  return rows.length;
}
