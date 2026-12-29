import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiRequestError } from '../../api';
import type { Identity } from '../../auth/tokenStore';
import { getTeamDb, type TeamTaskDto } from '../../db';
import { useOptionsVersion } from '../../hooks';
import { tr } from '../../i18n';
import { addCustomTaskTag, allTaskTags, removeCustomTaskTag } from '../../options';
import { displayUserName } from '../../userDisplay';
import {
  applyTaskResponse,
  archiveTeamTask,
  createTeamTask,
  fetchHistory,
  moveTeamTask,
  patchTeamTask,
  suggestTeamTaskId,
  type HistoryEntry,
  type TaskCreatePayload,
  type TaskPatchPayload,
  type UserSummary,
} from '../../teamStore';
import {
  joinTaskTags,
  splitTaskTags,
  taskTypeCode,
  TASK_STATUSES,
  type TaskRecord,
  type TaskTypeOption,
} from '../../types';
import { canCreateChildHint, canCreateRootHint, canModifyHint } from '../perm';
import { AssignModal } from './AssignModal';

const FIELD_LABELS: Record<string, string> = {
  name: '名称',
  task_type: '任务类型',
  task_tag: '任务标签',
  status: '状态',
  planned_date: '计划完成',
  actual_date: '实际完成',
  workload: '工时',
  co_owners: '协办人',
  progress: '进展',
  risk_next: '风险/下一步',
  deliverable: '交付物',
  owner_id: '负责人',
  parent_id: '上级任务',
};

const ACTION_LABELS: Record<string, string> = {
  create: '创建',
  update: '修改',
  assign: '指派',
  archive: '归档',
  restore: '恢复',
};

function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
}

function userName(users: readonly UserSummary[], id: number): string {
  const hit = users.find(u => u.id === id);
  if (!hit) return `用户#${id}`;
  const name = displayUserName(hit.name, hit.role);
  return hit.status === 'deleted' ? `${name}（已删除）` : name;
}

