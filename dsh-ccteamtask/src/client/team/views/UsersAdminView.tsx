import React, { useCallback, useEffect, useState } from 'react';
import { ApiRequestError, api } from '../../api';
import type { Identity } from '../../auth/tokenStore';
import { refreshUsers, type HistoryEntry, type UserSummary } from '../../teamStore';
import { displayUserName } from '../../userDisplay';

interface Props {
  identity: Identity;
  online: boolean;
}

interface OneTimeToken {
  name: string;
  token: string;
}

const ROLE_LABELS: Record<string, string> = {
  system_admin: '系统管理员',
  task_admin: '任务管理员',
  task_owner: '任务负责人',
};

const STATUS_LABELS: Record<string, string> = {
  active: '启用',
  disabled: '禁用',
  deleted: '已删除',
};

const TOKEN_STATUS_LABELS: Record<string, string> = {
  active: '有效',
  disabled: '已禁用',
  none: '无 Token',
};

function roleTone(role: string): string {
  if (role === 'system_admin') return 'brand';
  if (role === 'task_admin') return 'done';
  return 'neutral';
}

function statusTone(status: string): string {
  if (status === 'active') return 'done';
  if (status === 'disabled') return 'warn';
  return 'cancel';
}

function tokenTone(status: string): string {
  if (status === 'active') return 'done';
  if (status === 'disabled') return 'warn';
  return 'cancel';
}

function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

