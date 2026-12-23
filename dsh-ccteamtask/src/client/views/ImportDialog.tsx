import React, { useMemo, useState } from 'react';
import {
  analyzeImport, FIELD_ORDER, guessMapping, linkImportAnalysis, parseFileToGrid,
  type FieldKey, type FieldMapping, type ImportAnalysis, type ImportRowResult,
  type LinkedImportAnalysis, type SourceGrid,
} from '../import';
import type { Translate } from '../i18n';
import { TASK_STATUSES, type TaskRecord } from '../types';

type Step = 1 | 2 | 3 | 4;

const STEP_KEYS: Array<[Step, string]> = [
  [1, 'import.step1'],
  [2, 'import.step2'],
  [3, 'import.step3'],
  [4, 'import.step4'],
];

/** 步骤三预览展示的字段（含全部持久化字段）。 */
const PREVIEW_FIELDS: FieldKey[] = [...FIELD_ORDER];

/** 步骤四确认导入时展示的关键列。 */
const SELECT_FIELDS: FieldKey[] = ['name', 'status', 'plannedDate', 'actualDate', 'workload', 'taskTag', 'owner', 'coOwner'];

/** 步骤三预览表格支持排序的字段。 */
type PreviewSortField = 'taskId' | 'owner' | 'plannedDate';
type PreviewSort = { field: PreviewSortField; dir: 'asc' | 'desc' };

const SORTABLE_FIELDS: readonly FieldKey[] = ['taskId', 'owner', 'plannedDate'];

/** 预览行比较器：空值始终排在最后，相同值按原行序。 */
function comparePreviewRows(a: ImportRowResult, b: ImportRowResult, sort: PreviewSort | null): number {
  if (sort) {
    const va = a.cells[sort.field] ?? '';
    const vb = b.cells[sort.field] ?? '';
    if (va !== vb) {
      if (!va) return 1;
      if (!vb) return -1;
      const cmp = sort.field === 'plannedDate'
        ? (va < vb ? -1 : 1)
        : va.localeCompare(vb, undefined, { numeric: true });
      return sort.dir === 'asc' ? cmp : -cmp;
    }
  }
  return a.rowIndex - b.rowIndex;
}

interface PreviewTreeRow {
  row: ImportRowResult;
  depth: number;
  hasChildren: boolean;
}

/** 按批内父子关系展开树状预览行（已折叠节点不展开子行），同级按当前排序。 */
function buildPreviewTreeRows(
  rows: ImportRowResult[],
  parentOf: Map<number, number>,
  childrenOf: Map<number, number[]>,
  collapsed: Set<number>,
  sort: PreviewSort | null,
): PreviewTreeRow[] {
  const byIndex = new Map(rows.map(r => [r.rowIndex, r]));
  const visited = new Set<number>();
  const result: PreviewTreeRow[] = [];
  const visit = (index: number, depth: number, visible: boolean) => {
    if (visited.has(index)) return;
    const row = byIndex.get(index);
    if (!row) return;
    visited.add(index);
    const kids = (childrenOf.get(index) ?? []).filter(k => byIndex.has(k));
    if (visible) result.push({ row, depth, hasChildren: kids.length > 0 });
    const childVisible = visible && !collapsed.has(index);
    const ordered = [...kids].sort((a, b) => comparePreviewRows(byIndex.get(a) as ImportRowResult, byIndex.get(b) as ImportRowResult, sort));
    for (const child of ordered) visit(child, depth + 1, childVisible);
  };
  const roots = rows.filter(r => !parentOf.has(r.rowIndex)).sort((a, b) => comparePreviewRows(a, b, sort));
  for (const root of roots) visit(root.rowIndex, 0, true);
  // 兜底展示批内环等无根节点，避免行在预览中丢失。
  for (const row of [...rows].sort((a, b) => comparePreviewRows(a, b, sort))) {
    if (!visited.has(row.rowIndex)) visit(row.rowIndex, 0, true);
  }
  return result;
}

export type ImportAnalyzer = (
  sourceRows: Record<string, unknown>[],
  mapping: FieldMapping,
  existing: readonly TaskRecord[],
  now: string,
) => ImportAnalysis;

interface Props {
  t: Translate;
  existing: readonly TaskRecord[];
  onClose: () => void;
  onImport: (records: TaskRecord[]) => Promise<void> | void;
  /** 自定义行校验（如团队台账）；缺省使用个人台账 analyzeImport。 */
  analyzer?: ImportAnalyzer;
}

