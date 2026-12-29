import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiRequestError } from '../../api';
import type { Identity } from '../../auth/tokenStore';
import { displayUserName } from '../../userDisplay';
import {
  applyTaskResponse,
  fetchArchive,
  getCachedUsers,
  purgeTeamTask,
  restoreTeamTask,
  type UserSummary,
} from '../../teamStore';
import {
  db,
  purgePersonalArchive,
  restorePersonalArchive,
  type ArchivedPersonalTask,
  type TeamTaskDto,
} from '../../db';
import { useLiveQuery } from '../../hooks';
import { HistoryPanel } from './TaskDrawer';

interface Props {
  identity: Identity;
  online: boolean;
}

type ArchiveRow =
  | {
      source: 'team';
      id: string;
      code: string;
      name: string;
      owner: string;
      status: string;
      archivedAt: string | null;
      teamTask: TeamTaskDto;
    }
  | {
      source: 'personal';
      id: string;
      code: string;
      name: string;
      owner: string;
      status: string;
      archivedAt: string;
      archived: ArchivedPersonalTask;
    };

function ownerName(users: readonly UserSummary[], id: number): string {
  const hit = users.find(u => u.id === id);
  if (!hit) return `用户#${id}`;
  const name = displayUserName(hit.name, hit.role);
  return hit.status === 'deleted' ? `${name}（已删除）` : name;
}

function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

