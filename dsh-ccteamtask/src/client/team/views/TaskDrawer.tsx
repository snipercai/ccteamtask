import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiRequestError } from '../../api';
import type { Identity } from '../../auth/tokenStore';
import type { TeamTaskDto } from '../../db';
import {
  applyTaskResponse,
  archiveTeamTask,
  createTeamTask,
  fetchHistory,
  patchTeamTask,
  type HistoryEntry,
  type TaskCreatePayload,
  type TaskPatchPayload,
  type UserSummary,
} from '../../teamStore';
import { canModifyHint } from '../perm';
import { AssignModal } from './AssignModal';

const TEAM_STATUSES = ['待启动', '进行中', '已完成', '暂停', '取消'];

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
  return hit.status === 'deleted' ? `${hit.name}（已删除）` : hit.name;
}

function formatValue(field: string, value: unknown, users: readonly UserSummary[]): string {
  if (value === null || value === undefined || value === '') return '—';
  if (field === 'owner_id' && typeof value === 'number') return userName(users, value);
  if (typeof value === 'boolean') return value ? '是' : '否';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/** 历史面板：字段｜修改前｜修改后｜操作人｜时间（供抽屉与归档视图共用）。 */
export function HistoryPanel({ taskId, users }: { taskId: number; users: readonly UserSummary[] }) {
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
  parentId?: number | null;
  tasks: readonly TeamTaskDto[];
  users: readonly UserSummary[];
  identity: Identity;
  online: boolean;
  onClose: () => void;
  onChanged?: (task: TeamTaskDto) => void;
}

interface FormState {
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

export function TaskDrawer(props: Props) {
  const { mode, task, parentId, tasks, users, identity, online, onClose, onChanged } = props;
  const [form, setForm] = useState<FormState>(() => (mode === 'edit' && task ? formFromTask(task) : EMPTY_FORM));
  const [baseRev, setBaseRev] = useState<number>(task?.rev ?? 0);
  const [tab, setTab] = useState<'detail' | 'history'>('detail');
  const [ownerId, setOwnerId] = useState<string>(() => {
    if (identity.role === 'system_admin') return '';
    return String(identity.userId);
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [conflict, setConflict] = useState('');
  const [assignOpen, setAssignOpen] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);

  const assignable = useMemo(
    () => users.filter(u => u.status === 'active' && u.role !== 'system_admin'),
    [users],
  );
  const editableHint = mode === 'edit' && task ? canModifyHint(identity, task, tasks) : true;

  useEffect(() => {
    setError('');
    setNotice('');
    setConflict('');
  }, [tab]);

  const setField = (key: keyof FormState, value: string) => setForm(f => ({ ...f, [key]: value }));

  useEffect(() => {
    if (!task) return;
    setBaseRev(task.rev);
  }, [task?.rev]);

  const refreshHistoryKey = `${task?.id ?? ''}:${baseRev}`;

  const save = useCallback(async () => {
    if (!form.name.trim()) {
      setError('任务名称不能为空');
      return;
    }
    if (mode === 'create' && ownerId === '') {
      setError('请选择负责人');
      return;
    }
    if (form.workload !== '' && (Number.isNaN(Number(form.workload)) || Number(form.workload) < 0)) {
      setError('工时必须为非负数');
      return;
    }
    if (!online) {
      setError('服务不可用，写操作需在线');
      return;
    }
    const payload: Record<string, unknown> = {
      name: form.name.trim(),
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
          parent_id: parentId ?? null,
          ...(ownerId ? { owner_id: Number(ownerId) } : {}),
        } as TaskCreatePayload);
        onChanged?.(created);
        onClose();
        return;
      }
      const saved = await patchTeamTask(task.id, { base_rev: baseRev, ...payload } as TaskPatchPayload);
      setBaseRev(saved.rev);
      setNotice('已保存');
      onChanged?.(saved);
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
  }, [form, mode, ownerId, online, parentId, task, baseRev, onChanged, onClose]);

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
              {mode === 'create' ? (parentId ? '新建子任务' : '新建根任务') : `任务详情 · ${task?.code ?? ''}`}
            </div>
            <button className="tl-btn" onClick={onClose}>
              关闭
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
              <div className="tm-form">
                {mode === 'edit' && task && (
                  <>
                    <div className="tm-form-row">
                      <label>任务ID</label>
                      <span>{task.code}</span>
                    </div>
                    <div className="tm-form-row">
                      <label>版本</label>
                      <span>rev {baseRev}</span>
                    </div>
                    <div className="tm-form-row">
                      <label>负责人</label>
                      <div className="tm-inline">
                        <span>{userName(users, task.ownerId)}</span>
                        {editableHint && (
                          <button
                            className="tl-btn"
                            onClick={() => setAssignOpen(true)}
                            disabled={!online}
                          >
                            指派
                          </button>
                        )}
                      </div>
                    </div>
                  </>
                )}
                {mode === 'create' && (
                  <div className="tm-form-row">
                    <label htmlFor="tm-owner-select">负责人</label>
                    <select
                      id="tm-owner-select"
                      className="tl-select"
                      value={ownerId}
                      onChange={e => setOwnerId(e.target.value)}
                    >
                      {identity.role === 'system_admin' && <option value="">请选择负责人</option>}
                      {identity.role !== 'system_admin' && (
                        <option value={String(identity.userId)}>{identity.name}（我）</option>
                      )}
                      {assignable
                        .filter(u => identity.role === 'system_admin' || u.id !== identity.userId)
                        .map(u => (
                          <option key={u.id} value={String(u.id)}>
                            {u.name}
                          </option>
                        ))}
                    </select>
                  </div>
                )}
                <div className="tm-form-row">
                  <label htmlFor="tm-name">名称</label>
                  <input
                    id="tm-name"
                    className="tl-input"
                    value={form.name}
                    maxLength={200}
                    onChange={e => setField('name', e.target.value)}
                  />
                </div>
                <div className="tm-form-row">
                  <label htmlFor="tm-type">任务类型</label>
                  <input
                    id="tm-type"
                    className="tl-input"
                    value={form.taskType}
                    placeholder="如 DS"
                    onChange={e => setField('taskType', e.target.value)}
                  />
                </div>
                <div className="tm-form-row">
                  <label htmlFor="tm-tag">任务标签</label>
                  <input
                    id="tm-tag"
                    className="tl-input"
                    value={form.taskTag}
                    placeholder="多个标签用逗号分隔"
                    onChange={e => setField('taskTag', e.target.value)}
                  />
                </div>
                <div className="tm-form-row">
                  <label htmlFor="tm-status">状态</label>
                  <select
                    id="tm-status"
                    className="tl-select"
                    value={form.status}
                    onChange={e => setField('status', e.target.value)}
                  >
                    {TEAM_STATUSES.map(s => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="tm-form-row">
                  <label htmlFor="tm-planned">计划完成</label>
                  <input
                    id="tm-planned"
                    className="tl-input"
                    type="date"
                    value={form.plannedDate}
                    onChange={e => setField('plannedDate', e.target.value)}
                  />
                </div>
                <div className="tm-form-row">
                  <label htmlFor="tm-actual">实际完成</label>
                  <input
                    id="tm-actual"
                    className="tl-input"
                    type="date"
                    value={form.actualDate}
                    onChange={e => setField('actualDate', e.target.value)}
                  />
                </div>
                <div className="tm-form-row">
                  <label htmlFor="tm-workload">工时</label>
                  <input
                    id="tm-workload"
                    className="tl-input"
                    type="number"
                    min="0"
                    step="0.5"
                    value={form.workload}
                    onChange={e => setField('workload', e.target.value)}
                  />
                </div>
                <div className="tm-form-row">
                  <label htmlFor="tm-coowners">协办人</label>
                  <input
                    id="tm-coowners"
                    className="tl-input"
                    value={form.coOwners}
                    onChange={e => setField('coOwners', e.target.value)}
                  />
                </div>
                <div className="tm-form-row tm-form-row--top">
                  <label htmlFor="tm-progress">进展</label>
                  <textarea
                    id="tm-progress"
                    className="tl-input"
                    rows={3}
                    value={form.progress}
                    onChange={e => setField('progress', e.target.value)}
                  />
                </div>
                <div className="tm-form-row tm-form-row--top">
                  <label htmlFor="tm-risk">风险/下一步</label>
                  <textarea
                    id="tm-risk"
                    className="tl-input"
                    rows={3}
                    value={form.riskNext}
                    onChange={e => setField('riskNext', e.target.value)}
                  />
                </div>
                <div className="tm-form-row tm-form-row--top">
                  <label htmlFor="tm-deliverable">交付物</label>
                  <textarea
                    id="tm-deliverable"
                    className="tl-input"
                    rows={2}
                    value={form.deliverable}
                    onChange={e => setField('deliverable', e.target.value)}
                  />
                </div>
                <div className="tm-inline">
                  <button className="tl-btn tl-btn--primary" onClick={save} disabled={busy || !online}>
                    {busy ? '处理中…' : mode === 'create' ? '创建任务' : '保存修改'}
                  </button>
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
                  <span className="tm-muted">写操作需在线；负责人变更通过“指派”完成并写入审计。</span>
                </div>
              </div>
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
