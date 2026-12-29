import React, { useEffect, useState } from 'react';
import { ApiRequestError } from '../../api';
import type { Identity } from '../../auth/tokenStore';
import type { TeamTaskDto } from '../../db';
import { applyTaskResponse, assignTeamTask, fetchAssignableUsers, type UserSummary } from '../../teamStore';
import { displayUserName } from '../../userDisplay';

interface Props {
  task: TeamTaskDto;
  identity: Identity;
  online: boolean;
  onClose: () => void;
  onAssigned: (task: TeamTaskDto) => void;
}

export function AssignModal({ task, identity, online, onClose, onAssigned }: Props) {
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [selected, setSelected] = useState<string>(String(task.ownerId));
  const [latest, setLatest] = useState<TeamTaskDto>(task);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetchAssignableUsers()
      .then(list => {
        if (!alive) return;
        setUsers(list);
        setError('');
      })
      .catch(err => {
        if (!alive) return;
        if (err instanceof ApiRequestError && err.status !== 401) setError(err.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const submit = async () => {
    if (!selected) {
      setError('请选择负责人');
      return;
    }
    if (!online) {
      setError('服务不可用，无法指派');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const updated = await assignTeamTask(latest.id, latest.rev, Number(selected));
      onAssigned(updated);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 409 && err.payload?.task) {
        const fresh = err.payload.task as TeamTaskDto;
        await applyTaskResponse(fresh);
        setLatest(fresh);
        setNotice('任务已被他人修改，已刷新最新版本，请确认后重新提交');
      } else if (err instanceof ApiRequestError) {
        setError(err.message);
      } else {
        setError('指派失败');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="tl-modal-overlay">
      <div className="tl-modal">
        <div className="tl-modal-head">
          <div className="tl-grow">指派负责人 · {latest.code}</div>
          <button className="tl-btn" onClick={onClose}>
            关闭
          </button>
        </div>
        <div className="tl-modal-body">
          {error && <div className="tl-notice tl-notice--error" style={{ marginBottom: 8 }}>{error}</div>}
          {notice && <div className="tl-notice" style={{ marginBottom: 8 }}>{notice}</div>}
          <div className="tm-form-row">
            <label>当前负责人</label>
            <span>
              {latest.ownerId === identity.userId
                ? `${displayUserName(identity.name, identity.role)}（我）`
                : (() => {
                    const owner = users.find(u => u.id === latest.ownerId);
                    return owner ? displayUserName(owner.name, owner.role) : `用户#${latest.ownerId}`;
                  })()}
            </span>
          </div>
          <div className="tm-form-row" style={{ marginTop: 10 }}>
            <label htmlFor="tm-assign-owner">新负责人</label>
            <select
              id="tm-assign-owner"
              className="tl-select"
              value={selected}
              onChange={e => setSelected(e.target.value)}
              disabled={loading || busy}
            >
              {loading && <option value={selected}>加载中…</option>}
              {!loading &&
                users.map(u => (
                  <option key={u.id} value={String(u.id)}>
                    {displayUserName(u.name, u.role)}（{u.role}）
                  </option>
                ))}
            </select>
          </div>
          <div className="tm-muted" style={{ marginTop: 8 }}>
            只能指派给启用状态的非系统管理员用户；变更会记录操作审计。
          </div>
        </div>
        <div className="tl-modal-foot">
          <button className="tl-btn" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button className="tl-btn tl-btn--primary" onClick={submit} disabled={busy || loading || !online}>
            {busy ? '提交中…' : '确认指派'}
          </button>
        </div>
      </div>
    </div>
  );
}