function formatValue(field: string, value: unknown, users: readonly UserSummary[]): string {
  if (value === null || value === undefined || value === '') return '—';
  if (field === 'owner_id' && typeof value === 'number') return userName(users, value);
  if (typeof value === 'boolean') return value ? '是' : '否';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/** 历史面板：字段｜修改前｜修改后｜操作人｜时间（供抽屉与归档视图共用）。 */
export function HistoryPanel({ taskId, users }: { taskId: string; users: readonly UserSummary[] }) {
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setEntries(null);
    setError('');
    fetchHistory(taskId)
      .then(list => {
        if (alive) setEntries(list);
      })
      .catch(err => {
        if (!alive) return;
        if (err instanceof ApiRequestError && err.status !== 401) setError(err.message);
      });
    return () => {
      alive = false;
    };
  }, [taskId]);

  if (error) return <div className="tl-notice tl-notice--error">{error}</div>;
  if (entries === null) return <div className="tl-empty">正在加载历史…</div>;
  if (!entries.length) return <div className="tl-empty">暂无历史记录</div>;

  return (
    <div>
      {entries.map(entry => {
        const changeKeys = entry.changes ? Object.keys(entry.changes) : [];
        return (
          <div key={entry.id} className="tm-history-item">
            <div className="tm-history-head">
              {ACTION_LABELS[entry.action] ?? entry.action} · {entry.actorName} · {formatTime(entry.at)}
              {entry.note ? ` · ${entry.note}` : ''}
            </div>
            {changeKeys.length > 0 && (
              <table className="tm-table">
                <thead>
                  <tr>
                    <th>字段</th>
                    <th>修改前</th>
                    <th>修改后</th>
                  </tr>
                </thead>
                <tbody>
                  {changeKeys.map(key => {
                    const pair = entry.changes![key];
                    return (
                      <tr key={key}>
                        <td>{FIELD_LABELS[key] ?? key}</td>
                        <td className="tm-cell-wrap">{formatValue(key, pair?.[0], users)}</td>
                        <td className="tm-cell-wrap">{formatValue(key, pair?.[1], users)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        );
      })}
    </div>
  );
}

interface Props {
  mode: 'create' | 'edit';
  task?: TeamTaskDto | null;
  parentId?: string | null;
  presetTaskType?: string | null;
  taskTypes?: readonly TaskTypeOption[];
  tasks: readonly TeamTaskDto[];
  users: readonly UserSummary[];
  identity: Identity;
  online: boolean;
  onClose: () => void;
  onChanged?: (task: TeamTaskDto) => void;
}

interface FormState {
  taskId: string;
  name: string;
  taskType: string;
  taskTag: string;
  status: string;
  plannedDate: string;
  actualDate: string;
  workload: string;
  coOwners: string;
  progress: string;
  riskNext: string;
  deliverable: string;
}

const EMPTY_FORM: FormState = {
  taskId: '',
  name: '',
  taskType: '',
  taskTag: '',
  status: '待启动',
  plannedDate: '',
  actualDate: '',
  workload: '',
  coOwners: '',
  progress: '',
  riskNext: '',
  deliverable: '',
};

function formFromTask(task: TeamTaskDto): FormState {
  return {
    taskId: task.code,
    name: task.name,
    taskType: task.taskType ?? '',
    taskTag: task.taskTag ?? '',
    status: task.status,
    plannedDate: task.plannedDate ?? '',
    actualDate: task.actualDate ?? '',
    workload: task.workload == null ? '' : String(task.workload),
    coOwners: task.coOwners ?? '',
    progress: task.progress ?? '',
    riskNext: task.riskNext ?? '',
    deliverable: task.deliverable ?? '',
  };
}

const INLINE_ROW_STYLE: React.CSSProperties = { display: 'flex', gap: 8, alignItems: 'center', marginTop: 8, flexWrap: 'wrap' };
const CHIP_STYLE: React.CSSProperties = { padding: '2px 10px', fontSize: 12 };

function splitCoOwners(value: string): string[] {
  return Array.from(new Set(value.split(/[,，、]/).map(name => name.trim()).filter(Boolean)));
}

function tagRecordsOf(tasks: readonly TeamTaskDto[]): TaskRecord[] {
  return tasks.map(task => ({ taskTag: task.taskTag ?? '' } as TaskRecord));
}

function formField(key: string, content: React.ReactNode) {
  return (
    <div className="tl-field">
      <label>{tr(`columns.${key}`)}</label>
      {content}
    </div>
  );
}

export function TaskDrawer(props: Props) {
  const { mode, task, parentId, presetTaskType, taskTypes = [], tasks, users, identity, online, onClose, onChanged } = props;
  const optionsVersion = useOptionsVersion();
  const [form, setForm] = useState<FormState>(() => {
    if (mode === 'edit' && task) return formFromTask(task);
    const preset = presetTaskType ? (taskTypeCode(presetTaskType) || presetTaskType.trim()) : '';
    const fallback = taskTypes.find(t => t.code === 'SP')?.code ?? taskTypes[0]?.code ?? 'SP';
    const taskType = preset || fallback;
    return {
      ...EMPTY_FORM,
      taskType,
      taskId: suggestTeamTaskId(taskType, parentId ?? null, tasks),
    };
  });
  const [baseRev, setBaseRev] = useState<number>(task?.rev ?? 0);
  const [tab, setTab] = useState<'detail' | 'history'>('detail');
  const [ownerId, setOwnerId] = useState<string>(() => {
    if (identity.role === 'system_admin') return '';
    return String(identity.userId);
  });
  const [createParentId, setCreateParentId] = useState<string | null>(parentId ?? null);
  const [editParentId, setEditParentId] = useState<string>(() => (mode === 'edit' && task ? task.parentId ?? '' : ''));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [conflict, setConflict] = useState('');
  const [assignOpen, setAssignOpen] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [addingTag, setAddingTag] = useState(false);
  const [newTag, setNewTag] = useState('');
  const [coOwnerOpen, setCoOwnerOpen] = useState(false);

  const assignable = useMemo(
    () => users.filter(u => u.status === 'active' && u.role !== 'system_admin'),
    [users],
  );
  const editableHint = mode === 'edit' && task ? canModifyHint(identity, task, tasks) : true;
  const currentTypeValue = taskTypeCode(form.taskType) || form.taskType.trim();
  const typeOptions = useMemo<TaskTypeOption[]>(() => {
    const base = [...taskTypes];
    if (currentTypeValue && !base.some(o => o.code === currentTypeValue)) {
      base.push({ code: currentTypeValue, name: currentTypeValue });
    }
    return base;
  }, [taskTypes, currentTypeValue]);
  const tagOptions = useMemo(() => allTaskTags(tagRecordsOf(tasks)), [tasks, optionsVersion]);
  const descendantIds = useMemo(() => {
    const result = new Set<string>();
    if (mode !== 'edit' || !task) return result;
    const children = new Map<string, string[]>();
    for (const item of tasks) {
      if (item.parentId == null) continue;
      const list = children.get(item.parentId) ?? [];
      list.push(item.id);
      children.set(item.parentId, list);
    }
    result.add(task.id);
    const stack = [task.id];
    while (stack.length) {
      const cur = stack.pop()!;
      for (const childId of children.get(cur) ?? []) {
        if (result.has(childId)) continue;
        result.add(childId);
        stack.push(childId);
      }
    }
    return result;
  }, [mode, task, tasks]);
  const parentOptions = useMemo(() => {
    const sorted = [...tasks].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
    if (mode !== 'edit' || !task) return sorted;
    return sorted.filter(item => (
      item.id === task.parentId
      || (!descendantIds.has(item.id) && canCreateChildHint(identity, item, tasks))
    ));
  }, [tasks, mode, task, descendantIds, identity]);
  const showRootParentOption = mode === 'create' || canCreateRootHint(identity) || (task?.parentId == null);

  useEffect(() => {
    setError('');
    setNotice('');
    setConflict('');
  }, [tab]);

  const setField = (key: keyof FormState, value: string) => setForm(f => ({ ...f, [key]: value }));

  const selectedTags = splitTaskTags(form.taskTag);
  const tagList = [...new Set([...tagOptions, ...selectedTags])];
  const selectedCoOwners = splitCoOwners(form.coOwners);
  const coOwnerOptions = Array.from(new Set([...assignable.map(u => u.name), ...selectedCoOwners]));
  const parentLabel = useMemo(() => {
    if (!task || task.parentId == null) return tr('team.drawer.parentRoot');
    const parent = tasks.find(item => item.id === task.parentId);
    return parent ? `${parent.code} · ${parent.name}` : `#${task.parentId}`;
  }, [task, tasks]);

  const toggleCoOwner = (name: string) => {
    setForm(f => {
      const names = splitCoOwners(f.coOwners);
      const next = names.includes(name) ? names.filter(item => item !== name) : [...names, name];
      return { ...f, coOwners: next.join(',') };
    });
  };

  const toggleTag = (tag: string) => setForm(f => {
    const tags = new Set(splitTaskTags(f.taskTag));
    if (tags.has(tag)) tags.delete(tag);
    else tags.add(tag);
    return { ...f, taskTag: joinTaskTags([...tags]) };
  });

  const commitNewTag = () => {
    const tag = newTag.trim();
    if (!tag) return;
    addCustomTaskTag(tag);
    setForm(f => {
      const tags = new Set(splitTaskTags(f.taskTag));
      tags.add(tag);
      return { ...f, taskTag: joinTaskTags([...tags]) };
    });
    setNewTag('');
    setAddingTag(false);
  };

  /** 删除标签：逐任务经 PATCH 从有该标签的团队任务上移除（受服务端权限约束）。 */
  const removeTag = async (tag: string) => {
    if (!window.confirm(tr('detail.deleteTagConfirm', { tag }))) return;
    if (!online) {
      setError(tr('team.offlineWrite'));
      return;
    }
    const targets = tasks.filter(t => splitTaskTags(t.taskTag).includes(tag));
    setBusy(true);
    setError('');
    setNotice('');
    let updated = 0;
    let failed = 0;
    for (const target of targets) {
      const latest = (await getTeamDb().teamTasks.get(target.id)) ?? target;
      if (!splitTaskTags(latest.taskTag).includes(tag)) continue;
      try {
        const nextTag = joinTaskTags(splitTaskTags(latest.taskTag).filter(x => x !== tag));
        await patchTeamTask(latest.id, { base_rev: latest.rev, task_tag: nextTag || null } as TaskPatchPayload);
        updated++;
      } catch (err) {
        if (err instanceof ApiRequestError && err.status === 409 && err.payload?.task) {
          await applyTaskResponse(err.payload.task as TeamTaskDto);
          failed++;
        } else if (err instanceof ApiRequestError && err.status === 401) {
          failed += targets.length - updated - failed;
          break;
        } else {
          failed++;
        }
      }
    }
    if (failed === 0) removeCustomTaskTag(tag);
    setForm(f => ({ ...f, taskTag: joinTaskTags(splitTaskTags(f.taskTag).filter(x => x !== tag)) }));
    setBusy(false);
    setNotice(failed > 0
      ? tr('team.drawer.tagDeletePartial', { updated: String(updated), failed: String(failed) })
      : tr('team.drawer.tagDeleted'));
  };

  useEffect(() => {
    if (!task) return;
    setBaseRev(task.rev);
  }, [task?.rev]);

  const refreshHistoryKey = `${task?.id ?? ''}:${baseRev}`;

  const save = useCallback(async () => {
    const messages: string[] = [];
    const taskId = form.taskId.trim();
    const name = form.name.trim();
    if (!taskId) messages.push(tr('validation.taskIdRequired'));
    if (!name) messages.push(tr('validation.nameRequired'));
    if (Array.from(name).length > 200) messages.push(tr('team.validation.nameTooLong'));
    if (mode === 'create' && ownerId === '') messages.push(tr('validation.ownerRequired'));
    if (form.workload !== '' && (Number.isNaN(Number(form.workload)) || Number(form.workload) < 0)) {
      messages.push(tr('team.validation.badWorkload'));
    }
    const limits: Array<[string, string, number]> = [
      ['taskId', taskId, 100],
      ['taskType', form.taskType.trim(), 64],
      ['taskTag', form.taskTag.trim(), 500],
      ['coOwner', form.coOwners.trim(), 500],
      ['progress', form.progress, 5000],
      ['riskNext', form.riskNext, 5000],
      ['deliverable', form.deliverable, 5000],
    ];
    for (const [field, value, max] of limits) {
      if (Array.from(value).length > max) {
        messages.push(tr('team.drawer.fieldTooLong', { field: tr(`columns.${field}`), max: String(max) }));
      }
    }
    if (messages.length) {
      setError(messages.join('；'));
      return;
    }
    if (!online) {
      setError(tr('team.offlineWrite'));
      return;
    }
    const payload: Record<string, unknown> = {
      code: taskId,
      name,
      task_type: form.taskType.trim() || null,
      task_tag: form.taskTag.trim() || null,
      status: form.status,
      planned_date: form.plannedDate || null,
      actual_date: form.actualDate || null,
      workload: form.workload === '' ? null : Number(form.workload),
      co_owners: form.coOwners.trim() || null,
      progress: form.progress,
      risk_next: form.riskNext,
      deliverable: form.deliverable,
    };
    setBusy(true);
    setError('');
    setConflict('');
    try {
      if (mode === 'create' || !task) {
        const created = await createTeamTask({
          ...payload,
          parent_id: createParentId,
          ...(ownerId ? { owner_id: Number(ownerId) } : {}),
        } as TaskCreatePayload);
        onChanged?.(created);
        onClose();
        return;
      }
      let currentRev = baseRev;
      const nextParentId = editParentId === '' ? null : editParentId;
      if (nextParentId !== (task.parentId ?? null)) {
        const moved = await moveTeamTask(task.id, currentRev, nextParentId);
        currentRev = moved.rev;
        setBaseRev(currentRev);
        onChanged?.(moved);
      }
      const saved = await patchTeamTask(task.id, { base_rev: currentRev, ...payload } as TaskPatchPayload);
      setBaseRev(saved.rev);
      onChanged?.(saved);
      onClose();
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 409 && err.payload?.task) {
        const fresh = err.payload.task as TeamTaskDto;
        await applyTaskResponse(fresh);
        setBaseRev(fresh.rev);
        setConflict('任务已被他人修改，已载入最新版本并保留草稿，请确认后重新保存');
        onChanged?.(fresh);
      } else if (err instanceof ApiRequestError) {
        setError(err.message);
      } else {
        setError('保存失败');
      }
    } finally {
      setBusy(false);
    }
  }, [form, mode, ownerId, online, task, baseRev, editParentId, onChanged, onClose, createParentId]);

  const doArchive = async () => {
    if (!task) return;
    if (!online) {
      setError('服务不可用，写操作需在线');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await archiveTeamTask(task.id, baseRev);
      onClose();
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 409 && err.payload?.task) {
        const fresh = err.payload.task as TeamTaskDto;
        await applyTaskResponse(fresh);
        setBaseRev(fresh.rev);
        setConflict('任务已被他人修改，已载入最新版本，请重试');
      } else if (err instanceof ApiRequestError) {
        setError(err.message);
      } else {
        setError('归档失败');
      }
    } finally {
      setBusy(false);
      setConfirmArchive(false);
    }
  };

  return (
    <>
      <div className="tl-drawer-overlay">
        <div className="tl-drawer">
          <div className="tl-drawer-head">
            <div className="tl-grow" style={{ fontWeight: 600 }}>
              {mode === 'create' ? tr('actions.add') : `任务详情 · ${task?.code ?? ''}`}
            </div>
            <button className="tl-btn" onClick={onClose}>
              {tr('common.close')}
            </button>
          </div>
          {mode === 'edit' && task && (
            <div className="tm-drawer-tabs">
              <button
                className={'tl-btn' + (tab === 'detail' ? ' tl-btn--active' : '')}
                onClick={() => setTab('detail')}
              >
                详情
              </button>
              <button
                className={'tl-btn' + (tab === 'history' ? ' tl-btn--active' : '')}
                onClick={() => setTab('history')}
              >
                历史
              </button>
            </div>
          )}
          <div className="tl-drawer-body">
            {error && <div className="tl-notice tl-notice--error" style={{ marginBottom: 8 }}>{error}</div>}
            {conflict && <div className="tl-notice" style={{ marginBottom: 8 }}>{conflict}</div>}
            {notice && <div className="tl-notice" style={{ marginBottom: 8 }}>{notice}</div>}
            {tab === 'history' && mode === 'edit' && task ? (
              <div key={refreshHistoryKey}>
                <HistoryPanel taskId={task.id} users={users} />
              </div>
            ) : (
              <>
                {formField('id', (
                  <input
                    className="tl-input"
                    value={mode === 'edit' && task ? task.id : ''}
                    disabled
                    placeholder={mode === 'create' ? tr('team.drawer.taskIdAuto') : undefined}
                    title={mode === 'create' ? tr('team.drawer.taskIdAuto') : undefined}
                  />
                ))}
                {formField('parentId', mode === 'edit' ? (
                  editableHint ? (
                    <select
                      className="tl-select"
                      value={editParentId}
                      onChange={e => {
                        const nextParentId = e.target.value;
                        setEditParentId(nextParentId);
                        const nextParent = nextParentId ? tasks.find(item => item.id === nextParentId) : undefined;
                        setForm(f => {
                          const nextType = nextParent?.taskType
                            ? (taskTypeCode(nextParent.taskType) || nextParent.taskType.trim())
                            : f.taskType;
                          return {
                            ...f,
                            taskType: nextType,
                            taskId: suggestTeamTaskId(nextType, nextParentId || null, tasks, task?.id),
                          };
                        });
                      }}
                    >
                      {showRootParentOption && <option value="">{tr('team.drawer.parentRoot')}</option>}
                      {parentOptions.map(item => (
                        <option key={item.id} value={item.id}>
                          {item.code} · {item.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input className="tl-input" value={parentLabel} disabled />
                  )
                ) : (
                  <select
                    className="tl-select"
                    value={createParentId ?? ''}
                    onChange={e => {
                      const nextParent = e.target.value === '' ? null : e.target.value;
                      setCreateParentId(nextParent);
                      setForm(f => ({
                        ...f,
                        taskId: suggestTeamTaskId(f.taskType, nextParent, tasks),
                      }));
                    }}
                  >
                    <option value="">{tr('team.drawer.parentRoot')}</option>
                    {parentOptions.map(item => (
                      <option key={item.id} value={item.id}>
                        {item.code} · {item.name}
                      </option>
                    ))}
                  </select>
                ))}
                {formField('taskType', (
                  <select
                    className="tl-select"
                    value={currentTypeValue}
                    onChange={e => {
                      const nextType = e.target.value;
                      if (mode === 'create') {
                        setForm(f => ({
                          ...f,
                          taskType: nextType,
                          taskId: suggestTeamTaskId(nextType, createParentId, tasks),
                        }));
                      } else {
                        setField('taskType', nextType);
                      }
                    }}
                  >
                    {typeOptions.map(o => (
                      <option key={o.code} value={o.code}>
                        {o.name === o.code ? o.code : `${o.name}（${o.code}）`}
                      </option>
                    ))}
                  </select>
                ))}
                {formField('taskId', (
                  <input
                    className="tl-input"
                    value={form.taskId}
                    maxLength={100}
                    onChange={e => setField('taskId', e.target.value)}
                  />
                ))}
                {formField('name', (
                  <input
                    className="tl-input"
                    value={form.name}
                    maxLength={200}
                    onChange={e => setField('name', e.target.value)}
                  />
                ))}
                {formField('owner', mode === 'create' ? (
                  <select
                    id="tm-owner-select"
                    className="tl-select"
                    value={ownerId}
                    onChange={e => setOwnerId(e.target.value)}
                  >
                    {identity.role === 'system_admin' && <option value="">{tr('team.drawer.selectOwner')}</option>}
                    {identity.role !== 'system_admin' && (
                      <option value={String(identity.userId)}>{displayUserName(identity.name, identity.role)}（我）</option>
                    )}
                    {assignable
                      .filter(u => identity.role === 'system_admin' || u.id !== identity.userId)
                      .map(u => (
                        <option key={u.id} value={String(u.id)}>
                          {displayUserName(u.name, u.role)}
                        </option>
                      ))}
                  </select>
                ) : (
                  <div className="tm-inline">
                    <input
                      className="tl-input"
                      style={{ flex: 1 }}
                      value={task ? userName(users, task.ownerId) : ''}
                      disabled
                    />
                    {task && editableHint && (
                      <button
                        type="button"
                        className="tl-btn"
                        onClick={() => setAssignOpen(true)}
                        disabled={!online}
                      >
                        指派
                      </button>
                    )}
                  </div>
                ))}
                {formField('coOwner', (
                  <div className="tm-multiselect">
                    <div
                      className={'tm-multiselect-control' + (coOwnerOpen ? ' tm-multiselect-control--open' : '')}
                      role="button"
                      tabIndex={0}
                      aria-expanded={coOwnerOpen}
                      onClick={() => setCoOwnerOpen(open => !open)}
                      onKeyDown={e => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setCoOwnerOpen(open => !open);
                        } else if (e.key === 'Escape') {
                          setCoOwnerOpen(false);
                        }
                      }}
                    >
                      {selectedCoOwners.length === 0 && (
                        <span className="tm-multiselect-placeholder">{tr('team.drawer.selectCoOwners')}</span>
                      )}
                      {selectedCoOwners.map(name => (
                        <span key={name} className="tm-multiselect-chip">
                          <span>{name}</span>
                          <button
                            type="button"
                            className="tm-multiselect-chip-del"
                            title={tr('detail.deleteCommonOwner')}
                            onClick={e => {
                              e.stopPropagation();
                              toggleCoOwner(name);
                            }}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                      <span className="tm-multiselect-arrow" aria-hidden="true">{coOwnerOpen ? '▴' : '▾'}</span>
                    </div>
                    {coOwnerOpen && (
                      <>
                        <div className="tm-multiselect-backdrop" onClick={() => setCoOwnerOpen(false)} />
                        <div className="tm-multiselect-menu" role="listbox" aria-multiselectable="true">
                          {coOwnerOptions.length === 0 && (
                            <div className="tm-multiselect-empty">{tr('team.drawer.noAssignable')}</div>
                          )}
                          {coOwnerOptions.map(name => (
                            <label key={name} className="tm-multiselect-option">
                              <input
                                type="checkbox"
                                checked={selectedCoOwners.includes(name)}
                                onChange={() => toggleCoOwner(name)}
                              />
                              <span>{name}</span>
                            </label>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                ))}
                {formField('status', (
                  <select className="tl-select" value={form.status} onChange={e => setField('status', e.target.value)}>
                    {TASK_STATUSES.map(s => (
                      <option key={s} value={s}>
                        {tr(`status.${s}`)}
                      </option>
                    ))}
                  </select>
                ))}
                {formField('plannedDate', (
                  <input
                    className="tl-input"
                    type="date"
                    value={form.plannedDate}
                    onChange={e => setField('plannedDate', e.target.value)}
                  />
                ))}
                {formField('actualDate', (
                  <input
                    className="tl-input"
                    type="date"
                    value={form.actualDate}
                    onChange={e => setField('actualDate', e.target.value)}
                  />
                ))}
                {formField('workload', (
                  <input
                    className="tl-input"
                    type="number"
                    min="0"
                    step="0.5"
                    value={form.workload}
                    onChange={e => setField('workload', e.target.value)}
                  />
                ))}
                {formField('progress', (
                  <textarea
                    className="tl-input"
                    rows={3}
                    value={form.progress}
                    onChange={e => setField('progress', e.target.value)}
                  />
                ))}
                {formField('riskNext', (
                  <textarea
                    className="tl-input"
                    rows={3}
                    value={form.riskNext}
                    onChange={e => setField('riskNext', e.target.value)}
                  />
                ))}
                {formField('deliverable', (
                  <textarea
                    className="tl-input"
                    rows={2}
                    value={form.deliverable}
                    onChange={e => setField('deliverable', e.target.value)}
                  />
                ))}
                {formField('taskTag', (
                  <>
                    <div style={{ ...INLINE_ROW_STYLE, marginTop: 0 }}>
                      {tagList.map(tag => (
                        <span key={tag} className="tl-tag-chip">
                          <button
                            type="button"
                            className={'tl-btn' + (selectedTags.includes(tag) ? ' tl-btn--primary' : '')}
                            style={CHIP_STYLE}
                            onClick={() => toggleTag(tag)}
                          >
                            {tag}
                          </button>
                          <button
                            type="button"
                            className="tl-tag-del"
                            title={tr('detail.deleteTag')}
                            onClick={() => void removeTag(tag)}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                      <button
                        type="button"
                        className="tl-btn"
                        style={CHIP_STYLE}
                        onClick={() => setAddingTag(v => !v)}
                      >
                        {'＋ ' + tr('detail.addTag')}
                      </button>
                    </div>
                    {addingTag && (
                      <div style={INLINE_ROW_STYLE}>
                        <input
                          className="tl-input"
                          style={{ flex: 1 }}
                          placeholder={tr('detail.tagName')}
                          value={newTag}
                          onChange={e => setNewTag(e.target.value)}
                          onKeyDown={e => { if (e.key === 'Enter') commitNewTag(); }}
                        />
                        <button type="button" className="tl-btn tl-btn--primary" onClick={commitNewTag}>
                          {tr('common.confirm')}
                        </button>
                        <button
                          type="button"
                          className="tl-btn"
                          onClick={() => { setAddingTag(false); setNewTag(''); }}
                        >
                          {tr('common.cancel')}
                        </button>
                      </div>
                    )}
                  </>
                ))}
                {formField('lastUpdated', (
                  <input
                    className="tl-input"
                    type="date"
                    value={mode === 'edit' && task?.updatedAt ? task.updatedAt.slice(0, 10) : ''}
                    disabled
                    placeholder={mode === 'create' ? tr('team.drawer.lastUpdatedAuto') : undefined}
                    title={tr('team.drawer.lastUpdatedAuto')}
                  />
                ))}
                <div className="tm-inline" style={{ justifyContent: 'flex-end' }}>
                  <button className="tl-btn" onClick={onClose}>{tr('common.cancel')}</button>
                  {mode === 'edit' && task && editableHint && (
                    <>
                      {!confirmArchive ? (
                        <button
                          className="tl-btn tl-btn--danger"
                          onClick={() => setConfirmArchive(true)}
                          disabled={busy || !online}
                        >
                          归档任务
                        </button>
                      ) : (
                        <>
                          <button
                            className="tl-btn tl-btn--danger"
                            onClick={doArchive}
                            disabled={busy || !online}
                          >
                            确认归档（含全部子任务）
                          </button>
                          <button className="tl-btn" onClick={() => setConfirmArchive(false)}>
                            取消
                          </button>
                        </>
                      )}
                    </>
                  )}
                  <button
                    className="tl-btn tl-btn--primary"
                    onClick={save}
                    disabled={busy || !online}
                    title={!online ? tr('team.offlineWrite') : undefined}
                  >
                    {busy ? '处理中…' : mode === 'create' ? tr('common.save') : '保存修改'}
                  </button>
                </div>
                {mode === 'edit' && (
                  <span className="tm-muted">写操作需在线；负责人变更通过“指派”完成并写入审计。</span>
                )}
              </>
            )}
          </div>
        </div>
      </div>
      {assignOpen && task && (
        <AssignModal
          task={{ ...task, rev: baseRev }}
          identity={identity}
          online={online}
          onClose={() => setAssignOpen(false)}
          onAssigned={updated => {
            setBaseRev(updated.rev);
            setAssignOpen(false);
            setNotice('负责人已更新');
            onChanged?.(updated);
          }}
        />
      )}
    </>
  );
}
