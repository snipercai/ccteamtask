import { useCallback, useState } from 'react';
import { ApiRequestError } from '../api';
import { getTeamDb, type TeamTaskDto } from '../db';
import type { Translate } from '../i18n';
import { applyTaskResponse, patchTeamTask, type TaskPatchPayload } from '../teamStore';
import type { ColumnId, TaskDerived } from '../types';
import type { CompleteDialogState } from '../views/CompleteTaskDialog';

/** 团队任务行：复用个人 TaskDerived 字段模型，附带原始服务端 DTO 用于写操作。 */
export interface TeamEditableRow extends TaskDerived {
  teamTask: TeamTaskDto;
}

/** 表格字段 → PATCH /tasks/:id 白名单字段。 */
const FIELD_API: Partial<Record<ColumnId, keyof Omit<TaskPatchPayload, 'base_rev'>>> = {
  taskType: 'task_type',
  taskId: 'code',
  name: 'name',
  coOwner: 'co_owners',
  status: 'status',
  plannedDate: 'planned_date',
  actualDate: 'actual_date',
  workload: 'workload',
  progress: 'progress',
  riskNext: 'risk_next',
  deliverable: 'deliverable',
  taskTag: 'task_tag',
};

interface Options {
  t: Translate;
  online: boolean;
  setNotice: (notice: { text: string; error?: boolean } | null) => void;
}

/** 团队任务行内编辑与完成弹窗：权限由调用方判断，写操作统一走服务端 API 并处理 409。 */
export function useTeamTaskEdit(opts: Options) {
  const { t, online, setNotice } = opts;
  const [completeDialog, setCompleteDialog] = useState<CompleteDialogState | null>(null);

  const patchCell = useCallback(async (row: TeamEditableRow, field: ColumnId, raw: string) => {
    if (!online) {
      setNotice({ text: t('team.offlineWrite'), error: true });
      return;
    }
    const apiField = FIELD_API[field];
    if (!apiField) return;
    let value: string | number | null = raw;
    if (field === 'name') {
      const trimmed = raw.trim();
      if (!trimmed) {
        setNotice({ text: t('validation.nameRequired'), error: true });
        return;
      }
      if (Array.from(trimmed).length > 200) {
        setNotice({ text: t('team.validation.nameTooLong'), error: true });
        return;
      }
      value = trimmed;
    } else if (field === 'taskId') {
      const trimmed = raw.trim();
      if (!trimmed) {
        setNotice({ text: t('validation.taskIdRequired'), error: true });
        return;
      }
      if (Array.from(trimmed).length > 100) {
        setNotice({ text: t('team.drawer.fieldTooLong', { field: t('columns.taskId'), max: '100' }), error: true });
        return;
      }
      value = trimmed;
    } else if (field === 'workload') {
      if (raw === '') value = null;
      else {
        const n = Number(raw);
        if (!Number.isFinite(n) || n < 0) {
          setNotice({ text: t('team.validation.badWorkload'), error: true });
          return;
        }
        value = n;
      }
    } else if (field === 'plannedDate' || field === 'actualDate') {
      value = raw === '' ? null : raw;
    } else if (field === 'taskType' || field === 'taskTag' || field === 'coOwner') {
      value = raw.trim() === '' ? null : raw;
    }
    setNotice(null);
    const latest = (await getTeamDb().teamTasks.get(row.teamTask.id)) ?? row.teamTask;
    try {
      const payload = { base_rev: latest.rev, [apiField]: value } as TaskPatchPayload;
      await patchTeamTask(latest.id, payload);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 409 && err.payload?.task) {
        await applyTaskResponse(err.payload.task as TeamTaskDto);
        setNotice({ text: t('team.conflictRetry'), error: true });
      } else if (err instanceof ApiRequestError && err.status !== 401) {
        setNotice({ text: err.message, error: true });
      } else if (!(err instanceof ApiRequestError)) {
        setNotice({ text: '保存失败', error: true });
      }
    }
  }, [online, t]);

  const openCompleteDialog = (row: TeamEditableRow) => {
    setCompleteDialog({
      id: row.id,
      actualDate: row.actualDate ?? '',
      workload: row.workload === null || row.workload === undefined ? '' : String(row.workload),
      isLeaf: row.isLeaf,
    });
  };

  const confirmComplete = async () => {
    if (!completeDialog) return;
    if (!online) {
      setCompleteDialog({ ...completeDialog, error: t('team.offlineWrite') });
      return;
    }
    const latest = await getTeamDb().teamTasks.get(Number(completeDialog.id));
    if (!latest) {
      setCompleteDialog(null);
      setNotice({ text: '任务不存在或已归档', error: true });
      return;
    }
    const actualDate = completeDialog.actualDate || null;
    if (!actualDate) {
      setCompleteDialog({ ...completeDialog, error: t('validation.completedNeedsActual') });
      return;
    }
    let workload: number | null = null;
    if (completeDialog.isLeaf) {
      if (completeDialog.workload === '') {
        setCompleteDialog({ ...completeDialog, error: t('validation.completedNeedsWorkload') });
        return;
      }
      workload = Number(completeDialog.workload);
      if (!Number.isFinite(workload) || workload < 0) {
        setCompleteDialog({ ...completeDialog, error: t('team.validation.badWorkload') });
        return;
      }
    }
    try {
      const payload: TaskPatchPayload = { base_rev: latest.rev, status: '已完成', actual_date: actualDate };
      if (completeDialog.isLeaf && workload !== null) payload.workload = workload;
      await patchTeamTask(latest.id, payload);
      setCompleteDialog(null);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 409 && err.payload?.task) {
        await applyTaskResponse(err.payload.task as TeamTaskDto);
        setCompleteDialog({ ...completeDialog, error: t('team.conflictRetry') });
      } else if (err instanceof ApiRequestError && err.status !== 401) {
        setCompleteDialog({ ...completeDialog, error: err.message });
      } else if (!(err instanceof ApiRequestError)) {
        setCompleteDialog({ ...completeDialog, error: '保存失败' });
      }
    }
  };

  return { patchCell, completeDialog, setCompleteDialog, openCompleteDialog, confirmComplete };
}
