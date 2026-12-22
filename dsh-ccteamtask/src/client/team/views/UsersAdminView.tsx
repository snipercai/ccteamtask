import React, { useCallback, useEffect, useState } from 'react';
import { ApiRequestError, api } from '../../api';
import type { Identity } from '../../auth/tokenStore';
import { refreshUsers, type HistoryEntry, type UserSummary } from '../../teamStore';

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
      setOneTime({ name: data.user.name, token: data.token });
      setCopied(false);
      setNewName('');
      setNotice({ text: `已创建用户 ${data.user.name}` });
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
        setOneTime({ name: data.user.name, token: data.token });
        setCopied(false);
      },
      `已重置 ${u.name} 的 Token，旧 Token 立即失效`,
    );

  const toggleToken = (u: UserSummary) =>
    u.tokenStatus === 'disabled'
      ? run(`token-${u.id}`, async () => {
          await api.post(`/api/v1/admin/users/${u.id}/token/enable`);
        }, `已启用 ${u.name} 的 Token`)
      : run(`token-${u.id}`, async () => {
          await api.post(`/api/v1/admin/users/${u.id}/token/disable`);
        }, `已禁用 ${u.name} 的 Token`);

  const deleteToken = (u: UserSummary) =>
    run(`token-${u.id}`, async () => {
      await api.delete(`/api/v1/admin/users/${u.id}/token`);
    }, `已删除 ${u.name} 的 Token`);

  const setUserStatus = (u: UserSummary, status: 'active' | 'disabled') =>
    run(
      `status-${u.id}`,
      async () => {
        await api.patch(`/api/v1/admin/users/${u.id}`, { status });
      },
      `已${status === 'active' ? '启用' : '禁用'}用户 ${u.name}`,
    );

  const deleteUser = (u: UserSummary) =>
    run(
      `delete-${u.id}`,
      async () => {
        await api.delete(`/api/v1/admin/users/${u.id}`);
      },
      `已删除用户 ${u.name}（软删除）`,
    );

  const saveEdit = (u: UserSummary) =>
    run(
      `edit-${u.id}`,
      async () => {
        await api.patch(`/api/v1/admin/users/${u.id}`, { name: editName.trim(), role: editRole });
        setEditId(null);
      },
      `已更新用户 ${u.name}`,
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
        <input
          className="tl-input"
          placeholder="新用户名"
          value={newName}
          onChange={e => setNewName(e.target.value)}
          style={{ width: 160 }}
        />
        <select className="tl-select" value={newRole} onChange={e => setNewRole(e.target.value)}>
          <option value="task_owner">任务负责人</option>
          <option value="task_admin">任务管理员</option>
          <option value="system_admin">系统管理员</option>
        </select>
        <button className="tl-btn tl-btn--primary" onClick={() => void createUser()} disabled={!online || busyKey === 'create'}>
          {busyKey === 'create' ? '创建中…' : '创建用户并生成 Token'}
        </button>
        <button className="tl-btn" onClick={() => void load()} disabled={!online}>
          刷新
        </button>
        <span className="tl-grow" />
        <span className="tm-muted">当前管理员 {identity.name}</span>
      </div>
      {error && <div className="tl-notice tl-notice--error" style={{ margin: '8px 12px' }}>{error}</div>}
      {notice && (
        <div className={notice.error ? 'tl-notice tl-notice--error' : 'tl-notice'} style={{ margin: '8px 12px' }}>
          {notice.text}
        </div>
      )}
      <div className="tm-scroll" style={{ paddingTop: 8 }}>
        {loading ? (
          <div className="tl-empty">正在加载…</div>
        ) : (
          <>
            <table className="tm-table">
              <thead>
                <tr>
                  <th style={{ width: 50 }}>ID</th>
                  <th>用户名</th>
                  <th style={{ width: 110 }}>角色</th>
                  <th style={{ width: 80 }}>状态</th>
                  <th style={{ width: 110 }}>Token 状态</th>
                  <th style={{ width: 120 }}>Token 前缀</th>
                  <th style={{ width: 300 }}>操作</th>
                </tr>
              </thead>
              <tbody>
                {users.map(u => (
                  <tr key={u.id}>
                    <td>{u.id}</td>
                    <td>
                      {editId === u.id ? (
                        <div className="tm-inline">
                          <input className="tl-input" value={editName} onChange={e => setEditName(e.target.value)} style={{ width: 110 }} />
                          <select className="tl-select" value={editRole} onChange={e => setEditRole(e.target.value)}>
                            <option value="task_owner">任务负责人</option>
                            <option value="task_admin">任务管理员</option>
                            <option value="system_admin">系统管理员</option>
                          </select>
                          <button className="tl-btn tl-btn--primary" onClick={() => void saveEdit(u)} disabled={busyKey === `edit-${u.id}`}>
                            保存
                          </button>
                          <button className="tl-btn" onClick={() => setEditId(null)}>
                            取消
                          </button>
                        </div>
                      ) : (
                        u.name
                      )}
                    </td>
                    <td>{ROLE_LABELS[u.role] ?? u.role}</td>
                    <td>{STATUS_LABELS[u.status] ?? u.status}</td>
                    <td>{TOKEN_STATUS_LABELS[u.tokenStatus ?? 'none'] ?? u.tokenStatus}</td>
                    <td>{u.tokenPrefix ?? '—'}</td>
                    <td>
                      <div className="tm-row-actions">
                        {u.status !== 'deleted' && (
                          <button
                            className="tl-btn"
                            disabled={!online || editId === u.id}
                            onClick={() => {
                              setEditId(u.id);
                              setEditName(u.name);
                              setEditRole(u.role);
                            }}
                          >
                            改名/角色
                          </button>
                        )}
                        {u.status !== 'deleted' && (
                          <>
                            <button className="tl-btn" disabled={!online || busyKey === `reset-${u.id}`} onClick={() => void resetToken(u)}>
                              重置Token
                            </button>
                            {u.tokenStatus !== 'none' && (
                              <button className="tl-btn" disabled={!online || busyKey === `token-${u.id}`} onClick={() => void toggleToken(u)}>
                                {u.tokenStatus === 'disabled' ? '启用Token' : '禁用Token'}
                              </button>
                            )}
                            {u.tokenStatus !== 'none' && (
                              <button className="tl-btn" disabled={!online || busyKey === `token-${u.id}`} onClick={() => void deleteToken(u)}>
                                删除Token
                              </button>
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
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="tm-section-title">用户管理审计（最近 100 条）</div>
            {audit.length === 0 ? (
              <div className="tl-empty">暂无审计记录</div>
            ) : (
              <table className="tm-table">
                <thead>
                  <tr>
                    <th style={{ width: 160 }}>时间</th>
                    <th style={{ width: 100 }}>操作人</th>
                    <th style={{ width: 130 }}>动作</th>
                    <th style={{ width: 120 }}>对象</th>
                    <th>变更</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.map(a => (
                    <tr key={a.id}>
                      <td>{formatTime(a.at)}</td>
                      <td>{a.actorName}</td>
                      <td>{a.action}</td>
                      <td>{a.entityLabel ?? `#${a.entityId}`}</td>
                      <td className="tm-cell-wrap">{a.changes ? JSON.stringify(a.changes) : a.note ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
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
              <div className="tl-notice tl-notice--error" style={{ marginBottom: 10 }}>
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
