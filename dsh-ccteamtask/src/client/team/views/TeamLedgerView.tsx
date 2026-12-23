import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createColumnHelper, flexRender, getCoreRowModel, getExpandedRowModel, useReactTable } from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ApiRequestError } from '../../api';
import type { Identity } from '../../auth/tokenStore';
import { computeDelay, daysBetween } from '../../compute';
import { getTeamDb, type TeamTaskDto } from '../../db';
import { exportCsv, exportJson } from '../../export';
import { countValidConditions, evaluateFilter, loadFilter, saveFilter, type FilterGroup } from '../../filter';
import { useLiveQuery, useOptionsVersion, useToday } from '../../hooks';
import type { Translate } from '../../i18n';
import { log } from '../../logger';
import { allTaskTags, getTaskTypeOrder, orderTaskTypes, saveTaskTypeOrder } from '../../options';
import { useTablePrefs } from '../../store';
import {
  applyTaskResponse,
  archiveTeamTask,
  createTeamTaskType,
  deleteTeamTaskType,
  updateTeamTaskType,
  patchTeamTask,
  syncNow,
  type TaskPatchPayload,
  type TaskTypeSummary,
  type UserSummary,
} from '../../teamStore';
import {
  COLUMN_IDS,
  splitTaskTags,
  statusTone,
  taskTypeCode,
  TASK_STATUSES,
  type ColumnId,
  type TaskDerived,
  type TaskRecord,
  type TaskStatus,
  type TaskTypeOption,
} from '../../types';
import { CompleteTaskDialog, type CompleteDialogState } from '../../views/CompleteTaskDialog';
import { EditableCell, type EditableKind, type SelectOption } from '../../views/EditableCell';
import { FilterPanel } from '../../views/FilterPanel';
import { ImportDialog, type ImportAnalyzer } from '../../views/ImportDialog';
import { LogViewer } from '../../views/LogViewer';
import { PageSettingsModal } from '../../views/PageSettingsModal';
import { ResizeGuide, useResizeGuide } from '../../views/ResizeGuide';
import { TagSelect } from '../../views/TagSelect';
import { canCreateChildHint, canCreateRootHint, canManageTaskTypesHint, canModifyHint } from '../perm';
import { analyzeTeamImport, importTeamRecords } from '../teamImport';
import { TaskDrawer } from './TaskDrawer';

interface Props {
  t: Translate;
  identity: Identity;
  online: boolean;
}

/** 团队台账行：复用个人台账 TaskDerived 字段模型，附带原始服务端 DTO 用于写操作。 */
interface TeamLedgerRow extends TaskDerived {
  teamTask: TeamTaskDto;
}

const TEAM_FILTER_KEY = 'dsh-ccteamtask:team-filter';
const PLAIN_COLUMNS: ColumnId[] = ['taskId', 'name', 'owner', 'coOwner'];
const EDITABLE_FIELDS: ColumnId[] = [
  'taskType', 'taskId', 'name', 'coOwner', 'status', 'plannedDate', 'actualDate',
  'workload', 'progress', 'riskNext', 'deliverable', 'taskTag',
];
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

const columnHelper = createColumnHelper<TeamLedgerRow>();
const HEADER_CHROME_WIDTH = 23;
const SORT_ICON_WIDTH = 16;

function measureHeaderWidth(label: string): number {
  let textWidth = 0;
  try {
    const ctx = document.createElement('canvas').getContext('2d');
    if (ctx) {
      const family = getComputedStyle(document.body).fontFamily || 'sans-serif';
      ctx.font = `600 12px ${family}`;
      textWidth = ctx.measureText(label).width;
    }
  } catch {
    /* 测量失败时回退估算 */
  }
  if (!textWidth) textWidth = label.length * 12;
  return Math.ceil(textWidth) + HEADER_CHROME_WIDTH;
}

function ownerLabel(users: readonly UserSummary[], id: number): string {
  const hit = users.find(u => u.id === id);
  if (!hit) return `用户#${id}`;
  return hit.status === 'deleted' ? `${hit.name}（已删除）` : hit.name;
}

/** 将团队任务 DTO 映射为个人台账字段模型并计算派生字段（延期/叶子）。 */
function buildTeamRows(tasks: readonly TeamTaskDto[], users: readonly UserSummary[], today: string): TeamLedgerRow[] {
  const parentIds = new Set<string>();
  for (const task of tasks) {
    if (task.parentId != null) parentIds.add(String(task.parentId));
  }
  return tasks.map(task => {
    const base: TaskRecord = {
      id: String(task.id),
      parentId: task.parentId != null ? String(task.parentId) : null,
      taskType: taskTypeCode(task.taskType) || (task.taskType ?? '').trim(),
      taskId: task.code,
      name: task.name,
      owner: ownerLabel(users, task.ownerId),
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
    };
    const delay = computeDelay(base, today);
    return {
      ...base,
      isLeaf: !parentIds.has(String(task.id)),
      isDelayed: delay.isDelayed,
      delayDays: delay.delayDays,
      teamTask: task,
    };
  });
}