export function ArchiveView({ identity, online }: Props) {
  const [teamTasks, setTeamTasks] = useState<TeamTaskDto[]>([]);
  const [teamLoading, setTeamLoading] = useState(true);
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [historyTask, setHistoryTask] = useState<TeamTaskDto | null>(null);
  const personalArchive = useLiveQuery(() => db.archive.toArray(), []) ?? [];

  const load = useCallback(async () => {
    if (!online) {
      setTeamTasks([]);
      setTeamLoading(false);
      setError('');
      return;
    }
    setTeamLoading(true);
    setError('');
    try {
      const list = await fetchArchive();
      setTeamTasks(list);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status !== 401) setError(err.message);
    } finally {
      setTeamLoading(false);
    }
  }, [online]);

  useEffect(() => {
    void load();
    getCachedUsers().then(setUsers).catch(() => undefined);
  }, [load]);

  const rows = useMemo<ArchiveRow[]>(() => {
    const teamRows: ArchiveRow[] = teamTasks.map(task => ({
      source: 'team',
      id: task.id,
      code: task.code,
      name: task.name,
      owner: ownerName(users, task.ownerId),
      status: task.status,
      archivedAt: task.deletedAt,
      teamTask: task,
    }));
    const personalRows: ArchiveRow[] = personalArchive.map(row => ({
      source: 'personal',
      id: row.task.id,
      code: row.task.taskId,
      name: row.task.name,
      owner: row.task.owner || '—',
      status: row.task.status,
      archivedAt: row.archivedAt,
      archived: row,
    }));
    return [...teamRows, ...personalRows].sort((a, b) =>
      (b.archivedAt ?? '').localeCompare(a.archivedAt ?? ''),
    );
  }, [teamTasks, users, personalArchive]);

  const restore = async (row: ArchiveRow) => {
    const key = `${row.source}:${row.id}:restore`;
    setBusyKey(key);
    setNotice(null);
    try {
      if (row.source === 'team') {
        const restored = await restoreTeamTask(row.teamTask.id, row.teamTask.rev);
        setNotice({ text: `已恢复 ${restored.code}` });
        await load();
      } else {
        const count = await restorePersonalArchive(row.id);
        setNotice({ text: count > 1 ? `已恢复 ${row.code}（共 ${count} 个任务）` : `已恢复 ${row.code}` });
      }
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 409 && err.payload?.task) {
        await applyTaskResponse(err.payload.task as TeamTaskDto);
        setNotice({ text: '任务已被他人修改，已刷新，请重试', error: true });
        await load();
      } else if (err instanceof ApiRequestError && err.status !== 401) {
        setNotice({ text: err.message, error: true });
      } else if (err instanceof Error) {
        setNotice({ text: err.message, error: true });
      }
    } finally {
      setBusyKey(null);
    }
  };

  const purge = async (row: ArchiveRow) => {
    if (row.source === 'team' && !online) return;
    const confirmText =
      row.source === 'team'
        ? `确认彻底删除归档任务 ${row.code}？将永久删除该任务及同次归档的全部子任务，不可恢复。`
        : `确认彻底删除归档任务 ${row.code}？将连同其全部归档子任务永久删除，不可恢复。`;
    if (!window.confirm(confirmText)) return;
    const key = `${row.source}:${row.id}:purge`;
    setBusyKey(key);
    setNotice(null);
    try {
      if (row.source === 'team') {
        const result = await purgeTeamTask(row.teamTask.id, row.teamTask.rev);
        setNotice({ text: `已彻底删除 ${result.code}（共 ${result.purgedCount} 个任务）` });
        await load();
      } else {
        const count = await purgePersonalArchive(row.id);
        setNotice({ text: `已彻底删除 ${row.code}（共 ${count} 个任务）` });
      }
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 409 && err.payload?.task) {
        await applyTaskResponse(err.payload.task as TeamTaskDto);
        setNotice({ text: '任务已被他人修改，已刷新，请重试', error: true });
        await load();
      } else if (err instanceof ApiRequestError && err.status !== 401) {
        setNotice({ text: err.message, error: true });
      } else if (err instanceof Error) {
        setNotice({ text: err.message, error: true });
      }
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="tm-page">
      {!online && (
        <div className="tm-banner tm-banner--warn">服务不可用，仅显示个人台账归档任务，团队归档需在线读取。</div>
      )}
      <div className="tl-toolbar">
        <button className="tl-btn" onClick={() => void load()} disabled={!online || teamLoading}>
          刷新
        </button>
        <span className="tl-grow" />
        <span className="tm-muted">
          当前用户 {displayUserName(identity.name, identity.role)} · 仅显示有权恢复的团队归档任务；个人归档保存在本机
        </span>
      </div>
      {error && <div className="tl-notice tl-notice--error" style={{ margin: '8px 12px' }}>{error}</div>}
      {notice && (
        <div className={notice.error ? 'tl-notice tl-notice--error' : 'tl-notice'} style={{ margin: '8px 12px' }}>
          {notice.text}
        </div>
      )}
      <div className="tm-scroll" style={{ paddingTop: 8 }}>
        {rows.length === 0 && online && teamLoading && personalArchive.length === 0 ? (
          <div className="tl-empty">正在加载…</div>
        ) : rows.length === 0 ? (
          <div className="tl-empty">暂无归档任务</div>
        ) : (
          <table className="tm-table">
            <thead>
              <tr>
                <th style={{ width: 96 }}>任务来源</th>
                <th style={{ width: 110 }}>任务ID</th>
                <th>名称</th>
                <th style={{ width: 110 }}>负责人</th>
                <th style={{ width: 90 }}>状态</th>
                <th style={{ width: 170 }}>归档时间</th>
                <th style={{ width: 240 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(row => {
                const rowPrefix = `${row.source}:${row.id}:`;
                const restoring = busyKey === `${rowPrefix}restore`;
                const purging = busyKey === `${rowPrefix}purge`;
                const teamOffline = row.source === 'team' && !online;
                return (
                  <tr key={`${row.source}:${row.id}`}>
                    <td>
                      <span className={`tl-chip tl-tone--${row.source === 'team' ? 'brand' : 'neutral'}`}>
                        {row.source === 'team' ? '团队台账' : '个人台账'}
                      </span>
                    </td>
                    <td>{row.code}</td>
                    <td>{row.name}</td>
                    <td>{row.owner}</td>
                    <td>{row.status}</td>
                    <td>{formatTime(row.archivedAt)}</td>
                    <td>
                      <div className="tm-row-actions">
                        <button
                          className="tl-btn tl-btn--primary"
                          disabled={busyKey !== null || teamOffline}
                          onClick={() => void restore(row)}
                        >
                          {restoring ? '恢复中…' : '恢复'}
                        </button>
                        {row.source === 'team' && (
                          <button className="tl-btn" onClick={() => setHistoryTask(row.teamTask)}>
                            历史
                          </button>
                        )}
                        <button
                          className="tl-btn"
                          disabled={busyKey !== null || teamOffline}
                          onClick={() => void purge(row)}
                        >
                          {purging ? '彻底删除中…' : '彻底删除'}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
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
