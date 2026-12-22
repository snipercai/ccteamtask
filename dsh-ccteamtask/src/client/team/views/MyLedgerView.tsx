import React, { useMemo, useState } from 'react';
import type { Identity } from '../../auth/tokenStore';
import { db, getTeamDb, type TaskExtRow, type TeamTaskDto } from '../../db';
import { useLiveQuery } from '../../hooks';
import type { Translate } from '../../i18n';
import { statusTone, type TaskRecord } from '../../types';
import { TaskDetailDrawer } from '../../views/TaskDetailDrawer';

interface Props {
  t: Translate;
  identity: Identity;
  online: boolean;
}

interface ExtDraft {
  teamTaskId: number;
  label: string;
  note: string;
  nextAction: string;
  personalStatus: string;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  return iso.slice(0, 10);
}

export function MyLedgerView({ t, identity, online }: Props) {
  const personalTasks = useLiveQuery(() => db.tasks.toArray(), []) ?? [];
  const teamTasks = useLiveQuery(() => getTeamDb().teamTasks.toArray(), []) ?? [];
  const extRows = useLiveQuery(() => getTeamDb().taskExt.toArray(), []) ?? [];

  const [personalDrawer, setPersonalDrawer] = useState<{ mode: 'create' | 'edit'; initial?: TaskRecord } | null>(null);
  const [extDraft, setExtDraft] = useState<ExtDraft | null>(null);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);

  const myTeamTasks = useMemo(() => teamTasks.filter(t2 => t2.ownerId === identity.userId), [teamTasks, identity.userId]);
  const extByTask = useMemo(() => new Map(extRows.map(e => [e.teamTaskId, e])), [extRows]);
  const teamIdSet = useMemo(() => new Set(teamTasks.map(t2 => t2.id)), [teamTasks]);
  const orphanExt = useMemo(
    () =>
      extRows.filter(e => !teamIdSet.has(e.teamTaskId)),
    [extRows, teamIdSet],
  );

  const savePersonal = async (record: TaskRecord, isNew: boolean) => {
    if (isNew) await db.tasks.add(record);
    else await db.tasks.update(record.id, { ...record });
    setPersonalDrawer(null);
    setNotice({ text: isNew ? '已新增个人任务' : '已保存个人任务' });
  };

  const openExt = (task?: TeamTaskDto, orphan?: TaskExtRow) => {
    if (orphan) {
      setExtDraft({
        teamTaskId: orphan.teamTaskId,
        label: `团队任务 #${orphan.teamTaskId}（已归档或不可用）`,
        note: orphan.note ?? '',
        nextAction: orphan.nextAction ?? '',
        personalStatus: orphan.personalStatus ?? '',
      });
      return;
    }
    if (!task) return;
    const existing = extByTask.get(task.id);
    setExtDraft({
      teamTaskId: task.id,
      label: `${task.code} · ${task.name}`,
      note: existing?.note ?? '',
      nextAction: existing?.nextAction ?? '',
      personalStatus: existing?.personalStatus ?? '',
    });
  };

  const saveExt = async () => {
    if (!extDraft) return;
    try {
      await getTeamDb().taskExt.put({
        teamTaskId: extDraft.teamTaskId,
        note: extDraft.note,
        nextAction: extDraft.nextAction,
        personalStatus: extDraft.personalStatus,
        updatedAt: new Date().toISOString(),
      });
      setNotice({ text: '已保存本地扩展（仅保存在本机，永不上传）' });
      setExtDraft(null);
    } catch {
      setNotice({ text: '保存本地扩展失败', error: true });
    }
  };

  const clearExt = async (teamTaskId: number) => {
    await getTeamDb().taskExt.delete(teamTaskId);
    setExtDraft(null);
    setNotice({ text: '已清理本地扩展' });
  };

  return (
    <div className="tm-page">
      {!online && (
        <div className="tm-banner">
          服务不可用：个人台账与本地扩展可正常使用；团队任务显示的是本地缓存。
        </div>
      )}
      <div className="tl-toolbar">
        <button
          className="tl-btn tl-btn--primary"
          onClick={() => setPersonalDrawer({ mode: 'create' })}
        >
          新增个人任务
        </button>
        <span className="tl-grow" />
        <span className="tm-muted">
          当前用户 {identity.name} · 团队数据只读，写操作请到团队台账
        </span>
      </div>
      {notice && (
        <div className={notice.error ? 'tl-notice tl-notice--error' : 'tl-notice'} style={{ margin: '8px 12px' }}>
          {notice.text}
        </div>
      )}
      <div className="tm-scroll" style={{ paddingTop: 8 }}>
        <div className="tm-section-title">我负责的团队任务（只读）</div>
        {myTeamTasks.length === 0 ? (
          <div className="tl-empty">暂无我负责的团队任务</div>
        ) : (
          <table className="tm-table">
            <thead>
              <tr>
                <th style={{ width: 100 }}>任务ID</th>
                <th>名称</th>
                <th style={{ width: 80 }}>状态</th>
                <th style={{ width: 100 }}>计划完成</th>
                <th style={{ width: 100 }}>实际完成</th>
                <th style={{ width: 150 }}>进展</th>
                <th style={{ width: 90 }}>本地备注</th>
                <th style={{ width: 130 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {myTeamTasks.map(task => {
                const ext = extByTask.get(task.id);
                return (
                  <tr key={task.id}>
                    <td>{task.code}</td>
                    <td>
                      <span className={`tm-pill tl-tone--${statusTone(task.status)}`} style={{ marginRight: 6 }}>
                        {task.status}
                      </span>
                      {task.name}
                    </td>
                    <td>{task.status}</td>
                    <td>{task.plannedDate ?? '—'}</td>
                    <td>{task.actualDate ?? '—'}</td>
                    <td className="tm-cell-wrap">{task.progress || '—'}</td>
                    <td>{ext?.note ? '有' : '—'}</td>
                    <td>
                      <div className="tm-row-actions">
                        <button className="tl-btn" onClick={() => openExt(task)}>
                          {ext ? '编辑扩展' : '添加扩展'}
                        </button>
                        {ext && (
                          <button className="tl-btn" onClick={() => void clearExt(task.id)}>
                            清理
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {orphanExt.length > 0 && (
          <>
            <div className="tm-section-title">关联任务已归档或不可用（本地扩展）</div>
            <table className="tm-table">
              <thead>
                <tr>
                  <th style={{ width: 140 }}>关联任务</th>
                  <th>标记</th>
                  <th style={{ width: 160 }}>操作</th>
                </tr>
              </thead>
              <tbody>
                {orphanExt.map(ext => (
                  <tr key={ext.teamTaskId}>
                    <td>团队任务 #{ext.teamTaskId}</td>
                    <td>
                      <span className="tm-pill">关联任务已归档或不可用</span>
                    </td>
                    <td>
                      <div className="tm-row-actions">
                        <button className="tl-btn" onClick={() => openExt(undefined, ext)}>
                          查看
                        </button>
                        <button className="tl-btn tl-btn--danger" onClick={() => void clearExt(ext.teamTaskId)}>
                          清理
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}

        <div className="tm-section-title">个人任务（仅本机）</div>
        {personalTasks.length === 0 ? (
          <div className="tl-empty">暂无个人任务</div>
        ) : (
          <table className="tm-table">
            <thead>
              <tr>
                <th style={{ width: 130 }}>任务ID</th>
                <th>名称</th>
                <th style={{ width: 80 }}>状态</th>
                <th style={{ width: 100 }}>计划完成</th>
                <th style={{ width: 100 }}>实际完成</th>
                <th style={{ width: 100 }}>负责人</th>
                <th style={{ width: 80 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {[...personalTasks]
                .sort((a, b) => a.id.localeCompare(b.id))
                .map(task => (
                  <tr key={task.id}>
                    <td>{task.taskId || task.id}</td>
                    <td>
                      <span className={`tm-pill tl-tone--${statusTone(task.status)}`} style={{ marginRight: 6 }}>
                        {task.status}
                      </span>
                      {task.name}
                    </td>
                    <td>{task.status}</td>
                    <td>{formatDate(task.plannedDate)}</td>
                    <td>{formatDate(task.actualDate)}</td>
                    <td>{task.owner || '—'}</td>
                    <td>
                      <button
                        className="tl-btn"
                        onClick={() => setPersonalDrawer({ mode: 'edit', initial: task })}
                      >
                        编辑
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        )}
      </div>

      {personalDrawer && (
        <TaskDetailDrawer
          t={t}
          mode={personalDrawer.mode}
          initial={personalDrawer.initial ?? null}
          existing={personalTasks}
          onClose={() => setPersonalDrawer(null)}
          onSave={savePersonal}
        />
      )}

      {extDraft && (
        <div className="tl-modal-overlay">
          <div className="tl-modal">
            <div className="tl-modal-head">
              <div className="tl-grow">本地扩展 · {extDraft.label}</div>
              <button className="tl-btn" onClick={() => setExtDraft(null)}>
                关闭
              </button>
            </div>
            <div className="tl-modal-body tm-form">
              <div className="tm-muted">本地扩展仅保存在本机 taskExt 表，永不上传团队服务。</div>
              <div className="tm-form-row">
                <label>备注</label>
                <input
                  className="tl-input"
                  value={extDraft.note}
                  onChange={e => setExtDraft({ ...extDraft, note: e.target.value })}
                />
              </div>
              <div className="tm-form-row">
                <label>下一步</label>
                <input
                  className="tl-input"
                  value={extDraft.nextAction}
                  onChange={e => setExtDraft({ ...extDraft, nextAction: e.target.value })}
                />
              </div>
              <div className="tm-form-row">
                <label>个人状态</label>
                <input
                  className="tl-input"
                  value={extDraft.personalStatus}
                  onChange={e => setExtDraft({ ...extDraft, personalStatus: e.target.value })}
                />
              </div>
            </div>
            <div className="tl-modal-foot">
              <button className="tl-btn tl-btn--danger" onClick={() => void clearExt(extDraft.teamTaskId)}>
                清理本地扩展
              </button>
              <span className="tl-grow" />
              <button className="tl-btn" onClick={() => setExtDraft(null)}>
                取消
              </button>
              <button className="tl-btn tl-btn--primary" onClick={() => void saveExt()}>
                保存
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
