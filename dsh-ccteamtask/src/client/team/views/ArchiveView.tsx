import React, { useCallback, useEffect, useState } from 'react';
import { ApiRequestError } from '../../api';
import type { Identity } from '../../auth/tokenStore';
import { applyTaskResponse, fetchArchive, getCachedUsers, restoreTeamTask, type UserSummary } from '../../teamStore';
import type { TeamTaskDto } from '../../db';
import { HistoryPanel } from './TaskDrawer';

interface Props {
  identity: Identity;
  online: boolean;
}

function ownerName(users: readonly UserSummary[], id: number): string {
  const hit = users.find(u => u.id === id);
  if (!hit) return `用户#${id}`;
  return hit.status === 'deleted' ? `${hit.name}（已删除）` : hit.name;
}

function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

export function ArchiveView({ identity, online }: Props) {
  const [tasks, setTasks] = useState<TeamTaskDto[] | null>(null);
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [historyTask, setHistoryTask] = useState<TeamTaskDto | null>(null);

  const load = useCallback(async () => {
    if (!online) {
      setError('服务不可用，无法加载归档列表');
      return;
    }
    setError('');
    try {
      const list = await fetchArchive();
      setTasks(list);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status !== 401) setError(err.message);
    }
  }, [online]);

  useEffect(() => {
    void load();
    getCachedUsers().then(setUsers).catch(() => undefined);
  }, [load]);

  const restore = async (task: TeamTaskDto) => {
    setBusyId(task.id);
    setNotice(null);
    try {
      const restored = await restoreTeamTask(task.id, task.rev);
      setNotice({ text: `已恢复 ${restored.code}` });
      await load();
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 409 && err.payload?.task) {
        await applyTaskResponse(err.payload.task as TeamTaskDto);
        setNotice({ text: '任务已被他人修改，已刷新，请重试', error: true });
        await load();
      } else if (err instanceof ApiRequestError && err.status !== 401) {
        setNotice({ text: err.message, error: true });
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="tm-page">
      {!online && <div className="tm-banner tm-banner--warn">服务不可用，归档列表需要在线读取。</div>}
      <div className="tl-toolbar">
        <button className="tl-btn" onClick={() => void load()} disabled={!online}>
          刷新
        </button>
        <span className="tl-grow" />
        <span className="tm-muted">当前用户 {identity.name} · 仅显示有权恢复的归档任务</span>
      </div>
      {error && <div className="tl-notice tl-notice--error" style={{ margin: '8px 12px' }}>{error}</div>}
      {notice && (
        <div className={notice.error ? 'tl-notice tl-notice--error' : 'tl-notice'} style={{ margin: '8px 12px' }}>
          {notice.text}
        </div>
      )}
      <div className="tm-scroll" style={{ paddingTop: 8 }}>
        {tasks === null ? (
          <div className="tl-empty">正在加载…</div>
        ) : tasks.length === 0 ? (
          <div className="tl-empty">暂无归档任务</div>
        ) : (
          <table className="tm-table">
            <thead>
              <tr>
                <th style={{ width: 110 }}>任务ID</th>
                <th>名称</th>
                <th style={{ width: 110 }}>负责人</th>
                <th style={{ width: 90 }}>状态</th>
                <th style={{ width: 170 }}>归档时间</th>
                <th style={{ width: 170 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {tasks.map(task => (
                <tr key={task.id}>
                  <td>{task.code}</td>
                  <td>{task.name}</td>
                  <td>{ownerName(users, task.ownerId)}</td>
                  <td>{task.status}</td>
                  <td>{formatTime(task.deletedAt)}</td>
                  <td>
                    <div className="tm-row-actions">
                      <button
                        className="tl-btn tl-btn--primary"
                        disabled={busyId === task.id || !online}
                        onClick={() => void restore(task)}
                      >
                        {busyId === task.id ? '恢复中…' : '恢复'}
                      </button>
                      <button className="tl-btn" onClick={() => setHistoryTask(task)}>
                        历史
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {historyTask && (
        <div className="tl-modal-overlay">
          <div className="tl-modal" style={{ width: 720, maxWidth: '92vw' }}>
            <div className="tl-modal-head">
              <div className="tl-grow">任务历史 · {historyTask.code}</div>
              <button className="tl-btn" onClick={() => setHistoryTask(null)}>
                关闭
              </button>
            </div>
            <div className="tl-modal-body" style={{ maxHeight: '65vh', overflow: 'auto' }}>
              <HistoryPanel taskId={historyTask.id} users={users} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
