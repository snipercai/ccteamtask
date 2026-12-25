import React, { useMemo, useState } from 'react';
import type { Identity } from '../auth/tokenStore';
import { db, getTeamDb } from '../db';
import { compareByTaskSort, deriveAll, parseDate, type TaskSort, type TaskSortField } from '../compute';
import { useLiveQuery, useOptionsVersion, useToday } from '../hooks';
import { tr, type Translate } from '../i18n';
import { appendTaskHistory } from '../taskHistory';
import { evaluateFilter } from '../filter';
import { allTaskTags, allTaskTypes, getTaskTypeOrder, orderTaskTypes, saveTaskTypeOrder } from '../options';
import { sanitizeReminderCategories, type ReminderBuiltinKey, type ReminderCategory } from '../reminderCategories';
import { useTablePrefs } from '../store';
import type { TaskTypeSummary, UserSummary } from '../teamStore';
import { canCreateChildHint, canModifyHint } from '../team/perm';
import { useTeamTaskEdit, type TeamEditableRow } from '../team/useTeamTaskEdit';
import { buildTeamRows } from '../team/views/TeamLedgerView';
import { TaskDrawer } from '../team/views/TaskDrawer';
import { splitTaskTags, statusTone, taskTypeCode, taskTypeLabel, TASK_STATUSES, type TaskDerived, type TaskTypeOption } from '../types';
import { PageSettingsModal } from './PageSettingsModal';
import { ReminderCategoryModal } from './ReminderCategoryModal';
import { TagSelect } from './TagSelect';
import { ResizeGuide, useResizeGuide } from './ResizeGuide';
import { EditableCell, type SelectOption } from './EditableCell';
import { CompleteTaskDialog } from './CompleteTaskDialog';
import { useTaskInlineEdit } from './useTaskInlineEdit';
import { TaskDetailDrawer } from './TaskDetailDrawer';
import { CompactHScroll } from './CompactHScroll';

export type OwnerScope = 'team' | 'personal';

interface Props {
  t: Translate;
  identity: Identity | null;
  online: boolean;
  ownerScope: OwnerScope;
  onOwnerScopeChange: (scope: OwnerScope) => void;
}

const UNFINISHED = ['进行中', '待启动', '暂停'];

type ReminderRow =
  | (TaskDerived & { source: 'personal' })
  | (TeamEditableRow & { source: 'team' });

/** 列顺序与个人台账 COLUMN_IDS 保持一致，并在首列标明任务来源。 */
const COLUMNS = [
  'source', 'parentId', 'taskType', 'taskId', 'name', 'owner', 'status', 'plannedDate', 'actualDate',
  'delayDays', 'workload', 'progress', 'riskNext', 'deliverable', 'taskTag', 'lastUpdated',
] as const;

type ReminderColumnId = (typeof COLUMNS)[number];

/** 可排序列：与计划完成列头一致展示排序按钮。 */
const SORTABLE_COLUMNS: readonly ReminderColumnId[] = ['taskId', 'owner', 'plannedDate', 'actualDate', 'delayDays', 'workload'];
const isSortable = (id: ReminderColumnId): id is TaskSortField => (SORTABLE_COLUMNS as readonly string[]).includes(id);
/** 分类未手动切换时的默认排序（保持原行为：计划完成升序）。 */
const DEFAULT_SORT: TaskSort = { field: 'plannedDate', dir: 'asc' };

const DEFAULT_WIDTHS: Record<ReminderColumnId, number> = {
  source: 96,
  parentId: 160,
  taskType: 100,
  taskId: 100,
  name: 220,
  owner: 90,
  status: 110,
  plannedDate: 100,
  actualDate: 110,
  delayDays: 90,
  workload: 80,
  progress: 180,
  riskNext: 200,
  deliverable: 160,
  taskTag: 130,
  lastUpdated: 110,
};

/** 提醒页列宽 / 显隐偏好独立于台账，避免共用 key 相互覆盖。 */
const PREF_PREFIX = 'reminder.';

/** 格式化为 YYYY-MM-DD。 */
function formatDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** 本周一（周一为一周第一天）。 */
function mondayOf(base: Date): Date {
  const offset = (base.getDay() + 6) % 7;
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() - offset);
}

/** 在基准日期上偏移若干天。 */
function shiftDay(base: Date, days: number): Date {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
}