function fmtCell(f: FieldKey, v: string, t: Translate): string {
  if (!v) return '';
  if (f === 'status' && (TASK_STATUSES as string[]).includes(v)) return t(`status.${v}`);
  return v;
}

export function ImportDialog(props: Props) {
  const { t, existing, onClose, onImport, analyzer = analyzeImport } = props;

  const [step, setStep] = useState<Step>(1);
  const [file, setFile] = useState<File | null>(null);
  const [hasHeader, setHasHeader] = useState(true);
  const [busy, setBusy] = useState(false);
  const [grid, setGrid] = useState<SourceGrid | null>(null);
  const [mapping, setMapping] = useState<FieldMapping | null>(null);
  const [analysis, setAnalysis] = useState<ImportAnalysis | null>(null);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [previewSort, setPreviewSort] = useState<PreviewSort | null>(null);
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const fileRef = React.useRef<HTMLInputElement | null>(null);

  const now = useMemo(() => stampNow(), []);
  const linked = useMemo<LinkedImportAnalysis | null>(
    () => (analysis ? linkImportAnalysis(analysis) : null),
    [analysis],
  );
  const parentOf = useMemo(() => linked?.parentOf ?? new Map<number, number>(), [linked]);
  const childrenOf = useMemo(() => {
    const map = new Map<number, number[]>();
    for (const [child, parent] of parentOf) {
      const list = map.get(parent) ?? [];
      list.push(child);
      map.set(parent, list);
    }
    return map;
  }, [parentOf]);
  const rowByIndex = useMemo(
    () => new Map((linked?.rows ?? []).map(r => [r.rowIndex, r])),
    [linked],
  );

  const pickFile = () => fileRef.current?.click();

  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setFile(f);
    setGrid(null);
    setMapping(null);
    setAnalysis(null);
    setChecked(new Set());
    setCollapsed(new Set());
    setNotice(null);
  };

  const translateError = (msg: string) => (msg.startsWith('import.') ? t(msg) : msg);

  const runParse = async (sheetName?: string | null) => {
    if (!file) return;
    setBusy(true);
    setNotice(null);
    try {
      const g = await parseFileToGrid(file, { sheetName, hasHeader });
      if (!g.rows.length) {
        setNotice({ text: t('import.noRows'), error: true });
        return;
      }
      setGrid(g);
      setMapping(guessMapping(g.headers));
      setAnalysis(null);
      setChecked(new Set());
      setStep(2);
    } catch (err) {
      setNotice({ text: t('import.readFailed', { message: translateError(String((err as Error)?.message ?? err)) }), error: true });
    } finally {
      setBusy(false);
    }
  };

  const runCheck = () => {
    if (!grid || !mapping) return;
    const a = analyzer(grid.rows, mapping, existing, now);
    const linkedA = linkImportAnalysis(a);
    setAnalysis(a);
    setChecked(new Set(linkedA.rows.filter(r => r.record).map(r => r.rowIndex)));
    setCollapsed(new Set());
    setNotice(null);
  };

  // 用户修改文件后再次点击「预览检查」：重新读取文件并复算，列结构不变时沿用已设映射。
  const recheck = async () => {
    if (!file) return;
    setBusy(true);
    setNotice(null);
    try {
      const g = await parseFileToGrid(file, { sheetName: grid?.sheetName ?? null, hasHeader });
      const sameHeaders = !!grid && g.headers.length === grid.headers.length
        && g.headers.every((h, i) => h === grid.headers[i]);
      const nextMapping = sameHeaders && mapping ? mapping : guessMapping(g.headers);
      const a = analyzer(g.rows, nextMapping, existing, now);
      const linkedA = linkImportAnalysis(a);
      setGrid(g);
      setMapping(nextMapping);
      setAnalysis(a);
      setChecked(new Set(linkedA.rows.filter(r => r.record).map(r => r.rowIndex)));
      setCollapsed(new Set());
    } catch (err) {
      setNotice({ text: t('import.readFailed', { message: translateError(String((err as Error)?.message ?? err)) }), error: true });
    } finally {
      setBusy(false);
    }
  };

  const setMap = (f: FieldKey, value: string) => {
    setMapping(m => (m ? { ...m, [f]: value || null } : m));
    setAnalysis(null);
  };

  const doCommit = async () => {
    if (!linked || !grid || !mapping) return;
    const selectedSource = grid.rows.filter((_, idx) => checked.has(idx));
    if (!selectedSource.length) return;
    // 仅对勾选子集重新校验/生成 ID：父级未选、批内引用或权限变化都在此兜底拦截。
    const subset = analyzer(selectedSource, mapping, existing, now);
    if (subset.invalidCount > 0) {
      setNotice({ text: t('import.subsetInvalid', { invalid: String(subset.invalidCount) }), error: true });
      return;
    }
    const toImport = subset.rows.filter(r => r.record).map(r => r.record as TaskRecord);
    if (!toImport.length) return;
    setBusy(true);
    try {
      await onImport(toImport);
      onClose();
    } catch (err) {
      setNotice({ text: t('import.failed', { message: String((err as Error)?.message ?? err) }), error: true });
      setBusy(false);
    }
  };

  // ---------- 渲染 ----------

  const validRows = linked ? linked.rows.filter(r => r.record) : [];
  const selectedRows = linked
    ? linked.rows.filter(r => r.record && checked.has(r.rowIndex))
    : [];
  const allChecked = validRows.length > 0 && validRows.every(r => checked.has(r.rowIndex));

  const toggleRow = (idx: number, on: boolean) => setChecked(prev => {
    const n = new Set(prev);
    const stack = [idx];
    const seen = new Set<number>();
    while (stack.length) {
      const cur = stack.pop() as number;
      if (seen.has(cur)) continue;
      seen.add(cur);
      if (on) {
        const row = rowByIndex.get(cur);
        if (!row?.record) continue;
        n.add(cur);
        const p = parentOf.get(cur);
        if (p !== undefined) stack.push(p);
        // 折叠状态下勾选父任务时，连同其下所有子任务一并勾选。
        if (collapsed.has(cur)) {
          for (const child of childrenOf.get(cur) ?? []) stack.push(child);
        }
      } else {
        n.delete(cur);
        for (const child of childrenOf.get(cur) ?? []) stack.push(child);
      }
    }
    return n;
  });

  const toggleAll = (on: boolean) => setChecked(on ? new Set(validRows.map(r => r.rowIndex)) : new Set());

  const cyclePreviewSort = (field: PreviewSortField) => setPreviewSort(prev => {
    if (prev?.field !== field) return { field, dir: 'asc' };
    return prev.dir === 'asc' ? { field, dir: 'desc' } : null;
  });

  const toggleCollapsed = (idx: number) => setCollapsed(prev => {
    const n = new Set(prev);
    if (n.has(idx)) n.delete(idx); else n.add(idx);
    return n;
  });

  const stepsBar = React.createElement('div', { className: 'tl-import-steps' },
    STEP_KEYS.map(([n, key]) => React.createElement('span', {
      key: key,
      className: 'tl-import-step'
        + (n === step ? ' tl-import-step--active' : '')
        + (n < step ? ' tl-import-step--done' : ''),
    },
      React.createElement('b', null, String(n)), t(key))));

  const body = renderBody();
  const foot = renderFoot();

  function renderBody() {
    if (step === 1) {
      return React.createElement('div', { className: 'tl-modal-body' },
        React.createElement('div', { className: 'tl-field' },
          React.createElement('label', null, t('import.selectFile')),
          React.createElement('div', { style: { display: 'flex', gap: 8, alignItems: 'center' } },
            React.createElement('button', { className: 'tl-btn', onClick: pickFile }, t('import.selectFile')),
            React.createElement('span', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, file ? file.name : t('import.chooseFileHint'))),
          React.createElement('input', { ref: fileRef, type: 'file', accept: '.xlsx,.xls,.xlsm,.csv,.json', style: { display: 'none' }, onChange: onFile })),
        React.createElement('label', { style: { fontSize: 12, display: 'inline-flex', gap: 6, alignItems: 'center', marginBottom: 12 } },
          React.createElement('input', { type: 'checkbox', className: 'tl-checkbox', checked: hasHeader, onChange: e => setHasHeader(e.target.checked) }),
          t('import.firstRowHeader')),
        React.createElement('div', { className: 'tl-hint' }, t('import.chooseFileHint')),
      );
    }

    if (step === 2 && grid && mapping) {
      return React.createElement('div', { className: 'tl-modal-body' },
        grid.sheets.length > 1 && React.createElement('div', { className: 'tl-field' },
          React.createElement('label', null, t('import.sheet')),
          React.createElement('select', { className: 'tl-select', value: grid.sheetName, onChange: e => { void runParse(e.target.value); } },
            grid.sheets.map(s => React.createElement('option', { key: s, value: s }, s)))),
        React.createElement('div', { className: 'tl-hint', style: { padding: '0 0 8px' } }, t('import.mappingHint')),
        React.createElement('div', { className: 'tl-import-map' },
          PREVIEW_FIELDS.map(f => React.createElement('div', { key: f, className: 'tl-import-map-row' },
            React.createElement('span', { className: 'tl-import-map-label' }, t(`columns.${f}`)),
            React.createElement('select', {
              className: 'tl-select',
              value: mapping[f] ?? '',
              onChange: e => setMap(f, e.target.value),
            },
              React.createElement('option', { value: '' }, t('import.unmapped')),
              grid.headers.map(h => React.createElement('option', { key: h, value: h }, h)))))),
      );
    }

    if (step === 3 && linked) {
      return React.createElement('div', { className: 'tl-modal-body' },
        React.createElement('div', { className: 'tl-import-summary' },
          React.createElement('span', null, t('import.validCount', { valid: String(linked.validCount), total: String(linked.rows.length) })),
          linked.invalidCount > 0 && React.createElement('span', { style: { color: 'var(--dsw-alias-state-error-primary)' } },
            t('import.invalidCount', { invalid: String(linked.invalidCount) })),
          React.createElement('span', { style: { color: 'var(--dsw-alias-label-secondary)' } },
            t('import.selectedCount', { count: String(checked.size) }))),
        React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 8, padding: '0 0 8px' } },
          React.createElement('div', { className: 'tl-hint', style: { padding: 0 } }, t('import.selectToImport')),
          React.createElement('div', { className: 'tl-grow' }),
          React.createElement('button', {
            type: 'button', className: 'tl-btn', disabled: childrenOf.size === 0,
            onClick: () => setCollapsed(new Set(childrenOf.keys())),
          }, t('actions.collapseAll')),
          React.createElement('button', {
            type: 'button', className: 'tl-btn', disabled: childrenOf.size === 0,
            onClick: () => setCollapsed(new Set()),
          }, t('actions.expandAll'))),
        renderPreviewTable(linked),
      );
    }

    if (step === 4 && linked) {
      return React.createElement('div', { className: 'tl-modal-body' },
        React.createElement('div', { className: 'tl-import-summary' },
          React.createElement('span', null, t('import.validCount', { valid: String(linked.validCount), total: String(linked.rows.length) })),
          React.createElement('span', { style: { color: 'var(--dsw-alias-label-secondary)' } },
            t('import.selectedCount', { count: String(checked.size) }))),
        React.createElement('div', { className: 'tl-hint', style: { padding: '0 0 8px' } }, t('import.selectedRowsHint')),
        renderSelectTable(selectedRows),
      );
    }

    return React.createElement('div', { className: 'tl-modal-body' });
  }

  function renderPreviewTable(a: LinkedImportAnalysis) {
    const treeRows = buildPreviewTreeRows(a.rows, parentOf, childrenOf, collapsed, previewSort);
    return (
      <div className="tl-import-table-wrap">
        <table className="tl-import-table">
          <thead>
            <tr>
              <th className="--sticky" style={{ left: 0, minWidth: 220 }}>
                <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    className="tl-checkbox"
                    disabled={a.validCount === 0}
                    checked={allChecked}
                    onChange={e => toggleAll(e.target.checked)}
                  />
                  {t('import.checkResult')}
                </label>
              </th>
              <th>{t('import.rowNo')}</th>
              {PREVIEW_FIELDS.map(f => {
                const sortable = SORTABLE_FIELDS.includes(f);
                const dir = previewSort && previewSort.field === f ? previewSort.dir : null;
                return (
                  <th key={f}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      {t(`columns.${f}`)}
                      {sortable && (
                        <button
                          type="button"
                          className={'tl-sort-btn' + (dir ? ' tl-sort-btn--active' : '')}
                          title={t('import.sortCycle', { field: t(`columns.${f}`) })}
                          onClick={() => cyclePreviewSort(f as PreviewSortField)}
                        >
                          {dir === 'asc' ? '▲' : dir === 'desc' ? '▼' : '⇅'}
                        </button>
                      )}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {treeRows.map(({ row: r, depth, hasChildren }) => {
              const ok = !!r.record;
              return (
                <tr key={r.rowIndex} className={ok ? '' : 'tl-import-row--error'}>
                  <td className="--sticky tl-check-result" style={{ left: 0 }}>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      {ok && (
                        <input
                          type="checkbox"
                          className="tl-checkbox"
                          checked={checked.has(r.rowIndex)}
                          onChange={e => toggleRow(r.rowIndex, e.target.checked)}
                        />
                      )}
                      <span>{r.issues.length ? r.issues.map(i => t(i.messageKey, i.params)).join('；') : '✓'}</span>
                    </div>
                  </td>
                  <td>{String(r.rowIndex + 1)}</td>
                  {PREVIEW_FIELDS.map(f => (
                    f === 'name' ? (
                      <td key={f} title={r.cells[f]}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', paddingLeft: depth * 12 }}>
                          {hasChildren ? (
                            <span
                              className="tl-expand"
                              onClick={() => toggleCollapsed(r.rowIndex)}
                            >
                              {collapsed.has(r.rowIndex) ? '▸' : '▾'}
                            </span>
                          ) : (
                            <span className="tl-expand" style={{ visibility: 'hidden' }}>▸</span>
                          )}
                          {fmtCell(f, r.cells[f], t)}
                        </span>
                      </td>
                    ) : (
                      <td key={f} title={r.cells[f]}>{fmtCell(f, r.cells[f], t)}</td>
                    )
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  function renderSelectTable(rows: ImportRowResult[]) {
    return (
      <div className="tl-import-table-wrap">
        <table className="tl-import-table">
          <thead>
            <tr>
              <th>{t('import.rowNo')}</th>
              {SELECT_FIELDS.map(f => <th key={f}>{t(`columns.${f}`)}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.rowIndex}>
                <td>{String(r.rowIndex + 1)}</td>
                {SELECT_FIELDS.map(f => <td key={f} title={r.cells[f]}>{fmtCell(f, r.cells[f], t)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  function renderFoot() {
    const cancel = React.createElement('button', { className: 'tl-btn', onClick: onClose }, t('common.cancel'));
    if (step === 1) {
      return React.createElement('div', { className: 'tl-modal-foot' },
        cancel,
        React.createElement('button', { className: 'tl-btn tl-btn--primary', disabled: !file || busy, onClick: () => { void runParse(); } }, t('import.next')));
    }
    if (step === 2) {
      return React.createElement('div', { className: 'tl-modal-foot' },
        cancel,
        React.createElement('button', { className: 'tl-btn', onClick: () => setStep(1) }, t('import.back')),
        React.createElement('button', { className: 'tl-btn tl-btn--primary', disabled: busy, onClick: () => { runCheck(); setStep(3); } }, t('import.check')));
    }
    if (step === 3) {
      return React.createElement('div', { className: 'tl-modal-foot' },
        cancel,
        React.createElement('button', { className: 'tl-btn', onClick: () => setStep(2) }, t('import.back')),
        React.createElement('button', { className: 'tl-btn', disabled: busy, onClick: () => { void recheck(); } }, t('import.recheck')),
        React.createElement('button', {
          className: 'tl-btn tl-btn--primary', disabled: !linked || checked.size === 0 || busy,
          onClick: () => setStep(4),
        }, t('import.nextSelected', { count: String(checked.size) })));
    }
    return React.createElement('div', { className: 'tl-modal-foot' },
      cancel,
      React.createElement('button', { className: 'tl-btn', onClick: () => setStep(3) }, t('import.back')),
      React.createElement('button', {
        className: 'tl-btn tl-btn--primary', disabled: checked.size === 0 || busy,
        onClick: () => { void doCommit(); },
      }, t('import.importSelected', { count: String(checked.size) })));
  }

  return React.createElement(
    'div', { className: 'tl-modal-overlay', onClick: e => { if (e.target === e.currentTarget && !busy) onClose(); } },
    React.createElement('div', { className: 'tl-modal' },
      React.createElement('div', { className: 'tl-modal-head' },
        React.createElement('div', { style: { fontWeight: 600, fontSize: 14 } }, t('import.title')),
        React.createElement('div', { className: 'tl-grow' }),
        stepsBar,
        React.createElement('div', { style: { width: 12 } }),
        React.createElement('button', {
          className: 'tl-btn', onClick: onClose,
          title: t('common.close'), 'aria-label': t('common.close'),
        }, '×'),
      ),
      notice && React.createElement('div', {
        className: 'tl-notice' + (notice.error ? ' tl-notice--error' : ''),
        style: { margin: '10px 18px 0' }, onClick: () => setNotice(null),
      }, notice.text),
      body,
      foot,
    ),
  );
}

function stampNow(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
