import React, { useMemo, useState } from 'react';
import { ApiRequestError } from '../../api';
import type { Identity } from '../../auth/tokenStore';
import { getTeamDb, type TeamTaskDto } from '../../db';
import { useLiveQuery } from '../../hooks';
import {
  applyTaskResponse,
  archiveTeamTask,
  syncNow,
  type UserSummary,
} from '../../teamStore';
import { statusTone } from '../../types';
import { canCreateChildHint, canCreateRootHint, canModifyHint } from '../perm';
import { AssignModal } from './AssignModal';
import { TaskDrawer } from './TaskDrawer';

interface Props {
  identity: Identity;
  online: boolean;
}

interface FlatRow {
  task: TeamTaskDto;
  depth: number;
  hasChildren: boolean;
}

function ownerLabel(users: readonly UserSummary[], id: number): string {
  const hit = users.find(u => u.id === id);
  if (!hit) return `用户#${id}`;
  return hit.status === 'deleted' ? `${hit.name}（已删除）` : hit.name;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  return iso.slice(0, 10);
}

function sortByCode(a: TeamTaskDto, b: TeamTaskDto): number {
  return a.code.localeCompare(b.code, undefined, { numeric: true });
}

export function TeamLedgerView({ identity, online }: Props) {
  const records = useLiveQuery(() => getTeamDb().teamTasks.toArray(), []) ?? [];
  const users =
    useLiveQuery(async () => {
      const row = await getTeamDb().kv.get('users');
      return (row?.value as UserSummary[]) ?? [];
    }, []) ?? [];

  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const [drawer, setDrawer] = useState<{ mode: 'create' | 'edit'; parentId?: number | null; taskId?: number } | null>(null);
  const [assignTaskId, setAssignTaskId] = useState<number | null>(null);
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const byId = useMemo(() => new Map(records.map(t => [t.id, t])), [records]);
  const sorted = useMemo(() => [...records].sort(sortByCode), [records]);

  const { roots, childrenMap } = useMemo(() => {
    const map = new Map<number, TeamTaskDto[]>();
    const rootList: TeamTaskDto[] = [];
    for (const t of sorted) {
      if (t.parentId != null && byId.has(t.parentId)) {
        const list = map.get(t.parentId);
        if (list) list.push(t);
        else map.set(t.parentId, [t]);
      } else {
        rootList.push(t);
      }
    }
    return { roots: rootList, childrenMap: map };
  }, [sorted, byId]);

  const keyword = search.trim().toLowerCase();
  const visibleIds = useMemo(() => {
    if (!keyword) return null;
    const matched = new Set<number>();
    for (const t of records) {
      const name = t.name.toLowerCase();
      const code = t.code.toLowerCase();
      const owner = ownerLabel(users, t.ownerId).toLowerCase();
      const extra = `${t.taskTag ?? ''} ${t.status}`.toLowerCase();
      if (name.includes(keyword) || code.includes(keyword) || owner.includes(keyword) || extra.includes(keyword)) {
        matched.add(t.id);
      }
    }
    const visible = new Set<number>();
    for (const id of matched) {
      let cur = byId.get(id);
      const seen = new Set<number>();
      while (cur && !seen.has(cur.id)) {
        seen.add(cur.id);
        visible.add(cur.id);
        cur = cur.parentId != null ? byId.get(cur.parentId) : undefined;
      }
    }
    return visible;
  }, [keyword, records, users, byId]);

  const flatRows = useMemo(() => {
    const out: FlatRow[] = [];
    const walk = (list: TeamTaskDto[], depth: number) => {
      for (const t of list) {
        if (visibleIds && !visibleIds.has(t.id)) continue;
        const kids = childrenMap.get(t.id) ?? [];
        out.push({ task: t, depth, hasChildren: kids.length > 0 });
        if (keyword || !collapsed.has(t.id)) walk(kids, depth + 1);
      }
    };
    walk(roots, 0);
    return out;
  }, [roots, childrenMap, collapsed, visibleIds, keyword]);

  const toggle = (id: number) => {
    setCollapsed(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const refresh = async () => {
    setRefreshing(true);
    setNotice(null);
    try {
      await syncNow();
      setNotice({ text: '已同步最新团队数据' });
    } catch (err) {
      if (err instanceof ApiRequestError && err.status !== 401) setNotice({ text: err.message, error: true });
    } finally {
      setRefreshing(false);
    }
  };

  const doArchive = async (task: TeamTaskDto) => {
    if (!online) return;
    setNotice(null);
    try {
      await archiveTeamTask(task.id, task.rev);
      setConfirmId(null);
      setNotice({ text: `已归档 ${task.code}（含全部子任务）` });
    } catch (err) {
      setConfirmId(null);
      if (err instanceof ApiRequestError && err.status === 409 && err.payload?.task) {
        await applyTaskResponse(err.payload.task as TeamTaskDto);
        setNotice({ text: '任务已被他人修改，已刷新最新版本，请重试', error: true });
      } else if (err instanceof ApiRequestError && err.status !== 401) {
        setNotice({ text: err.message, error: true });
      }
    }
  };

  const drawerTask = drawer?.mode === 'edit' && drawer.taskId != null ? byId.get(drawer.taskId) : null;
  const assignTask = assignTaskId != null ? byId.get(assignTaskId) : null;

  return (
    <div className="tm-page">
      {!online && (
        <div className="tm-banner tm-banner--warn">
          服务不可用，当前为团队缓存只读视图，数据可能过期；写操作需在线。
        </div>
      )}
      <div className="tl-toolbar">
        <input
          className="tl-input"
          style={{ width: 200 }}
          placeholder="搜索名称 / 任务ID / 负责人"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
        <button className="tl-btn" onClick={refresh} disabled={refreshing || !online}>
          {refreshing ? '同步中…' : '刷新'}
        </button>
        {canCreateRootHint(identity) && (
          <button
            className="tl-btn tl-btn--primary"
            onClick={() => setDrawer({ mode: 'create', parentId: null })}
            disabled={!online}
          >
            新增根任务
          </button>
        )}
        <span className="tl-grow" />
        <span className="tm-muted">
          共 {records.length} 个任务 · 当前用户 {identity.name}
        </span>
      </div>
      {notice && (
        <div className={notice.error ? 'tl-notice tl-notice--error' : 'tl-notice'} style={{ margin: '8px 12px' }}>
          {notice.text}
        </div>
      )}
      <div className="tm-scroll" style={{ paddingTop: 8 }}>
        {flatRows.length === 0 ? (
          <div className="tl-empty">{keyword ? '没有匹配的任务' : '暂无团队任务'}</div>
        ) : (
          <table className="tm-table">
            <thead>
              <tr>
                <th style={{ width: 110 }}>任务ID</th>
                <th>名称</th>
                <th style={{ width: 100 }}>负责人</th>
                <th style={{ width: 80 }}>状态</th>
                <th style={{ width: 100 }}>计划完成</th>
                <th style={{ width: 100 }}>实际完成</th>
                <th style={{ width: 60 }}>工时</th>
                <th style={{ width: 150 }}>进展</th>
                <th style={{ width: 130 }}>最后更新</th>
                <th style={{ width: 230 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {flatRows.map(({ task, depth, hasChildren }) => (
                <tr key={task.id}>
                  <td>{task.code}</td>
                  <td>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, paddingLeft: depth * 16 }}>
                      {hasChildren ? (
                        <button
                          className="tl-btn"
                          style={{ padding: '0 4px', fontSize: 11 }}
                          onClick={() => toggle(task.id)}
                          title={collapsed.has(task.id) ? '展开' : '折叠'}
                        >
                          {collapsed.has(task.id) && !keyword ? '▸' : '▾'}
                        </button>
                      ) : (
                        <span style={{ display: 'inline-block', width: 18 }} />
                      )}
                      <button
                        className="tl-btn"
                        style={{ border: 'none', background: 'transparent', padding: '0 2px', fontWeight: depth === 0 ? 600 : 400 }}
                        onClick={() => setDrawer({ mode: 'edit', taskId: task.id })}
                      >
                        {task.name}
                      </button>
                    </span>
                  </td>
                  <td>{ownerLabel(users, task.ownerId)}</td>
                  <td>
                    <span className={`tm-pill tl-tone--${statusTone(task.status)}`}>{task.status}</span>
                  </td>
                  <td>{task.plannedDate ?? '—'}</td>
                  <td>{task.actualDate ?? '—'}</td>
                  <td>{task.workload ?? '—'}</td>
                  <td className="tm-cell-wrap">{task.progress || '—'}</td>
                  <td>{formatDate(task.updatedAt)}</td>
                  <td>
                    <div className="tm-row-actions">
                      <button className="tl-btn" onClick={() => setDrawer({ mode: 'edit', taskId: task.id })}>
                        详情
                      </button>
                      {canCreateChildHint(identity, task, records) && (
                        <button
                          className="tl-btn"
                          disabled={!online}
                          onClick={() => setDrawer({ mode: 'create', parentId: task.id })}
                        >
                          子任务
                        </button>
                      )}
                      {canModifyHint(identity, task, records) && (
                        <>
                          <button className="tl-btn" disabled={!online} onClick={() => setAssignTaskId(task.id)}>
                            指派
                          </button>
                          {confirmId === task.id ? (
                            <>
                              <button className="tl-btn tl-btn--danger" disabled={!online} onClick={() => doArchive(task)}>
                                确认归档
                              </button>
                              <button className="tl-btn" onClick={() => setConfirmId(null)}>
                                取消
                              </button>
                            </>
                          ) : (
                            <button className="tl-btn" disabled={!online} onClick={() => setConfirmId(task.id)}>
                              归档
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {drawer && (
        <TaskDrawer
          mode={drawer.mode}
          task={drawerTask}
          parentId={drawer.parentId ?? null}
          tasks={records}
          users={users}
          identity={identity}
          online={online}
          onClose={() => setDrawer(null)}
        />
      )}
      {assignTask && (
        <AssignModal
          task={assignTask}
          identity={identity}
          online={online}
          onClose={() => setAssignTaskId(null)}
          onAssigned={() => {
            setAssignTaskId(null);
            setNotice({ text: '负责人已更新' });
          }}
        />
      )}
    </div>
  );
}