export function ReminderView(props: Props) {
  const { t, identity, online, ownerScope, onOwnerScopeChange } = props;
  const today = useToday();
  const personalRecords = useLiveQuery(() => db.tasks.toArray(), []) ?? [];
  const teamTasks = useLiveQuery(() => getTeamDb().teamTasks.toArray(), []) ?? [];
  const teamUsers =
    useLiveQuery(async () => {
      const row = await getTeamDb().kv.get('users');
      return (row?.value as UserSummary[]) ?? [];
    }, []) ?? [];
  const teamTaskTypes =
    useLiveQuery(async () => {
      const row = await getTeamDb().kv.get('taskTypes');
      return (row?.value as TaskTypeSummary[]) ?? [];
    }, []) ?? [];
  const teamTypeOptions = useMemo<TaskTypeOption[]>(
    () => teamTaskTypes.map(item => ({ code: item.code, name: item.name })),
    [teamTaskTypes],
  );
  const personalDerived = useMemo(() => deriveAll(personalRecords, today), [personalRecords, today]);
  const teamRows = useMemo(() => buildTeamRows(teamTasks, teamUsers, today), [teamTasks, teamUsers, today]);
  const rows = useMemo<ReminderRow[]>(() => [
    ...personalDerived.map(r => ({ ...r, source: 'personal' as const })),
    ...teamRows.map(r => ({ ...r, source: 'team' as const })),
  ], [personalDerived, teamRows]);
  const teamEditableSet = useMemo(() => {
    const set = new Set<string>();
    for (const r of teamRows) if (canModifyHint(identity, r.teamTask, teamTasks)) set.add(r.id);
    return set;
  }, [teamRows, identity, teamTasks]);

  // 与个人台账一致：任务类型顺序 → 任务ID 自然升序。
  const [typeOrder, setTypeOrder] = useState<string[]>(() => getTaskTypeOrder());
  const optionsVersion = useOptionsVersion();
  const typeOptions = useMemo(() => orderTaskTypes(allTaskTypes(rows), typeOrder), [rows, typeOrder, optionsVersion]);
  const moveType = (code: string, delta: number) => {
    const list = typeOptions.map(option => option.code);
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
  const tagOptions = useMemo(() => allTaskTags(rows), [rows]);
  const teamTagOptions = useMemo(() => allTaskTags(teamRows), [teamRows]);
  const typeRank = useMemo(() => {
    const rank = new Map<string, number>();
    typeOptions.forEach((option, index) => rank.set(option.code, index));
    return rank;
  }, [typeOptions]);
  const rawReminderCategories = useTablePrefs(s => s.reminderCategories);
  const setReminderCategories = useTablePrefs(s => s.setReminderCategories);
  const reminderCategories = useMemo(
    () => sanitizeReminderCategories(rawReminderCategories),
    [rawReminderCategories],
  );
  const leafRows = useMemo(() => rows.filter(r => r.isLeaf), [rows]);
  // 负责人范围筛选：团队=不限负责人（所有人），本人=仅负责人为当前登录用户；状态提升至工作台供顶部统计同步。
  const scopedLeafRows = useMemo(() => {
    if (ownerScope === 'team') return leafRows;
    const me = (identity?.name ?? '').trim();
    return me ? leafRows.filter(r => (r.owner ?? '').trim() === me) : [];
  }, [leafRows, ownerScope, identity]);

  // 表头排序：每个分类独立，默认计划完成升序；同一字段点击切换升序 → 降序 → 取消，换字段从升序开始；取消时按任务类型顺序 → 任务ID。
  const [sectionSort, setSectionSort] = useState<Record<string, TaskSort | null>>({});
  const sortOf = (key: string): TaskSort | null => (key in sectionSort ? sectionSort[key] : DEFAULT_SORT);
  const cycleSort = (categoryId: string, field: TaskSortField) => {
    setSectionSort(prev => {
      const current = categoryId in prev ? prev[categoryId] : DEFAULT_SORT;
      const next: TaskSort | null = !current || current.field !== field
        ? { field, dir: 'asc' }
        : current.dir === 'asc' ? { field, dir: 'desc' } : null;
      return { ...prev, [categoryId]: next };
    });
  };
  const compareTasks = (sort: TaskSort | null) => (a: TaskDerived, b: TaskDerived) => {
    if (sort) {
      const cmp = compareByTaskSort(a, b, sort);
      if (cmp !== 0) return cmp;
    }
    const ra = typeRank.get(taskTypeCode(a.taskType)) ?? Number.MAX_SAFE_INTEGER;
    const rb = typeRank.get(taskTypeCode(b.taskType)) ?? Number.MAX_SAFE_INTEGER;
    if (ra !== rb) return ra - rb;
    return (a.taskId || '').localeCompare(b.taskId || '', undefined, { numeric: true });
  };

  const visibleSections = useMemo(() => {
    const sections = reminderCategories.filter(category => category.visible);
    const base = parseDate(today);
    if (!base) return sections.map(category => ({ category, rows: [] as ReminderRow[] }));
    const monday = mondayOf(base);
    const thisStart = formatDate(monday);
    const thisEnd = formatDate(shiftDay(monday, 6));
    const nextMonday = shiftDay(monday, 7);
    const nextStart = formatDate(nextMonday);
    const nextEnd = formatDate(shiftDay(nextMonday, 6));
    const inRange = (value: string | null, start: string, end: string) =>
      !!value && value >= start && value <= end;
    const unfinished = scopedLeafRows.filter(r => UNFINISHED.includes(r.status));
    const builtinRows: Record<ReminderBuiltinKey, ReminderRow[]> = {
      thisWeek: unfinished.filter(r => r.isDelayed !== '是' && inRange(r.plannedDate, thisStart, thisEnd)),
      nextWeek: unfinished.filter(r => r.isDelayed !== '是' && inRange(r.plannedDate, nextStart, nextEnd)),
      delayed: unfinished.filter(r => r.isDelayed === '是'),
      doneThisWeek: scopedLeafRows.filter(r => r.status === '已完成' && inRange(r.actualDate, thisStart, thisEnd)),
    };
    return sections.map(category => {
      let matched: ReminderRow[];
      if (category.kind === 'builtin') {
        matched = builtinRows[category.builtinKey];
      } else {
        const hit = evaluateFilter(scopedLeafRows, category.filter, today);
        matched = hit ? scopedLeafRows.filter(r => hit.has(r.id)) : [];
      }
      return {
        category,
        rows: [...matched].sort(compareTasks(sortOf(category.id))),
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopedLeafRows, today, typeRank, reminderCategories, sectionSort]);

  const byId = useMemo(() => new Map(rows.map(r => [r.id, r])), [rows]);
  const parentPath = (record: TaskDerived): string => {
    const names: string[] = [];
    let cur = record.parentId;
    let guard = 0;
    while (cur && guard < 20) {
      const p = byId.get(cur);
      if (!p) break;
      names.unshift(p.name);
      cur = p.parentId;
      guard++;
    }
    return names.join(' / ');
  };

  const columnSizing = useTablePrefs(s => s.columnSizing);
  const columnVisibility = useTablePrefs(s => s.columnVisibility);
  const setColumnSizing = useTablePrefs(s => s.setColumnSizing);
  const setColumnVisibility = useTablePrefs(s => s.setColumnVisibility);
  const frozenCount = useTablePrefs(s => s.reminderFrozenCount);
  const setFrozenCount = useTablePrefs(s => s.setReminderFrozenCount);
  const fontSize = useTablePrefs(s => s.fontSize);
  const rowHeight = useTablePrefs(s => s.rowHeight);
  const pageZoom = useTablePrefs(s => s.pageZoom);
  const [showPageSettings, setShowPageSettings] = useState(false);
  const [showCategorySettings, setShowCategorySettings] = useState(false);
  const [drawer, setDrawer] = useState<{ mode: 'create' | 'edit'; parentId?: string | null; presetTaskType?: string | null; initial?: TaskDerived | null } | null>(null);
  const [teamDrawer, setTeamDrawer] = useState<{ mode: 'create' | 'edit'; parentId?: string | null; taskId?: string; presetTaskType?: string | null } | null>(null);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const { guide: resizeGuide, begin: beginResizeGuide } = useResizeGuide();
  const { patchCell, completeDialog, setCompleteDialog, openCompleteDialog, confirmComplete } = useTaskInlineEdit({ records: personalRecords, derived: personalDerived, setNotice });
  const {
    patchCell: patchTeamCell,
    completeDialog: teamCompleteDialog,
    setCompleteDialog: setTeamCompleteDialog,
    openCompleteDialog: openTeamCompleteDialog,
    confirmComplete: confirmTeamComplete,
  } = useTeamTaskEdit({ t, online, setNotice });

  const widthOf = (id: ReminderColumnId): number => columnSizing[PREF_PREFIX + id] ?? DEFAULT_WIDTHS[id];
  const isVisible = (id: ReminderColumnId): boolean =>
    columnVisibility[PREF_PREFIX + id] ?? id !== 'lastUpdated';
  const visibleColumns = COLUMNS.filter(id => isVisible(id));
  // 横向滚动时冷冻用户配置的前 N 个可见列，其余列在冻结区下方滑动。
  const stickyLeft: Partial<Record<ReminderColumnId, number>> = {};
  let stickyOffset = 0;
  for (const id of visibleColumns.slice(0, frozenCount)) {
    stickyLeft[id] = stickyOffset;
    stickyOffset += widthOf(id);
  }
  const toggleColumn = (id: ReminderColumnId) => {
    const next = !isVisible(id);
    setColumnVisibility(prev => ({ ...prev, [PREF_PREFIX + id]: next }));
  };

  const onResizeStart = (id: ReminderColumnId, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    beginResizeGuide(e);
    const startX = e.clientX;
    const startWidth = widthOf(id);
    const onMove = (ev: MouseEvent) => {
      const next = Math.max(60, startWidth + ev.clientX - startX);
      setColumnSizing(prev => ({ ...prev, [PREF_PREFIX + id]: next }));
    };
    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  };

  const columnLabel = (id: ReminderColumnId): string =>
    id === 'parentId' ? t('reminder.parentTask') : t(`columns.${id}`);

  const statusOptions = useMemo<SelectOption[]>(
    () => TASK_STATUSES.map(s => ({ label: t(`status.${s}`), value: s })),
    [t],
  );
  const typeSelectOptions = useMemo<SelectOption[]>(
    () => typeOptions.map(o => ({ label: o.name === o.code ? o.code : `${o.name}（${o.code}）`, value: o.code })),
    [typeOptions],
  );

  const teamTypeLabel = (value: string): string => {
    const code = taskTypeCode(value) || value;
    const hit = teamTypeOptions.find(o => o.code === code);
    if (!hit) return value;
    return hit.name === hit.code ? hit.code : `${hit.name}（${hit.code}）`;
  };
  const teamTypeSelectOptions = (current: string): SelectOption[] => {
    const code = taskTypeCode(current) || current;
    const options = code && !teamTypeOptions.some(o => o.code === code)
      ? [...teamTypeOptions, { code, name: code }]
      : teamTypeOptions;
    return options.map(o => ({ label: o.name === o.code ? o.code : `${o.name}（${o.code}）`, value: o.code }));
  };

  /** 团队任务编辑复刻团队台账页：权限提示只控制可编辑态，真实校验以服务端为准。 */
  const renderTeamCell = (
    r: TeamEditableRow & { source: 'team' },
    id: ReminderColumnId,
    canEdit: boolean,
  ): React.ReactElement<React.TdHTMLAttributes<HTMLTableCellElement>> => {
    const textTd = (value: string | number | null | undefined, className = 'tl-td') => {
      const text = value === null || value === undefined ? '' : String(value);
      return React.createElement('td', { className, title: text }, text || '\u00A0');
    };
    const task = r.teamTask;
    if (id === 'name') {
      return React.createElement('td', { className: 'tl-td' },
        React.createElement('div', { style: { display: 'flex', alignItems: 'center', width: '100%', boxSizing: 'border-box' } },
          canEdit
            ? React.createElement(EditableCell, {
                value: r.name, kind: 'text', plain: true, flex: true, title: r.name,
                onCommit: raw => { void patchTeamCell(r, 'name', raw); },
              })
            : React.createElement('span', { title: r.name, style: { flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' } }, r.name || '\u00A0'),
          canCreateChildHint(identity, task, teamTasks) && React.createElement('button', {
            className: 'tl-btn', title: t('actions.addChild'),
            style: { padding: '0 6px', fontSize: 11 },
            disabled: !online,
            onClick: (e: React.MouseEvent) => {
              e.stopPropagation();
              setTeamDrawer({ mode: 'create', parentId: task.id, presetTaskType: r.taskType });
            },
          }, '＋'),
          React.createElement('button', {
            className: 'tl-btn', title: t('actions.edit'),
            style: { padding: '0 6px', fontSize: 11, marginLeft: 4 },
            onClick: (e: React.MouseEvent) => {
              e.stopPropagation();
              setTeamDrawer({ mode: 'edit', taskId: task.id });
            },
          }, '✎')));
    }
    if (canEdit) {
      switch (id) {
        case 'taskType':
          return React.createElement('td', { className: 'tl-td' },
            React.createElement(EditableCell, {
              value: r.taskType, kind: 'select', options: teamTypeSelectOptions(r.taskType),
              title: teamTypeLabel(r.taskType),
              onCommit: raw => { void patchTeamCell(r, 'taskType', raw); },
            }));
        case 'taskId':
          return React.createElement('td', { className: 'tl-td' },
            React.createElement(EditableCell, {
              value: r.taskId, kind: 'text', plain: true, title: r.taskId,
              onCommit: raw => { void patchTeamCell(r, 'taskId', raw); },
            }));
        case 'status':
          return React.createElement('td', { className: 'tl-td' },
            React.createElement(EditableCell, {
              value: r.status, kind: 'select', options: statusOptions,
              title: t(`status.${r.status}`),
              selectClass: draft => `tl-select--pill tl-tone--${statusTone(draft)}`,
              onCommit: raw => {
                if (raw === '已完成') {
                  openTeamCompleteDialog(r);
                  return;
                }
                void patchTeamCell(r, 'status', raw);
              },
            }));
        case 'plannedDate':
          return React.createElement('td', { className: 'tl-td' },
            React.createElement(EditableCell, {
              value: r.plannedDate, kind: 'date', title: r.plannedDate ?? '',
              onCommit: raw => { void patchTeamCell(r, 'plannedDate', raw); },
            }));
        case 'actualDate':
          return React.createElement('td', { className: 'tl-td' },
            React.createElement(EditableCell, {
              value: r.actualDate, kind: 'date', title: r.actualDate ?? '',
              onCommit: raw => { void patchTeamCell(r, 'actualDate', raw); },
            }));
        case 'workload':
          return React.createElement('td', { className: 'tl-td tl-td--center' },
            React.createElement(EditableCell, {
              value: r.workload, kind: 'number', title: String(r.workload ?? ''),
              onCommit: raw => { void patchTeamCell(r, 'workload', raw); },
            }));
        case 'progress':
          return React.createElement('td', { className: 'tl-td' },
            React.createElement(EditableCell, {
              value: r.progress, kind: 'longtext', title: r.progress ?? '',
              onCommit: raw => { void patchTeamCell(r, 'progress', raw); },
            }));
        case 'riskNext':
          return React.createElement('td', { className: 'tl-td' },
            React.createElement(EditableCell, {
              value: r.riskNext, kind: 'longtext', title: r.riskNext ?? '',
              onCommit: raw => { void patchTeamCell(r, 'riskNext', raw); },
            }));
        case 'deliverable':
          return React.createElement('td', { className: 'tl-td' },
            React.createElement(EditableCell, {
              value: r.deliverable, kind: 'longtext', title: r.deliverable ?? '',
              onCommit: raw => { void patchTeamCell(r, 'deliverable', raw); },
            }));
        case 'taskTag':
          return React.createElement('td', { className: 'tl-td' },
            React.createElement(TagSelect, {
              value: r.taskTag ?? '',
              options: teamTagOptions,
              onChange: next => { if (next !== r.taskTag) void patchTeamCell(r, 'taskTag', next); },
            }));
        default:
          break;
      }
    }
    switch (id) {
      case 'taskType':
        return React.createElement('td', { className: 'tl-td', title: teamTypeLabel(r.taskType) }, teamTypeLabel(r.taskType) || '\u00A0');
      case 'status':
        return React.createElement('td', { className: 'tl-td' },
          React.createElement('span', {
            className: `tl-select--pill tl-tone--${statusTone(r.status)}`,
            title: t(`status.${r.status}`),
          }, t(`status.${r.status}`)));
      case 'workload':
        return textTd(r.workload, 'tl-td tl-td--center');
      case 'taskTag': {
        const tags = splitTaskTags(r.taskTag);
        return React.createElement('td', { className: 'tl-td' },
          tags.length
            ? React.createElement('span', {
                style: { display: 'inline-flex', alignItems: 'center', gap: 4, maxWidth: '100%', overflow: 'hidden' },
              }, tags.map(tag => React.createElement('span', { key: tag, className: 'tl-chip' }, tag)))
            : '\u00A0');
      }
      case 'taskId':
        return textTd(r.taskId);
      case 'owner':
        return textTd(r.owner);
      case 'plannedDate':
        return textTd(r.plannedDate);
      case 'actualDate':
        return textTd(r.actualDate);
      case 'progress':
        return textTd(r.progress);
      case 'riskNext':
        return textTd(r.riskNext);
      case 'deliverable':
        return textTd(r.deliverable);
      case 'lastUpdated':
        return textTd(r.lastUpdated);
      default:
        return React.createElement('td', { className: 'tl-td' });
    }
  };

  const renderCell = (r: ReminderRow, id: ReminderColumnId): React.ReactElement<React.TdHTMLAttributes<HTMLTableCellElement>> => {
    if (id === 'source') {
      return React.createElement('td', { className: 'tl-td' },
        React.createElement('span', {
          className: `tl-chip tl-tone--${r.source === 'team' ? 'brand' : 'neutral'}`,
        }, t(`reminder.source.${r.source}`)));
    }
    if (r.source === 'team' && id !== 'parentId' && id !== 'delayDays') {
      return renderTeamCell(r, id, online && teamEditableSet.has(r.id));
    }
    switch (id) {
      case 'parentId': {
        const path = parentPath(r);
        return React.createElement('td', { className: 'tl-td', title: path }, path || '\u00A0');
      }
      case 'taskType':
        return React.createElement('td', { className: 'tl-td' },
          React.createElement(EditableCell, {
            value: r.taskType, kind: 'select', options: typeSelectOptions,
            title: taskTypeLabel(r.taskType, typeOptions),
            onCommit: raw => patchCell(r.id, 'taskType', raw),
          }));
      case 'taskId':
        return React.createElement('td', { className: 'tl-td' },
          React.createElement(EditableCell, {
            value: r.taskId, kind: 'text', plain: true, title: r.taskId,
            onCommit: raw => patchCell(r.id, 'taskId', raw),
          }));
      case 'name':
        return React.createElement('td', { className: 'tl-td' },
          React.createElement('div', { style: { display: 'flex', alignItems: 'center', width: '100%', boxSizing: 'border-box' } },
            React.createElement(EditableCell, {
              value: r.name, kind: 'text', plain: true, flex: true, title: r.name,
              onCommit: raw => patchCell(r.id, 'name', raw),
            }),
            React.createElement('button', {
              className: 'tl-btn', title: t('actions.addChild'),
              style: { padding: '0 6px', fontSize: 11 },
              onClick: (e: React.MouseEvent) => { e.stopPropagation(); setDrawer({ mode: 'create', parentId: r.id, presetTaskType: r.taskType }); },
            }, '＋'),
            React.createElement('button', {
              className: 'tl-btn', title: t('actions.edit'),
              style: { padding: '0 6px', fontSize: 11, marginLeft: 4 },
              onClick: (e: React.MouseEvent) => { e.stopPropagation(); setDrawer({ mode: 'edit', initial: r }); },
            }, '✎')));
      case 'owner':
        return React.createElement('td', { className: 'tl-td' },
          React.createElement(EditableCell, {
            value: r.owner, kind: 'text', plain: true, title: r.owner,
            onCommit: raw => patchCell(r.id, 'owner', raw),
          }));
      case 'status':
        return React.createElement('td', { className: 'tl-td' },
          React.createElement(EditableCell, {
            value: r.status, kind: 'select', options: statusOptions,
            title: t(`status.${r.status}`),
            selectClass: draft => `tl-select--pill tl-tone--${statusTone(draft)}`,
            onCommit: raw => {
              // 状态改为已完成：先弹框补充实际完成与工时，确认后再落库。
              if (raw === '已完成') {
                openCompleteDialog(r);
                return;
              }
              patchCell(r.id, 'status', raw);
            },
          }));
      case 'plannedDate':
        return React.createElement('td', { className: 'tl-td' },
          React.createElement(EditableCell, {
            value: r.plannedDate, kind: 'date', title: r.plannedDate ?? '',
            onCommit: raw => patchCell(r.id, 'plannedDate', raw),
          }));
      case 'actualDate':
        return React.createElement('td', { className: 'tl-td' },
          React.createElement(EditableCell, {
            value: r.actualDate, kind: 'date', title: r.actualDate ?? '',
            onCommit: raw => patchCell(r.id, 'actualDate', raw),
          }));
      case 'delayDays':
        return React.createElement('td', { className: 'tl-td tl-td--center' }, r.delayDays > 0 ? tr('delay.days', { days: r.delayDays }) : '');
      case 'workload':
        return React.createElement('td', { className: 'tl-td tl-td--center' },
          React.createElement(EditableCell, {
            value: r.workload, kind: 'number', title: String(r.workload ?? ''),
            onCommit: raw => patchCell(r.id, 'workload', raw),
          }));
      case 'progress':
        return React.createElement('td', { className: 'tl-td' },
          React.createElement(EditableCell, {
            value: r.progress, kind: 'longtext', title: r.progress ?? '',
            onCommit: raw => patchCell(r.id, 'progress', raw),
          }));
      case 'riskNext':
        return React.createElement('td', { className: 'tl-td' },
          React.createElement(EditableCell, {
            value: r.riskNext, kind: 'longtext', title: r.riskNext ?? '',
            onCommit: raw => patchCell(r.id, 'riskNext', raw),
          }));
      case 'deliverable':
        return React.createElement('td', { className: 'tl-td' },
          React.createElement(EditableCell, {
            value: r.deliverable, kind: 'longtext', title: r.deliverable ?? '',
            onCommit: raw => patchCell(r.id, 'deliverable', raw),
          }));
      case 'taskTag':
        return React.createElement('td', { className: 'tl-td' },
          React.createElement(TagSelect, {
            value: r.taskTag ?? '',
            options: tagOptions,
            onChange: next => { if (next !== r.taskTag) patchCell(r.id, 'taskTag', next); },
          }));
      case 'lastUpdated':
        return React.createElement('td', { className: 'tl-td' },
          React.createElement(EditableCell, {
            value: r.lastUpdated, kind: 'date', title: r.lastUpdated ?? '',
            onCommit: raw => patchCell(r.id, 'lastUpdated', raw),
          }));
      default:
        return React.createElement('td', { className: 'tl-td' });
    }
  };

  const totalWidth = visibleColumns.reduce((sum, id) => sum + widthOf(id), 0);

  const renderSection = (category: ReminderCategory, rows: ReminderRow[]) => {
    const sort = sortOf(category.id);
    const isDelayed = category.kind === 'builtin' && category.builtinKey === 'delayed';
    const isDoneThisWeek = category.kind === 'builtin' && category.builtinKey === 'doneThisWeek';
    const title = category.kind === 'builtin'
      ? (category.name ?? t(`reminder.${category.builtinKey}`))
      : category.name;
    const totalWorkload = rows.reduce((sum, r) => sum + (r.workload ?? 0), 0);
    return React.createElement('div', { className: 'tl-reminder-section', key: category.id },
      React.createElement('h4', { className: 'tl-reminder-title' + (isDelayed ? ' tl-reminder-title--delayed' : '') },
        title,
        React.createElement('span', { className: 'tl-reminder-count' }, tr('reminder.count', { count: String(rows.length) })),
        isDoneThisWeek && React.createElement('span', { className: 'tl-reminder-count' },
          tr('reminder.workloadTotal', { hours: Math.round(totalWorkload * 100) / 100 }))),
      React.createElement(CompactHScroll, { contentWidth: totalWidth },
        React.createElement('div', { style: { width: totalWidth, minWidth: '100%' } },
        React.createElement('table', { className: 'tl-table', style: { width: totalWidth } },
          React.createElement('colgroup', null,
            visibleColumns.map(id => React.createElement('col', { key: id, style: { width: widthOf(id) } }))),
          React.createElement('thead', null,
            React.createElement('tr', null,
              visibleColumns.map(id => React.createElement('th', {
                key: id,
                className: 'tl-th' + (stickyLeft[id] !== undefined ? ' tl-th--sticky' : ''),
                style: stickyLeft[id] !== undefined ? { left: stickyLeft[id] } : undefined,
              },
                React.createElement('div', { style: { display: 'flex', alignItems: 'center', width: '100%' } },
                  React.createElement('span', { style: { flex: 1, textAlign: id === 'delayDays' || id === 'workload' ? 'center' : undefined } }, columnLabel(id)),
                  isSortable(id) && React.createElement('button', {
                    className: 'tl-sort-btn' + (sort?.field === id ? ' tl-sort-btn--active' : ''),
                    title: t('sort.cycleField', { field: t(`columns.${id}`) }),
                    onClick: (e: React.MouseEvent) => {
                      e.stopPropagation();
                      cycleSort(category.id, id);
                    },
                  }, sort?.field === id ? (sort.dir === 'asc' ? '▲' : '▼') : '⇅'),
                  React.createElement('span', {
                    style: {
                      position: 'absolute', top: 0, right: 0, width: 6, height: '100%',
                      cursor: 'col-resize', userSelect: 'none',
                    },
                    onMouseDown: (e: React.MouseEvent) => onResizeStart(id, e),
                  })))))),
          React.createElement('tbody', null,
            rows.map(r => {
              return React.createElement('tr', { key: r.id, className: 'tl-row' + (isDelayed ? ' tl-row--delayed' : ''), style: { height: rowHeight } },
                visibleColumns.map(id => {
                  const cell = renderCell(r, id);
                  const left = stickyLeft[id];
                  return left === undefined
                    ? React.cloneElement(cell, { key: id })
                    : React.cloneElement(cell, {
                        key: id,
                        className: cell.props.className + ' tl-td--sticky',
                        style: { ...cell.props.style, left },
                      });
                }));
            }),
            rows.length === 0 && React.createElement('tr', null, React.createElement('td', { className: 'tl-empty', colSpan: Math.max(1, visibleColumns.length) }, t('common.empty'))),
          ),
        ),
        ),
      ),
    );
  };

  const pageStyle = {
    zoom: pageZoom,
    width: '100%',
    height: '100%',
    '--tl-font-size': `${fontSize}px`,
    '--tl-row-height': `${rowHeight}px`,
  } as React.CSSProperties;

  return React.createElement('div', { className: 'tl-root' },
    !online && React.createElement('div', { className: 'tm-banner tm-banner--warn' },
      '服务不可用，当前为团队缓存只读视图，数据可能过期；写操作需在线。'),
    React.createElement('div', { className: 'tl-page', style: pageStyle },
      React.createElement('div', { className: 'tl-toolbar' },
        React.createElement('button', {
          className: 'tl-btn' + (ownerScope === 'team' ? ' tl-btn--active' : ''),
          onClick: () => onOwnerScopeChange('team'),
        }, t('reminder.filter.team')),
        React.createElement('button', {
          className: 'tl-btn' + (ownerScope === 'personal' ? ' tl-btn--active' : ''),
          onClick: () => onOwnerScopeChange('personal'),
        }, t('reminder.filter.personal')),
        React.createElement('span', { className: 'tl-hint', style: { padding: 0 } }, t('reminder.scope')),
        React.createElement('div', { className: 'tl-grow' }),
        React.createElement('button', {
          className: 'tl-btn' + (showCategorySettings ? ' tl-btn--active' : ''),
          onClick: () => setShowCategorySettings(v => !v),
        }, t('reminderCategory.open')),
        React.createElement('button', {
          className: 'tl-btn' + (showPageSettings ? ' tl-btn--active' : ''),
          onClick: () => setShowPageSettings(v => !v),
        }, t('actions.pageSettings')),
      ),
      notice && React.createElement('div', { className: 'tl-notice' + (notice.error ? ' tl-notice--error' : ''), style: { margin: '8px 12px 0' }, onClick: () => setNotice(null) }, notice.text),
      React.createElement('div', { className: 'tl-reminder-scroll' },
        visibleSections.length === 0
          ? React.createElement('div', { className: 'tl-empty' }, t('reminderCategory.empty'))
          : visibleSections.map(section => renderSection(section.category, section.rows)),
      ),
    ),
    showPageSettings && React.createElement(PageSettingsModal, {
      t,
      columns: COLUMNS.map(id => ({
        id,
        label: columnLabel(id),
        visible: isVisible(id),
        onToggle: () => toggleColumn(id),
      })),
      frozenCount,
      onFrozenCountChange: setFrozenCount,
      typeOptions,
      onMoveType: moveType,
      onResetTypeOrder: resetTypeOrder,
      topBarSettings: true,
      onClose: () => setShowPageSettings(false),
    }),
    showCategorySettings && React.createElement(ReminderCategoryModal, {
      t,
      categories: reminderCategories,
      taskTypes: typeOptions,
      tags: tagOptions,
      leafRows,
      today,
      onSave: setReminderCategories,
      onClose: () => setShowCategorySettings(false),
    }),
    drawer && React.createElement(TaskDetailDrawer, {
      t,
      mode: drawer.mode,
      parentId: drawer.parentId,
      presetTaskType: drawer.presetTaskType,
      initial: (drawer.initial ?? null) as any,
      existing: personalRecords,
      onClose: () => setDrawer(null),
      onSave: async (record, isNew) => {
        if (isNew) {
          await db.tasks.add(record);
          return;
        }
        const existing = personalRecords.find(r => r.id === record.id);
        const history = appendTaskHistory(existing?.history ?? record.history, existing ?? record, record);
        await db.tasks.update(record.id, { ...record, history });
      },
    }),
    teamDrawer && identity && React.createElement(TaskDrawer, {
      mode: teamDrawer.mode,
      task: teamDrawer.mode === 'edit' && teamDrawer.taskId != null
        ? teamTasks.find(task => task.id === teamDrawer.taskId) ?? null
        : null,
      parentId: teamDrawer.parentId ?? null,
      presetTaskType: teamDrawer.presetTaskType ?? null,
      taskTypes: teamTypeOptions,
      tasks: teamTasks,
      users: teamUsers,
      identity,
      online,
      onClose: () => setTeamDrawer(null),
    }),
    completeDialog && React.createElement(CompleteTaskDialog, {
      t,
      dialog: completeDialog,
      onChange: next => setCompleteDialog(next),
      onCancel: () => setCompleteDialog(null),
      onConfirm: confirmComplete,
    }),
    teamCompleteDialog && React.createElement(CompleteTaskDialog, {
      t,
      dialog: teamCompleteDialog,
      onChange: next => setTeamCompleteDialog(next),
      onCancel: () => setTeamCompleteDialog(null),
      onConfirm: () => void confirmTeamComplete(),
    }),
    React.createElement(ResizeGuide, { guide: resizeGuide }),
  );
}
