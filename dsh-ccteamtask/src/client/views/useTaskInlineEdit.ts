import { useState } from 'react';
import { nameTooLong, validateTask } from '../compute';
import { db } from '../db';
import { tr } from '../i18n';
import { appendTaskHistory } from '../taskHistory';
import type { TaskDerived, TaskRecord } from '../types';
import type { CompleteDialogState } from './CompleteTaskDialog';

interface Options {
  records: readonly TaskRecord[];
  derived: readonly TaskDerived[];
  setNotice: (notice: { text: string; error?: boolean } | null) => void;
}

/** 台账与待办提醒共用的行内编辑写库逻辑：单字段即时校验并落库，状态改「已完成」先弹框补填。 */
export function useTaskInlineEdit(opts: Options) {
  const { records, derived, setNotice } = opts;
  const [completeDialog, setCompleteDialog] = useState<CompleteDialogState | null>(null);

  const patchCell = (id: string, field: keyof TaskDerived, raw: string) => {
    const record = records.find(r => r.id === id);
    if (!record) return;
    if (field === 'name' && nameTooLong(raw)) {
      setNotice({ text: tr('validation.nameTooLong'), error: true });
      return;
    }
    // 日期/数值空串转 null；文本字段保持空串，避免 null 在筛选/展示中崩溃。
    const isDate = field === 'plannedDate' || field === 'actualDate' || field === 'lastUpdated';
    const value: unknown = field === 'workload' ? (raw === '' ? null : Number(raw))
      : isDate ? (raw === '' ? null : raw)
      : raw;
    const next = { ...record, workload: derived.find(r => r.id === id)?.workload ?? record.workload, [field]: value } as TaskDerived;
    const problems = validateTask(next, records, { forId: id });
    if (problems.length) {
      setNotice({ text: tr('validation.editReverted') + ': ' + problems.map(p => tr(p.messageKey, p.params)).join('; '), error: true });
      return;
    }
    const history = appendTaskHistory(record.history, record, { [field]: value } as Partial<TaskRecord>);
    void db.tasks.update(id, { [field]: value, history } as Partial<TaskDerived>);
  };

  /** 状态改为已完成时弹出补充框：实际完成与工时沿用已有值作为默认值。 */
  const openCompleteDialog = (row: TaskDerived) => {
    setCompleteDialog({
      id: row.id,
      actualDate: row.actualDate ?? '',
      workload: row.workload === null || row.workload === undefined ? '' : String(row.workload),
      isLeaf: row.isLeaf,
    });
  };

  const confirmComplete = () => {
    if (!completeDialog) return;
    const record = records.find(r => r.id === completeDialog.id);
    if (!record) {
      setCompleteDialog(null);
      return;
    }
    const actualDate = completeDialog.actualDate || null;
    const workload = completeDialog.isLeaf
      ? (completeDialog.workload === '' ? null : Number(completeDialog.workload))
      : record.workload;
    const next = { ...record, status: '已完成', actualDate, workload } as TaskDerived;
    const problems = validateTask(next, records, { forId: record.id });
    if (problems.length) {
      setCompleteDialog({ ...completeDialog, error: problems.map(p => tr(p.messageKey, p.params)).join('; ') });
      return;
    }
    const changes: Partial<TaskRecord> = {
      status: '已完成' as const,
      actualDate,
      ...(completeDialog.isLeaf ? { workload } : {}),
    };
    void db.tasks.update(record.id, {
      ...changes,
      history: appendTaskHistory(record.history, record, changes),
    } as Partial<TaskDerived>);
    setCompleteDialog(null);
  };

  return { patchCell, completeDialog, setCompleteDialog, openCompleteDialog, confirmComplete };
}
