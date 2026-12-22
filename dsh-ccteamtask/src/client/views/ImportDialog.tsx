import React, { useMemo, useState } from 'react';
import {
  analyzeImport, FIELD_ORDER, guessMapping, parseFileToGrid,
  type FieldKey, type FieldMapping, type ImportAnalysis, type SourceGrid,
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

interface Props {
  t: Translate;
  existing: readonly TaskRecord[];
  onClose: () => void;
  onImport: (records: TaskRecord[]) => Promise<void> | void;
}

function fmtCell(f: FieldKey, v: string, t: Translate): string {
  if (!v) return '';
  if (f === 'status' && (TASK_STATUSES as string[]).includes(v)) return t(`status.${v}`);
  return v;
}

export function ImportDialog(props: Props) {
  const { t, existing, onClose, onImport } = props;

  const [step, setStep] = useState<Step>(1);
  const [file, setFile] = useState<File | null>(null);
  const [hasHeader, setHasHeader] = useState(true);
  const [busy, setBusy] = useState(false);
  const [grid, setGrid] = useState<SourceGrid | null>(null);
  const [mapping, setMapping] = useState<FieldMapping | null>(null);
  const [analysis, setAnalysis] = useState<ImportAnalysis | null>(null);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const fileRef = React.useRef<HTMLInputElement | null>(null);

  const now = useMemo(() => stampNow(), []);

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
    const a = analyzeImport(grid.rows, mapping, existing, now);
    setAnalysis(a);
    setChecked(new Set(a.rows.filter(r => r.record).map(r => r.rowIndex)));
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
      const a = analyzeImport(g.rows, nextMapping, existing, now);
      setGrid(g);
      setMapping(nextMapping);
      setAnalysis(a);
      setChecked(new Set(a.rows.filter(r => r.record).map(r => r.rowIndex)));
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
    if (!analysis) return;
    const toImport = analysis.rows.filter(r => r.record && checked.has(r.rowIndex)).map(r => r.record as TaskRecord);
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

  const validRows = analysis ? analysis.rows.filter(r => r.record) : [];
  const allChecked = validRows.length > 0 && validRows.every(r => checked.has(r.rowIndex));

  const toggleRow = (idx: number) => setChecked(prev => {
    const n = new Set(prev);
    if (n.has(idx)) n.delete(idx);
    else n.add(idx);
    return n;
  });

  const toggleAll = (on: boolean) => setChecked(on ? new Set(validRows.map(r => r.rowIndex)) : new Set());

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

    if (step === 3 && analysis) {
      return React.createElement('div', { className: 'tl-modal-body' },
        React.createElement('div', { className: 'tl-import-summary' },
          React.createElement('span', null, t('import.validCount', { valid: String(analysis.validCount), total: String(analysis.rows.length) })),
          analysis.invalidCount > 0 && React.createElement('span', { style: { color: 'var(--dsw-alias-state-error-primary)' } },
            t('import.invalidCount', { invalid: String(analysis.invalidCount) }))),
        renderPreviewTable(analysis),
      );
    }

    if (step === 4 && analysis) {
      return React.createElement('div', { className: 'tl-modal-body' },
        React.createElement('div', { className: 'tl-import-summary' },
          React.createElement('span', null, t('import.validCount', { valid: String(analysis.validCount), total: String(analysis.rows.length) })),
          React.createElement('span', { style: { color: 'var(--dsw-alias-label-secondary)' } }, t('import.selectToImport'))),
        renderSelectTable(analysis),
      );
    }

    return React.createElement('div', { className: 'tl-modal-body' });
  }

  function renderPreviewTable(a: ImportAnalysis) {
    return React.createElement('div', { className: 'tl-import-table-wrap' },
      React.createElement('table', { className: 'tl-import-table' },
        React.createElement('thead', null,
          React.createElement('tr', null,
            React.createElement('th', { className: '--sticky', style: { left: 0, minWidth: 220 } }, t('import.checkResult')),
            React.createElement('th', null, t('import.rowNo')),
            PREVIEW_FIELDS.map(f => React.createElement('th', { key: f }, t(`columns.${f}`))))),
        React.createElement('tbody', null,
          a.rows.map(r => React.createElement('tr', { key: r.rowIndex, className: r.record ? '' : 'tl-import-row--error' },
            React.createElement('td', { className: '--sticky tl-check-result', style: { left: 0 } },
              r.issues.length ? r.issues.map(i => t(i.messageKey, i.params)).join('；') : '✓'),
            React.createElement('td', null, String(r.rowIndex + 1)),
            PREVIEW_FIELDS.map(f => React.createElement('td', { key: f, title: r.cells[f] }, fmtCell(f, r.cells[f], t))))))));
  }

  function renderSelectTable(a: ImportAnalysis) {
    return React.createElement('div', { className: 'tl-import-table-wrap' },
      React.createElement('table', { className: 'tl-import-table' },
        React.createElement('thead', null,
          React.createElement('tr', null,
            React.createElement('th', { className: '--sticky', style: { left: 0, width: 44 } },
              React.createElement('input', {
                type: 'checkbox', className: 'tl-checkbox', checked: allChecked,
                onChange: e => toggleAll(e.target.checked),
              })),
            React.createElement('th', null, t('import.rowNo')),
            SELECT_FIELDS.map(f => React.createElement('th', { key: f }, t(`columns.${f}`))),
            React.createElement('th', null, t('import.checkResult')))),
        React.createElement('tbody', null,
          a.rows.map(r => {
            const ok = !!r.record;
            return React.createElement('tr', { key: r.rowIndex, className: ok ? '' : 'tl-import-row--error' },
              React.createElement('td', { className: '--sticky', style: { left: 0 } },
                React.createElement('input', {
                  type: 'checkbox', className: 'tl-checkbox', disabled: !ok,
                  checked: ok && checked.has(r.rowIndex),
                  onChange: () => toggleRow(r.rowIndex),
                })),
              React.createElement('td', null, String(r.rowIndex + 1)),
              SELECT_FIELDS.map(f => React.createElement('td', { key: f, title: r.cells[f] }, fmtCell(f, r.cells[f], t))),
              React.createElement('td', { className: 'tl-check-result' },
                ok ? '' : r.issues.map(i => t(i.messageKey, i.params)).join('；')));
          }))));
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
          className: 'tl-btn tl-btn--primary', disabled: !analysis || analysis.validCount === 0 || busy,
          onClick: () => setStep(4),
        }, t('import.confirm')));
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