function formatTypeLabel(value: string, options: readonly TaskTypeOption[]): string {
  if (!value) return '';
  const code = taskTypeCode(value) || value;
  const hit = options.find(o => o.code === code);
  if (!hit) return value;
  return hit.name === hit.code ? hit.code : `${hit.name}（${hit.code}）`;
}

export function TeamLedgerView({ t, identity, online }: Props) {
  const today = useToday();
  const records = useLiveQuery(() => getTeamDb().teamTasks.toArray(), []) ?? [];
  const users =
    useLiveQuery(async () => {
      const row = await getTeamDb().kv.get('users');
      return (row?.value as UserSummary[]) ?? [];
    }, []) ?? [];
  const taskTypes =
    useLiveQuery(async () => {
      const row = await getTeamDb().kv.get('taskTypes');
      return (row?.value as TaskTypeSummary[]) ?? [];
    }, []) ?? [];

  const rows = useMemo(() => buildTeamRows(records, users, today), [records, users, today]);
  const idSet = useMemo(() => new Set(rows.map(r => r.id)), [rows]);
  const byId = useMemo(() => new Map(rows.map(r => [r.id, r])), [rows]);
  const optionsVersion = useOptionsVersion();

  const taskTypeOptions = useMemo<TaskTypeOption[]>(
    () => taskTypes.map(item => ({ code: item.code, name: item.name })),
    [taskTypes],
  );

  const tagOptions = useMemo(() => allTaskTags(rows), [rows, optionsVersion]);

  const headerMinSize = useMemo(() => {
    const map: Record<string, number> = { __select: 32 };
    for (const colId of COLUMN_IDS) {
      map[colId] = measureHeaderWidth(t(`columns.${colId}`)) + (colId === 'plannedDate' ? SORT_ICON_WIDTH : 0);
    }
    return map;
  }, [t]);

  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [drawer, setDrawer] = useState<{
    mode: 'create' | 'edit';
    parentId?: number | null;
    taskId?: number;
    presetTaskType?: string | null;
  } | null>(null);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [showPageSettings, setShowPageSettings] = useState(false);
  const [plannedSort, setPlannedSort] = useState<'none' | 'asc' | 'desc'>('none');
  const [typeOrder, setTypeOrder] = useState<string[]>(() => getTaskTypeOrder());
  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [completeDialog, setCompleteDialog] = useState<CompleteDialogState | null>(null);
  const { guide: resizeGuide, begin: beginResizeGuide } = useResizeGuide();
  const [showFilter, setShowFilter] = useState(false);
  const [filter, setFilter] = useState<FilterGroup>(() => loadFilter(TEAM_FILTER_KEY));
  const updateFilter = (next: FilterGroup) => {
    setFilter(next);
    saveFilter(next, TEAM_FILTER_KEY);
  };
  const validFilterCount = useMemo(() => countValidConditions(filter), [filter]);

  const orderedTypes = useMemo(() => orderTaskTypes(taskTypeOptions, typeOrder), [taskTypeOptions, typeOrder]);
  const typeRank = useMemo(() => {
    const rank = new Map<string, number>();
    orderedTypes.forEach((option, index) => rank.set(option.code, index));
    return rank;
  }, [orderedTypes]);
  const rankOf = useCallback((value: string) => {
    return typeRank.get(value) ?? typeRank.get(taskTypeCode(value)) ?? Number.MAX_SAFE_INTEGER;
  }, [typeRank]);
  const compareTasks = useCallback((a: TeamDerived, b: TeamDerived) => {
    const ra = rankOf(a.taskType);
    const rb = rankOf(b.taskType);
    if (ra !== rb) return ra - rb;
    return (a.taskId || '').localeCompare(b.taskId || '', undefined, { numeric: true });
  }, [rankOf]);
  const sortComparator = useCallback((a: TeamDerived, b: TeamDerived) => {
    if (plannedSort !== 'none') {
      const pa = a.plannedDate || '';
      const pb = b.plannedDate || '';
      if (pa !== pb) {
        if (!pa) return 1;
        if (!pb) return -1;
        const cmp = pa < pb ? -1 : 1;
        return plannedSort === 'asc' ? cmp : -cmp;
      }
    }
    return compareTasks(a, b);
  }, [plannedSort, compareTasks]);
  const moveType = (code: string, delta: number) => {
    const list = orderedTypes.map(option => option.code);
    const at = list.indexOf(code);
    const to = at + delta;
    if (at < 0 || to < 0 || to >= list.length) return;
    [list[at], list[to]] = [list[to], list[at]];
    saveTaskTypeOrder(list);
    setTypeOrder(list);
  };
  const resetTypeOrder = () => {
    saveTaskTypeOrder([]);
    setTypeOrder([]);
  };
  const addTaskType = async (option: TaskTypeOption) => {
    if (!online) throw new Error(t('team.offlineWrite'));
    try {
      await createTeamTaskType(option.code, option.name);
      log('info', 'team', `created task type ${option.code}`);
    } catch (err) {
      if (err instanceof ApiRequestError) {
        if (err.status !== 401) throw new Error(err.message);
        throw err;
      }
      throw new Error('保存失败');
    }
  };
  const updateTaskType = async (originalCode: string, option: TaskTypeOption) => {
    if (!online) throw new Error(t('team.offlineWrite'));
    try {
      const updated = await updateTeamTaskType(originalCode, { code: option.code, name: option.name });
      if (updated.code !== originalCode) {
        const stored = getTaskTypeOrder();
        if (stored.includes(originalCode)) {
          const nextOrder = stored.map(code => (code === originalCode ? updated.code : code));
          saveTaskTypeOrder(nextOrder);
          setTypeOrder(nextOrder);
        }
      }
      log('info', 'team', `updated task type ${originalCode}`);
    } catch (err) {
      if (err instanceof ApiRequestError) {
        if (err.status !== 401) throw new Error(err.message);
        throw err;
      }
      throw new Error('保存失败');
    }
  };
  const removeTaskType = async (code: string) => {
    if (!online) throw new Error(t('team.offlineWrite'));
    try {
      await deleteTeamTaskType(code);
      const stored = getTaskTypeOrder();
      if (stored.includes(code)) {
        const nextOrder = stored.filter(item => item !== code);
        saveTaskTypeOrder(nextOrder);
        setTypeOrder(nextOrder);
      }
      log('info', 'team', `deleted task type ${code}`);
    } catch (err) {
      if (err instanceof ApiRequestError) {
        if (err.status !== 401) throw new Error(err.message);
        throw err;
      }
      throw new Error('删除失败');
    }
  };

  const columnSizing = useTablePrefs(s => s.columnSizing);
  const columnVisibility = useTablePrefs(s => s.columnVisibility);
  const setColumnSizing = useTablePrefs(s => s.setColumnSizing);
  const setColumnVisibility = useTablePrefs(s => s.setColumnVisibility);
  const frozenCount = useTablePrefs(s => s.frozenCount);
  const setFrozenCount = useTablePrefs(s => s.setFrozenCount);
  const fontSize = useTablePrefs(s => s.fontSize);
  const rowHeight = useTablePrefs(s => s.rowHeight);
  const pageZoom = useTablePrefs(s => s.pageZoom);

  const childrenMap = useMemo(() => {
    const m = new Map<string, TeamLedgerRow[]>();
    for (const r of rows) {
      if (!r.parentId) continue;
      const list = m.get(r.parentId) ?? [];
      list.push(r);
      m.set(r.parentId, list);
    }
    for (const list of m.values()) list.sort(sortComparator);
    return m;
  }, [rows, sortComparator]);

  const quickHitSet = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q.length === 0) return null;
    const hits = new Set<string>();
    for (const r of rows) {
      const okText = (r.name ?? '').toLowerCase().includes(q)
        || (r.owner ?? '').toLowerCase().includes(q)
        || (r.coOwner ?? '').toLowerCase().includes(q)
        || (r.id ?? '').toLowerCase().includes(q)
        || (r.taskId ?? '').toLowerCase().includes(q)
        || (r.taskType ?? '').toLowerCase().includes(q)
        || (r.taskTag ?? '').toLowerCase().includes(q);
      if (okText) hits.add(r.id);
    }
    return hits;
  }, [rows, search]);

  const filterHits = useMemo(() => evaluateFilter(rows, filter, today), [rows, filter, today]);
  const hitSet = useMemo(() => {
    if (!quickHitSet && !filterHits) return null;
    if (!quickHitSet) return filterHits;
    if (!filterHits) return quickHitSet;
    const merged = new Set<string>();
    for (const id of quickHitSet) if (filterHits.has(id)) merged.add(id);
    return merged;
  }, [quickHitSet, filterHits]);

  const activeSelected = useMemo(() => {
    if (!hitSet) return selected;
    const next = new Set<string>();
    for (const id of selected) if (hitSet.has(id)) next.add(id);
    return next;
  }, [selected, hitSet]);

  const visibleIds = useMemo(() => {
    if (!hitSet) return null;
    const ids = new Set(hitSet);
    for (const r of rows) {
      if (!hitSet.has(r.id)) continue;
      let p = r.parentId;
      while (p && !ids.has(p)) {
        ids.add(p);
        p = byId.get(p)?.parentId ?? null;
      }
    }
    return ids;
  }, [hitSet, rows, byId]);

  const roots = useMemo(() => {
    return rows.filter(r => {
      if (visibleIds && !visibleIds.has(r.id)) return false;
      if (!r.parentId) return true;
      if (!idSet.has(r.parentId)) return true; // 悬空上级：作为根渲染并标红
      return visibleIds ? !visibleIds.has(r.parentId) : false;
    }).sort(sortComparator);
  }, [rows, visibleIds, idSet, sortComparator]);

  const filteredChildren = useMemo(() => {
    if (!visibleIds) return childrenMap;
    const m = new Map<string, TeamLedgerRow[]>();
    for (const [pid, list] of childrenMap) {
      const kept = list.filter(r => visibleIds.has(r.id));
      if (kept.length) m.set(pid, kept);
    }
    return m;
  }, [childrenMap, visibleIds]);

  const selectableSet = useMemo(() => {
    const set = new Set<string>();
    for (const r of rows) {
      if (canModifyHint(identity, r.teamTask, records)) set.add(r.id);
    }
    return set;
  }, [rows, identity, records]);

  const selectableIds = useMemo(() => {
    return rows.filter(r => {
      if (visibleIds && !visibleIds.has(r.id)) return false;
      if (hitSet && !hitSet.has(r.id)) return false;
      return selectableSet.has(r.id);
    }).map(r => r.id);
  }, [rows, visibleIds, hitSet, selectableSet]);

  const depthMap = useMemo(() => {
    const depths = new Map<string, number>();
    for (const r of rows) {
      let depth = 0;
      let cur = r.parentId;
      let guard = 0;
      while (cur && guard < 20) {
        const parent = byId.get(cur);
        if (!parent) break;
        depth++;
        cur = parent.parentId;
        guard++;
      }
      depths.set(r.id, depth);
    }
    return depths;
  }, [rows, byId]);

  const patchCell = useCallback(async (row: TeamLedgerRow, field: ColumnId, raw: string) => {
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

  const openCompleteDialog = (row: TeamLedgerRow) => {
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

  const doBatchArchive = async () => {
    if (!online) {
      setNotice({ text: t('team.offlineWrite'), error: true });
      return;
    }
    const targets = rows.filter(r => activeSelected.has(r.id) && canModifyHint(identity, r.teamTask, records));
    if (!targets.length) return;
    const targetIds = new Set(targets.map(r => r.id));
    const topTargets = targets.filter(r => {
      let cur = r.parentId;
      const seen = new Set<string>();
      while (cur && !seen.has(cur)) {
        seen.add(cur);
        if (targetIds.has(cur)) return false;
        cur = byId.get(cur)?.parentId ?? null;
      }
      return true;
    });
    if (!window.confirm(t('team.archiveConfirm', { count: String(topTargets.length) }))) return;
    setNotice(null);
    let done = 0;
    let failure = '';
    for (const row of topTargets) {
      const latest = await getTeamDb().teamTasks.get(row.teamTask.id);
      if (!latest) continue;
      try {
        await archiveTeamTask(latest.id, latest.rev);
        done++;
        log('info', 'team', `archived task ${latest.code}`);
      } catch (err) {
        if (err instanceof ApiRequestError && err.status === 409 && err.payload?.task) {
          await applyTaskResponse(err.payload.task as TeamTaskDto);
          failure = t('team.conflictRetry');
        } else if (err instanceof ApiRequestError && err.status !== 401) {
          failure = err.message;
        } else if (!(err instanceof ApiRequestError)) {
          failure = '归档失败';
        }
        break;
      }
    }
    setSelected(new Set());
    if (failure && done > 0) setNotice({ text: t('team.archivedPartial', { count: String(done), message: failure }), error: true });
    else if (failure) setNotice({ text: failure, error: true });
    else setNotice({ text: t('team.archived', { count: String(done) }) });
  };

  const refresh = async () => {
    setRefreshing(true);
    setNotice(null);
    try {
      await syncNow();
      setNotice({ text: t('team.synced') });
    } catch (err) {
      if (err instanceof ApiRequestError && err.status !== 401) setNotice({ text: err.message, error: true });
      else if (!(err instanceof ApiRequestError)) setNotice({ text: '同步失败', error: true });
    } finally {
      setRefreshing(false);
    }
  };

  const columns = useMemo(() => {
    const defs: any[] = [];

    defs.push(columnHelper.display({
      id: '__select',
      size: 32,
      header: () => {
        const all = selectableIds.length > 0 && selectableIds.every(id => selected.has(id));
        return (
          <input
            type="checkbox"
            className="tl-checkbox"
            checked={all}
            onChange={e => {
              setSelected(prev => {
                const n = new Set(prev);
                for (const id of selectableIds) {
                  if (e.target.checked) n.add(id);
                  else n.delete(id);
                }
                return n;
              });
            }}
          />
        );
      },
      cell: info => {
        const row = info.row.original;
        const disabled = !selectableSet.has(row.id) || !!(hitSet && !hitSet.has(row.id));
        return (
          <input
            type="checkbox"
            className="tl-checkbox"
            disabled={disabled}
            checked={selected.has(row.id)}
            onChange={e => {
              setSelected(prev => {
                const n = new Set(prev);
                if (e.target.checked) n.add(row.id);
                else n.delete(row.id);
                return n;
              });
            }}
          />
        );
      },
      enableResizing: false,
    }));

    for (const colId of COLUMN_IDS) {
      const isName = colId === 'name';
      const editableField = EDITABLE_FIELDS.includes(colId);
      const kind: EditableKind = colId === 'status' || colId === 'taskType' ? 'select'
        : colId === 'workload' ? 'number'
        : colId === 'plannedDate' || colId === 'actualDate' || colId === 'lastUpdated' ? 'date'
        : colId === 'progress' || colId === 'riskNext' || colId === 'deliverable' ? 'longtext'
        : 'text';
      defs.push(columnHelper.accessor(colId as any, {
        id: colId,
        header: info => (
          <div style={{ display: 'flex', alignItems: 'center', width: '100%' }}>
            <span style={{ flex: 1, textAlign: colId === 'delayDays' || colId === 'workload' ? 'center' : undefined }}>
              {t(`columns.${colId}`)}
            </span>
            {colId === 'plannedDate' && (
              <button
                className={'tl-sort-btn' + (plannedSort !== 'none' ? ' tl-sort-btn--active' : '')}
                title={t('sort.cycle')}
                onClick={e => {
                  e.stopPropagation();
                  setPlannedSort(prev => (prev === 'none' ? 'asc' : prev === 'asc' ? 'desc' : 'none'));
                }}
              >
                {plannedSort === 'asc' ? '▲' : plannedSort === 'desc' ? '▼' : '⇅'}
              </button>
            )}
            <div
              onMouseDown={e => {
                beginResizeGuide(e);
                info.header.getResizeHandler()(e as any);
              }}
              onTouchStart={info.header.getResizeHandler()}
              style={{ position: 'absolute', top: 0, bottom: 0, right: -4, width: 12, cursor: 'col-resize' }}
            />
          </div>
        ),
        size: Math.max(
          headerMinSize[colId] ?? 0,
          colId === 'name' ? 260
            : colId === 'id' ? 150
            : colId === 'parentId' ? 150
            : colId === 'taskType' ? 140
            : colId === 'delayDays' || colId === 'isLeaf' ? 90
            : 130,
        ),
        minSize: isName ? Math.max(headerMinSize[colId], 260) : headerMinSize[colId],
        enableResizing: true,
        cell: info => {
          const row = info.row.original;
          const value = row[colId as keyof TeamDerived];
          const canEdit = online && canModifyHint(identity, row.teamTask, records);
          let cellClass = '';
          if (colId === 'parentId' && row.parentId && !idSet.has(row.parentId)) cellClass = 'tl-cell--error';
          if (colId === 'actualDate' && row.status === '已完成' && !row.actualDate) cellClass = 'tl-cell--error';
          if (colId === 'lastUpdated') {
            const d = row.lastUpdated ? row.lastUpdated.slice(0, 10) : null;
            if (!d || daysBetween(d, today) > 14) cellClass = 'tl-cell--warn';
          }
          if (colId === 'delayDays' && row.delayDays > 0) cellClass = 'tl-cell--warn';

          if (isName) {
            const kids = filteredChildren.get(row.id) ?? [];
            const hasKids = kids.length > 0;
            const isExpanded = !!info.row.getIsExpanded();
            const isRootRow = !row.parentId || !idSet.has(row.parentId);
            const boldClass = isRootRow ? 'tl-cell--bold' : '';
            const depth = depthMap.get(row.id) ?? 0;
            const nameCellClass = [cellClass, boldClass].filter(Boolean).join(' ');
            return (
              <div style={{ display: 'flex', alignItems: 'center', width: '100%', boxSizing: 'border-box', paddingLeft: depth * 12 }}>
                {hasKids
                  ? <span className="tl-expand" onClick={() => info.row.toggleExpanded()}>{isExpanded ? '▾' : '▸'}</span>
                  : <span className="tl-expand" style={{ visibility: 'hidden' }}>▸</span>}
                {canEdit
                  ? (
                    <EditableCell
                      value={value as string | number | null}
                      kind="text"
                      title={String(value ?? '')}
                      cellClass={nameCellClass}
                      flex
                      plain
                      onCommit={raw => void patchCell(row, 'name', raw)}
                    />
                  )
                  : <span className={nameCellClass}>{String(value ?? '')}</span>}
                {canCreateChildHint(identity, row.teamTask, records) && (
                  <button
                    className="tl-btn"
                    title={t('actions.addChild')}
                    style={{ padding: '0 6px', fontSize: 11 }}
                    disabled={!online}
                    onClick={e => {
                      e.stopPropagation();
                      setDrawer({ mode: 'create', parentId: row.teamTask.id, presetTaskType: row.taskType });
                    }}
                  >
                    ＋
                  </button>
                )}
                <button
                  className="tl-btn"
                  title={t('actions.edit')}
                  style={{ padding: '0 6px', fontSize: 11, marginLeft: 4 }}
                  onClick={e => {
                    e.stopPropagation();
                    setDrawer({ mode: 'edit', taskId: row.teamTask.id });
                  }}
                >
                  ✎
                </button>
              </div>
            );
          }

          if (colId === 'taskTag') {
            if (canEdit) {
              return (
                <TagSelect
                  value={row.taskTag ?? ''}
                  options={tagOptions}
                  onChange={next => {
                    if (next !== row.taskTag) void patchCell(row, 'taskTag', next);
                  }}
                />
              );
            }
            const tags = splitTaskTags(row.taskTag);
            return tags.length
              ? <span className="tl-cell-wrap">{tags.map(tag => <span key={tag} className="tl-chip">{tag}</span>)}</span>
              : <span>{'\u00A0'}</span>;
          }

          if (!editableField || !canEdit) {
            if (colId === 'status') {
              const status = String(value ?? '');
              return (
                <span className={`tl-select--pill tl-tone--${statusTone(status)}`} title={t(`status.${status}`)}>
                  {t(`status.${status}`)}
                </span>
              );
            }
            if (colId === 'taskType') {
              const label = formatTypeLabel(String(value ?? ''), taskTypeOptions);
              return <span className={cellClass} title={label}>{label || '\u00A0'}</span>;
            }
            if (colId === 'isLeaf') {
              const label = row.isLeaf ? t('common.yes') : t('common.no');
              return <span className={cellClass} title={label}>{label}</span>;
            }
            if (colId === 'delayDays') {
              const v = row.delayDays > 0 ? String(row.delayDays) : '';
              return <span className={cellClass} title={v}>{v || '\u00A0'}</span>;
            }
            const display = value === null || value === undefined ? '' : String(value);
            return <span className={cellClass} title={display}>{display || '\u00A0'}</span>;
          }

          let options: readonly SelectOption[] | undefined;
          let displayValue: string | number | null = value as string | number | null;
          let selectTitle: string | undefined;
          let selectClass: ((draft: string) => string) | undefined;
          if (colId === 'status') {
            options = TASK_STATUSES.map(s => ({ label: t(`status.${s}`), value: s }));
            displayValue = value as string;
            selectTitle = t(`status.${value as string}`);
            selectClass = draft => `tl-select--pill tl-tone--${statusTone(draft)}`;
          }
          if (colId === 'taskType') {
            const opts = [...taskTypeOptions];
            const currentValue = String(value ?? '');
            if (currentValue && !opts.some(o => o.code === currentValue)) {
              opts.push({ code: currentValue, name: currentValue });
            }
            options = opts.map(o => ({
              label: o.name === o.code ? o.code : `${o.name}（${o.code}）`,
              value: o.code,
            }));
            displayValue = value as string;
            selectTitle = formatTypeLabel(String(value ?? ''), opts);
          }
          return (
            <EditableCell
              value={displayValue}
              kind={kind}
              options={options}
              cellClass={cellClass}
              plain={PLAIN_COLUMNS.includes(colId)}
              selectClass={selectClass}
              title={selectTitle ?? String(displayValue ?? '')}
              onCommit={raw => {
                if (colId === 'status' && raw === '已完成') {
                  openCompleteDialog(row);
                  return;
                }
                void patchCell(row, colId, raw);
              }}
            />
          );
        },
      }));
    }
    return defs;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    t, selected, idSet, filteredChildren, today, records, selectableIds, selectableSet, hitSet,
    taskTypeOptions, tagOptions, headerMinSize, depthMap, plannedSort, beginResizeGuide,
    online, identity, patchCell,
  ]);

  const table = useReactTable({
    data: roots,
    columns,
    state: { expanded, columnVisibility, columnSizing },
    onExpandedChange: setExpanded,
    onColumnVisibilityChange: setColumnVisibility,
    onColumnSizingChange: setColumnSizing,
    getRowId: row => row.id,
    getSubRows: row => filteredChildren.get(row.id) ?? [],
    getCoreRowModel: getCoreRowModel(),
    getExpandedRowModel: getExpandedRowModel(),
    autoResetExpanded: false,
    columnResizeMode: 'onChange',
  });

  const visibleLeafColumns = table.getVisibleLeafColumns();
  const tableWidth = visibleLeafColumns.reduce((sum, col) => sum + col.getSize(), 0);
  const selectColumn = visibleLeafColumns.find(col => col.id === '__select');
  const stickyLeft: Record<string, number> = {};
  let stickyOffset = 0;
  if (selectColumn) {
    stickyLeft[selectColumn.id] = 0;
    stickyOffset = selectColumn.getSize();
  }
  for (const col of visibleLeafColumns.filter(col => col.id !== '__select').slice(0, frozenCount)) {
    stickyLeft[col.id] = stickyOffset;
    stickyOffset += col.getSize();
  }
  const tableRows = table.getRowModel().rows;
  const parentRef = useRef<HTMLDivElement | null>(null);
  const rowVirtualizer = useVirtualizer({
    count: tableRows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => rowHeight,
    overscan: 16,
  });
  useEffect(() => {
    rowVirtualizer.measure();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rowHeight]);

  const exportScope = useMemo(() => (hitSet ? rows.filter(r => hitSet.has(r.id)) : rows), [rows, hitSet]);
  const doExport = (format: 'csv' | 'json') => {
    if (format === 'csv') exportCsv(exportScope);
    else exportJson(exportScope);
    setNotice({ text: t('export.success', { count: String(exportScope.length) }) });
    setExportOpen(false);
  };

  const analyzer = useCallback<ImportAnalyzer>((sourceRows, mapping, existing, now) => (
    analyzeTeamImport(sourceRows, mapping, existing, now, { identity, users, tasks: records, online })
  ), [identity, users, records, online]);

  const doImport = async (imported: TaskRecord[]) => {
    const count = await importTeamRecords(imported, { identity, users, tasks: records, online });
    log('info', 'team', `imported ${count} team task(s)`);
    setNotice({ text: t('import.success', { count: String(count) }) });
  };

  const rowClass = (row: TeamLedgerRow): string => {
    const cls = ['tl-row'];
    if (row.isDelayed === '是') cls.push('tl-row--delayed');
    else if (row.status === '暂停') cls.push('tl-row--paused');
    if (hitSet && !hitSet.has(row.id)) cls.push('tl-row--ancestor');
    if (selected.has(row.id)) cls.push('tl-row--selected');
    return cls.join(' ');
  };

  const virtualItems = rowVirtualizer.getVirtualItems();
  const totalSize = rowVirtualizer.getTotalSize();

  const pageStyle = {
    zoom: pageZoom,
    width: '100%',
    flex: 1,
    minHeight: 0,
    '--tl-font-size': `${fontSize}px`,
    '--tl-row-height': `${rowHeight}px`,
  } as React.CSSProperties;

  const drawerTask = drawer?.mode === 'edit' && drawer.taskId != null
    ? records.find(task => task.id === drawer.taskId) ?? null
    : null;

  return (
    <div className="tl-root">
      {!online && (
        <div className="tm-banner tm-banner--warn">
          服务不可用，当前为团队缓存只读视图，数据可能过期；写操作需在线。
        </div>
      )}
      <div className="tl-page" style={pageStyle}>
        <div className="tl-toolbar">
          <input
            className="tl-input"
            placeholder={t('filter.placeholder')}
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{ width: 220 }}
          />
          <button
            className={'tl-btn' + (showFilter ? ' tl-btn--active' : '')}
            onClick={() => setShowFilter(v => !v)}
          >
            {t('actions.filter')}
            {validFilterCount > 0 && <span className="tl-filter-badge">{String(validFilterCount)}</span>}
          </button>
          <button className="tl-btn" onClick={() => setExpanded({})}>{t('actions.collapseAll')}</button>
          <button
            className="tl-btn"
            onClick={() => {
              const all: Record<string, boolean> = {};
              records.forEach(r => {
                if (childrenMap.has(String(r.id))) all[String(r.id)] = true;
              });
              setExpanded(all);
            }}
          >
            {t('actions.expandAll')}
          </button>
          <button className="tl-btn" onClick={() => void refresh()} disabled={refreshing || !online}>
            {refreshing ? '同步中…' : '刷新'}
          </button>
          <div className="tl-grow" />
          <span className="tm-muted">共 {records.length} 个任务 · 当前用户 {identity.name}</span>
          <button
            className={'tl-btn' + (showPageSettings ? ' tl-btn--active' : '')}
            onClick={() => setShowPageSettings(v => !v)}
          >
            {t('actions.pageSettings')}
          </button>
          <button className="tl-btn" disabled={activeSelected.size === 0 || !online} onClick={() => void doBatchArchive()}>
            {t('team.batchArchive')}
          </button>
          <button className="tl-btn" onClick={() => setExportOpen(true)}>{t('actions.export')}</button>
          <button className="tl-btn" disabled={!online} onClick={() => setImportOpen(true)}>{t('actions.import')}</button>
          <button className="tl-btn" onClick={() => setLogOpen(true)}>{t('log.title')}</button>
          {canCreateRootHint(identity) && (
            <button
              className="tl-btn tl-btn--primary"
              disabled={!online}
              onClick={() => setDrawer({ mode: 'create', parentId: null })}
            >
              {t('actions.add')}
            </button>
          )}
        </div>
        {showFilter && (
          <FilterPanel
            t={t}
            filter={filter}
            onChange={updateFilter}
            onClose={() => setShowFilter(false)}
            matchCount={hitSet ? hitSet.size : rows.length}
            total={rows.length}
            taskTypes={taskTypeOptions}
            tags={tagOptions}
          />
        )}
        {notice && (
          <div
            className={'tl-notice' + (notice.error ? ' tl-notice--error' : '')}
            style={{ margin: '8px 12px 0' }}
            onClick={() => setNotice(null)}
          >
            {notice.text}
          </div>
        )}
        <div className="tl-table-wrap tl-table-wrap--scroll-x" ref={parentRef}>
          <div style={{ height: totalSize, position: 'relative', width: tableWidth + 240, minWidth: '100%' }}>
            <table className="tl-table" style={{ width: tableWidth }}>
              <thead>
                {table.getHeaderGroups().map(hg => (
                  <tr key={hg.id}>
                    {hg.headers.map(header => (
                      <th
                        key={header.id}
                        className={'tl-th' + (stickyLeft[header.column.id] !== undefined ? ' tl-th--sticky' : '')}
                        style={{
                          width: header.getSize(),
                          ...(stickyLeft[header.column.id] !== undefined ? { left: stickyLeft[header.column.id] } : {}),
                        }}
                      >
                        {flexRender(header.column.columnDef.header, header.getContext())}
                      </th>
                    ))}
                  </tr>
                ))}
              </thead>
              <tbody>
                {virtualItems.length > 0 && <tr style={{ height: virtualItems[0].start }} />}
                {virtualItems.map(vi => {
                  const row = tableRows[vi.index];
                  return (
                    <tr key={row.id} className={rowClass(row.original)} style={{ height: rowHeight }}>
                      {row.getVisibleCells().map(cell => (
                        <td
                          key={cell.id}
                          className={'tl-td'
                            + (stickyLeft[cell.column.id] !== undefined ? ' tl-td--sticky' : '')
                            + (cell.column.id === 'delayDays' || cell.column.id === 'workload' ? ' tl-td--center' : '')}
                          style={{
                            width: cell.column.getSize(),
                            ...(stickyLeft[cell.column.id] !== undefined ? { left: stickyLeft[cell.column.id] } : {}),
                          }}
                        >
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      ))}
                    </tr>
                  );
                })}
                {virtualItems.length > 0 && (
                  <tr style={{ height: Math.max(0, totalSize - virtualItems[virtualItems.length - 1].end) }} />
                )}
              </tbody>
            </table>
          </div>
          {tableRows.length === 0 && <div className="tl-empty">{t('common.empty')}</div>}
        </div>
      </div>

      {showPageSettings && (
        <PageSettingsModal
          t={t}
          columns={table.getAllLeafColumns().filter(c => c.id !== '__select').map(col => ({
            id: col.id,
            label: t(`columns.${col.id}`),
            visible: col.getIsVisible(),
            onToggle: () => col.toggleVisibility(),
          }))}
          frozenCount={frozenCount}
          onFrozenCountChange={setFrozenCount}
          typeOptions={orderedTypes}
          onMoveType={moveType}
          onResetTypeOrder={resetTypeOrder}
          typeManager={{
            canManage: canManageTaskTypesHint(identity),
            onAdd: addTaskType,
            onUpdate: updateTaskType,
            onDelete: removeTaskType,
          }}
          onClose={() => setShowPageSettings(false)}
        />
      )}
      {drawer && (
        <TaskDrawer
          mode={drawer.mode}
          task={drawerTask}
          parentId={drawer.parentId ?? null}
          presetTaskType={drawer.presetTaskType ?? null}
          taskTypes={taskTypeOptions}
          tasks={records}
          users={users}
          identity={identity}
          online={online}
          onClose={() => setDrawer(null)}
        />
      )}
      {completeDialog && (
        <CompleteTaskDialog
          t={t}
          dialog={completeDialog}
          onChange={next => setCompleteDialog(next)}
          onCancel={() => setCompleteDialog(null)}
          onConfirm={() => void confirmComplete()}
        />
      )}
      {importOpen && (
        <ImportDialog
          t={t}
          existing={rows}
          analyzer={analyzer}
          onClose={() => setImportOpen(false)}
          onImport={doImport}
        />
      )}
      {exportOpen && (
        <div className="tl-modal-overlay">
          <div className="tl-modal" style={{ width: 'min(420px, 100%)' }}>
            <div className="tl-modal-head">
              <strong>{t('export.title')}</strong>
            </div>
            <div className="tl-modal-body">
              <div style={{ fontSize: 12 }}>{t('export.count', { count: String(exportScope.length) })}</div>
              {hitSet ? <div className="tl-hint" style={{ padding: '6px 0 0' }}>{t('export.scopeHit')}</div> : null}
            </div>
            <div className="tl-modal-foot">
              <button className="tl-btn" onClick={() => setExportOpen(false)}>{t('common.cancel')}</button>
              <button className="tl-btn tl-btn--primary" onClick={() => doExport('csv')}>{t('export.csv')}</button>
              <button className="tl-btn" onClick={() => doExport('json')}>{t('export.json')}</button>
            </div>
          </div>
        </div>
      )}
      {logOpen && <LogViewer t={t} onClose={() => setLogOpen(false)} />}
      <ResizeGuide guide={resizeGuide} />
    </div>
  );
}