export function UsersAdminView({ identity, online }: Props) {
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [audit, setAudit] = useState<HistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [oneTime, setOneTime] = useState<OneTimeToken | null>(null);
  const [copied, setCopied] = useState(false);
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState('task_owner');
  const [editId, setEditId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState('task_owner');

  const load = useCallback(async () => {
    if (!online) {
      setError('服务不可用，用户管理需要在线操作');
      setLoading(false);
      return;
    }
    setError('');
    try {
      const list = await refreshUsers();
      setUsers(list);
      const data = await api.get<{ audit: HistoryEntry[] }>('/api/v1/admin/audit', {
        entity_type: 'user',
        limit: 100,
      });
      setAudit(data.audit);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status !== 401) setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [online]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (key: string, action: () => Promise<void>, okText: string) => {
    setBusyKey(key);
    setError('');
    setNotice(null);
    try {
      await action();
      setNotice({ text: okText });
      await load();
    } catch (err) {
      if (err instanceof ApiRequestError && err.status !== 401) setNotice({ text: err.message, error: true });
    } finally {
      setBusyKey(null);
    }
  };

  const createUser = async () => {
    const name = newName.trim();
    if (!name) {
      setNotice({ text: '请输入用户名', error: true });
      return;
    }
    setBusyKey('create');
    setError('');
    setNotice(null);
    try {
      const data = await api.post<{ user: UserSummary; token: string }>('/api/v1/admin/users', {
        name,
        role: newRole,
      });
      setOneTime({ name: displayUserName(data.user.name, data.user.role), token: data.token });
      setCopied(false);
      setNewName('');
      setNotice({ text: `已创建用户 ${displayUserName(data.user.name, data.user.role)}` });
      await load();
    } catch (err) {
      if (err instanceof ApiRequestError && err.status !== 401) setNotice({ text: err.message, error: true });
    } finally {
      setBusyKey(null);
    }
  };

  const resetToken = (u: UserSummary) =>
    run(
      `reset-${u.id}`,
      async () => {
        const data = await api.post<{ user: UserSummary; token: string }>(`/api/v1/admin/users/${u.id}/token/reset`);
        setOneTime({ name: displayUserName(data.user.name, data.user.role), token: data.token });
        setCopied(false);
      },
      `已重置 ${displayUserName(u.name, u.role)} 的 Token，旧 Token 立即失效`,
    );

  const toggleToken = (u: UserSummary) =>
    u.tokenStatus === 'disabled'
      ? run(`token-${u.id}`, async () => {
          await api.post(`/api/v1/admin/users/${u.id}/token/enable`);
        }, `已启用 ${displayUserName(u.name, u.role)} 的 Token`)
      : run(`token-${u.id}`, async () => {
          await api.post(`/api/v1/admin/users/${u.id}/token/disable`);
        }, `已禁用 ${displayUserName(u.name, u.role)} 的 Token`);

  const deleteToken = (u: UserSummary) =>
    run(`token-${u.id}`, async () => {
      await api.delete(`/api/v1/admin/users/${u.id}/token`);
    }, `已删除 ${displayUserName(u.name, u.role)} 的 Token`);

  const setUserStatus = (u: UserSummary, status: 'active' | 'disabled') =>
    run(
      `status-${u.id}`,
      async () => {
        await api.patch(`/api/v1/admin/users/${u.id}`, { status });
      },
      `已${status === 'active' ? '启用' : '禁用'}用户 ${displayUserName(u.name, u.role)}`,
    );

  const deleteUser = (u: UserSummary) =>
    run(
      `delete-${u.id}`,
      async () => {
        await api.delete(`/api/v1/admin/users/${u.id}`);
      },
      `已删除用户 ${displayUserName(u.name, u.role)}（软删除）`,
    );

  const saveEdit = (u: UserSummary) =>
    run(
      `edit-${u.id}`,
      async () => {
        const nextName = editName.trim() || (u.role === 'system_admin' ? u.name : '');
        await api.patch(`/api/v1/admin/users/${u.id}`, { name: nextName, role: editRole });
        setEditId(null);
      },
      `已更新用户 ${displayUserName(u.name, u.role)}`,
    );

  const copyToken = async () => {
    if (!oneTime) return;
    try {
      await navigator.clipboard.writeText(oneTime.token);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  if (identity.role !== 'system_admin') {
    return <div className="tl-empty">仅系统管理员可访问用户管理</div>;
  }

  return (
    <div className="tm-page">
      {!online && <div className="tm-banner tm-banner--warn">服务不可用，用户管理需要在线操作。</div>}
      <div className="tl-toolbar">
        <strong>用户管理</strong>
        <span className="tm-muted">创建用户、分配角色并管理 Access Token</span>
        <span className="tl-grow" />
        <span className="tm-muted">当前管理员 {displayUserName(identity.name, identity.role)}</span>
        <button className="tl-btn" disabled={!online || loading} onClick={() => void load()}>
          刷新
        </button>
      </div>
      {(error || notice) && (
        <div className="tm-feedback">
          {error && <div className="tm-alert tm-alert--error">{error}</div>}
          {notice && (
            <div className={'tm-alert' + (notice.error ? ' tm-alert--error' : '')}>
              <span className="tm-alert-text">{notice.text}</span>
            </div>
          )}
        </div>
      )}
      <div className="tm-scroll" style={{ paddingTop: 8 }}>
        {loading ? (
          <div className="tl-empty">正在加载…</div>
        ) : (
          <>
            <div className="tm-card">
              <div className="tm-card-head">
                <span className="tm-card-title">创建用户</span>
              </div>
              <div className="tm-card-body tm-card-body--row">
                <input
                  className="tl-input"
                  placeholder="新用户名"
                  value={newName}
                  onChange={e => setNewName(e.target.value)}
                  style={{ width: 200 }}
                />
                <select className="tl-select" value={newRole} onChange={e => setNewRole(e.target.value)}>
                  <option value="task_owner">任务负责人</option>
                  <option value="task_admin">任务管理员</option>
                  <option value="system_admin">系统管理员</option>
                </select>
                <button className="tl-btn tl-btn--primary" onClick={() => void createUser()} disabled={!online || busyKey === 'create'}>
                  {busyKey === 'create' ? '创建中…' : '创建用户并生成 Token'}
                </button>
              </div>
            </div>

            <div className="tm-card">
              <div className="tm-card-head">
                <span className="tm-card-title">用户列表</span>
                <span className="tm-pill">{users.length}</span>
              </div>
              {users.length === 0 ? (
                <div className="tl-empty">暂无用户</div>
              ) : (
                <div className="tm-list-scroll" style={{ maxHeight: 'none' }}>
                  <table className="tm-table tm-table--fixed" style={{ minWidth: 1000 }}>
                    <colgroup>
                      <col style={{ width: '5%' }} />
                      <col style={{ width: '16%' }} />
                      <col style={{ width: '10%' }} />
                      <col style={{ width: '7%' }} />
                      <col style={{ width: '9%' }} />
                      <col style={{ width: '10%' }} />
                      <col style={{ width: '43%' }} />
                    </colgroup>
                    <thead>
                      <tr>
                        <th>ID</th>
                        <th>用户名</th>
                        <th>角色</th>
                        <th>状态</th>
                        <th>Token 状态</th>
                        <th>Token 前缀</th>
                        <th>操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {users.map(u => {
                        const editing = editId === u.id;
                        const deleted = u.status === 'deleted';
                        const tokenStatus = u.tokenStatus ?? 'none';
                        return (
                          <tr key={u.id}>
                            <td>{u.id}</td>
                            <td>
                              {editing ? (
                                <input
                                  className="tl-input"
                                  value={editName}
                                  placeholder={u.role === 'system_admin' ? '系统管理员（不修改请留空）' : ''}
                                  onChange={e => setEditName(e.target.value)}
                                  style={{ width: '100%', boxSizing: 'border-box' }}
                                />
                              ) : (
                                displayUserName(u.name, u.role)
                              )}
                            </td>
                            <td>
                              {editing ? (
                                <select
                                  className="tl-select"
                                  value={editRole}
                                  onChange={e => setEditRole(e.target.value)}
                                  style={{ width: '100%', boxSizing: 'border-box' }}
                                >
                                  <option value="task_owner">任务负责人</option>
                                  <option value="task_admin">任务管理员</option>
                                  <option value="system_admin">系统管理员</option>
                                </select>
                              ) : (
                                <span className={`tl-chip tl-tone--${roleTone(u.role)}`}>
                                  {ROLE_LABELS[u.role] ?? u.role}
                                </span>
                              )}
                            </td>
                            <td>
                              <span className={`tl-chip tl-tone--${statusTone(u.status)}`}>
                                {STATUS_LABELS[u.status] ?? u.status}
                              </span>
                            </td>
                            <td>
                              <span className={`tl-chip tl-tone--${tokenTone(tokenStatus)}`}>
                                {TOKEN_STATUS_LABELS[tokenStatus] ?? u.tokenStatus}
                              </span>
                            </td>
                            <td className="tm-cell-mono">{u.tokenPrefix ?? '—'}</td>
                            <td>
                              {editing ? (
                                <div className="tm-row-actions">
                                  <button className="tl-btn tl-btn--primary" onClick={() => void saveEdit(u)} disabled={busyKey === `edit-${u.id}`}>
                                    保存
                                  </button>
                                  <button className="tl-btn" onClick={() => setEditId(null)}>
                                    取消
                                  </button>
                                </div>
                              ) : deleted ? (
                                <span className="tm-muted">—</span>
                              ) : (
                                <div className="tm-actions-grid">
                                  <button
                                    className="tl-btn"
                                    disabled={!online}
                                    onClick={() => {
                                      setEditId(u.id);
                                      setEditName(u.role === 'system_admin' ? '' : u.name);
                                      setEditRole(u.role);
                                    }}
                                  >
                                    改名/角色
                                  </button>
                                  <button className="tl-btn" disabled={!online || busyKey === `reset-${u.id}`} onClick={() => void resetToken(u)}>
                                    重置Token
                                  </button>
                                  {tokenStatus !== 'none' && (
                                    <>
                                      <button className="tl-btn" disabled={!online || busyKey === `token-${u.id}`} onClick={() => void toggleToken(u)}>
                                        {tokenStatus === 'disabled' ? '启用Token' : '禁用Token'}
                                      </button>
                                      <button className="tl-btn" disabled={!online || busyKey === `token-${u.id}`} onClick={() => void deleteToken(u)}>
                                        删除Token
                                      </button>
                                    </>
                                  )}
                                  <button
                                    className="tl-btn"
                                    disabled={!online || busyKey === `status-${u.id}`}
                                    onClick={() => void setUserStatus(u, u.status === 'active' ? 'disabled' : 'active')}
                                  >
                                    {u.status === 'active' ? '禁用用户' : '启用用户'}
                                  </button>
                                  <button className="tl-btn tl-btn--danger" disabled={!online || busyKey === `delete-${u.id}`} onClick={() => void deleteUser(u)}>
                                    删除用户
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="tm-card">
              <div className="tm-card-head">
                <span className="tm-card-title">用户管理审计</span>
                <span className="tm-pill">{audit.length}</span>
                <span className="tm-muted">最近 100 条</span>
              </div>
              {audit.length === 0 ? (
                <div className="tl-empty">暂无审计记录</div>
              ) : (
                <div className="tm-list-scroll" style={{ maxHeight: 360 }}>
                  <table className="tm-table tm-table--fixed" style={{ minWidth: 760 }}>
                    <colgroup>
                      <col style={{ width: 160 }} />
                      <col style={{ width: 90 }} />
                      <col style={{ width: 120 }} />
                      <col style={{ width: 140 }} />
                      <col />
                    </colgroup>
                    <thead>
                      <tr>
                        <th>时间</th>
                        <th>操作人</th>
                        <th>动作</th>
                        <th>对象</th>
                        <th>变更</th>
                      </tr>
                    </thead>
                    <tbody>
                      {audit.map(a => (
                        <tr key={a.id}>
                          <td className="tm-cell-ellipsis" title={formatTime(a.at)}>{formatTime(a.at)}</td>
                          <td className="tm-cell-ellipsis">{a.actorName}</td>
                          <td className="tm-cell-ellipsis">{a.action}</td>
                          <td className="tm-cell-ellipsis" title={a.entityLabel ?? `#${a.entityId}`}>{a.entityLabel ?? `#${a.entityId}`}</td>
                          <td className="tm-cell-wrap">{a.changes ? JSON.stringify(a.changes) : a.note ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {oneTime && (
        <div className="tl-modal-overlay">
          <div className="tl-modal">
            <div className="tl-modal-head">
              <div className="tl-grow">一次性 Token · {oneTime.name}</div>
            </div>
            <div className="tl-modal-body">
              <div className="tm-alert tm-alert--error" style={{ marginBottom: 10 }}>
                请立即复制并安全保存；关闭后将无法再次查看明文。
              </div>
              <input
                className="tm-token"
                readOnly
                value={oneTime.token}
                onFocus={e => e.target.select()}
              />
              <div className="tm-inline" style={{ marginTop: 10 }}>
                <button className="tl-btn tl-btn--primary" onClick={() => void copyToken()}>
                  {copied ? '已复制' : '复制 Token'}
                </button>
                <button className="tl-btn" onClick={() => setOneTime(null)}>
                  我已保存，关闭
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
