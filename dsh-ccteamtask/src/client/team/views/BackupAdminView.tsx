import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ApiRequestError, api } from '../../api';
import type { Identity } from '../../auth/tokenStore';
import { displayUserName } from '../../userDisplay';
import { refreshUsers, syncNow, type UserSummary } from '../../teamStore';
import {
  fetchMigrationSnapshot,
  getMigrationConfig,
  GitLabError,
  listMigrationSnapshots,
  readOfflineMigrationSnapshot,
  saveMigrationConfig,
  testMigrationConnection,
  uploadMigrationSnapshot,
  validateMigrationConfig,
  type GitLabMigrationConfig,
  type GitLabSnapshotCommit,
} from '../gitlabMigration';

interface Props {
  identity: Identity;
  online: boolean;
  onLogout?: () => void;
}

interface BackupItem {
  id: string;
  month: string;
  fileName: string;
  createdAt: string;
  sizeBytes: number;
  sha256: string | null;
  userVersion: number | null;
  trigger: string | null;
}

interface BackupSchedule {
  enabled: boolean;
  time: string;
  nextRunAt: string | null;
  retentionDays: number;
}

interface OperationItem {
  id: number;
  type: string;
  trigger: string;
  status: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  backupId: string | null;
  safetyBackupId: string | null;
  sizeBytes: number | null;
  sha256: string | null;
  userVersion: number | null;
  actorId: number | null;
  actorName: string | null;
  error: string | null;
  removedBackups: string[];
  mode?: string;
  domains?: string[];
  gitlabCommitId?: string | null;
  snapshotCreatedAt?: string | null;
  summary?: Record<string, Record<string, number | string>>;
}

type RestoreMode = 'overwrite' | 'merge' | 'selective';
type RestoreDomain = 'users' | 'tasks' | 'audit';

const ALL_DOMAINS: RestoreDomain[] = ['users', 'tasks', 'audit'];
const DOMAIN_LABELS: Record<RestoreDomain, string> = {
  users: '用户资料',
  tasks: '任务与任务类型',
  audit: '审计日志',
};
const MODE_LABELS: Record<RestoreMode, string> = {
  overwrite: '完全覆盖',
  merge: '合并导入',
  selective: '选择覆盖',
};
const ROLE_LABELS: Record<string, string> = {
  system_admin: '系统管理员',
  task_admin: '任务管理员',
  task_owner: '任务负责人',
};

const TRIGGER_LABELS: Record<string, string> = {
  manual: '手工',
  auto: '自动',
  pre_restore: '恢复前安全备份',
  gitlab: 'GitLab',
  upload: '离线上传',
};
const TYPE_LABELS: Record<string, string> = {
  backup: '数据库备份',
  restore: '数据库恢复',
  migration_restore: 'GitLab 数据恢复',
};
const STATUS_LABELS: Record<string, string> = {
  success: '成功',
  failed: '失败',
};

function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
}

function formatBytes(size: number | null | undefined): string {
  if (size === null || size === undefined) return '—';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(2)} MB`;
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) {
    const missing = (error.payload as { missingUsers?: unknown })?.missingUsers;
    if (Array.isArray(missing) && missing.length) {
      return `${error.message}：${missing.join('、')}`;
    }
    return error.message;
  }
  if (error instanceof GitLabError) return error.message;
  return error instanceof Error ? error.message : String(error);
}

function snapshotMeta(raw: unknown, adminIds: Set<number> = new Set()): {
  schema: string;
  version: string;
  createdAt: string;
  createdBy: string;
  databaseVersion: string;
  counts: string;
  checksum: string;
} | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const data = raw as Record<string, unknown>;
  const counts = (data.counts ?? {}) as Record<string, unknown>;
  const createdBy = (data.createdBy ?? {}) as Record<string, unknown>;
  const creatorId = Number(createdBy.id);
  const creatorName = adminIds.has(creatorId) ? '系统管理员' : String(createdBy.name ?? '—');
  return {
    schema: String(data.schema ?? '—'),
    version: String(data.version ?? '—'),
    createdAt: String(data.createdAt ?? '—'),
    createdBy: `${creatorName}${createdBy.id ? `（#${String(createdBy.id)}）` : ''}`,
    databaseVersion: String(data.databaseVersion ?? '—'),
    counts: `用户 ${String(counts.users ?? '—')} / 类型 ${String(counts.taskTypes ?? '—')} / 任务 ${String(counts.tasks ?? '—')} / 审计 ${String(counts.auditLogs ?? '—')}`,
    checksum: String(data.checksum ?? '—'),
  };
}

function SummaryView({ summary }: { summary: Record<string, Record<string, number | string>> }) {
  const labels: Record<string, string> = {
    users: '用户资料',
    taskTypes: '任务类型',
    tasks: '任务',
    auditLogs: '审计日志',
  };
  const fields: Record<string, string> = {
    insert: '新增',
    update: '更新',
    skip: '跳过',
    delete: '软删除',
    archive: '归档',
    mode: '方式',
  };
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', fontSize: 12 }}>
      {Object.entries(summary).map(([key, value]) => (
        <span key={key}>
          {labels[key] ?? key}：
          {Object.entries(value)
            .map(([field, count]) => `${fields[field] ?? field}${count}`)
            .join(' / ')}
        </span>
      ))}
    </div>
  );
}

export function BackupAdminView({ identity, online, onLogout }: Props) {
  const [backups, setBackups] = useState<BackupItem[]>([]);
  const [schedule, setSchedule] = useState<BackupSchedule | null>(null);
  const [operations, setOperations] = useState<OperationItem[]>([]);
  const [adminIds, setAdminIds] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(true);
  const [reachable, setReachable] = useState(online);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{ text: string; error?: boolean; inactive?: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<BackupItem | null>(null);
  const [expandedOp, setExpandedOp] = useState<number | null>(null);
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);

  const [config, setConfig] = useState<GitLabMigrationConfig>(() => getMigrationConfig());
  const [commits, setCommits] = useState<GitLabSnapshotCommit[]>([]);
  const [selectedCommit, setSelectedCommit] = useState<GitLabSnapshotCommit | null>(null);
  const [offlineFile, setOfflineFile] = useState<string | null>(null);
  const offlineInputRef = useRef<HTMLInputElement | null>(null);
  const [snapshotData, setSnapshotData] = useState<unknown>(null);
  const [meta, setMeta] = useState<ReturnType<typeof snapshotMeta>>(null);
  const [mode, setMode] = useState<RestoreMode>('overwrite');
  const [domains, setDomains] = useState<RestoreDomain[]>([...ALL_DOMAINS]);
  const [preview, setPreview] = useState<any>(null);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [gitlabBusy, setGitlabBusy] = useState<string | null>(null);
  const [gitlabNotice, setGitlabNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [gitlabResult, setGitlabResult] = useState<any>(null);

  // 不信任可能过期的 online 标记：切换标签页时始终尝试真实请求，并以请求结果判断服务可用性。
  const load = useCallback(async () => {
    setError('');
    try {
      const [backupData, operationData, users] = await Promise.all([
        api.get<{ backups: BackupItem[]; schedule: BackupSchedule }>('/api/v1/admin/backups'),
        api.get<{ operations: OperationItem[] }>('/api/v1/admin/backups/operations', { limit: 200 }),
        refreshUsers().catch(() => [] as UserSummary[]),
      ]);
      setBackups(backupData.backups);
      setSchedule(backupData.schedule);
      setOperations(operationData.operations);
      setAdminIds(new Set(users.filter(u => u.role === 'system_admin').map(u => u.id)));
      setReachable(true);
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setReachable(err.status > 0);
        if (err.status !== 401) setError(err.message);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, online]);

  const runBackup = async () => {
    setBusy('backup');
    setError('');
    setNotice(null);
    try {
      const data = await api.post<{ backup: BackupItem; operation: OperationItem }>(
        '/api/v1/admin/backups',
      );
      setNotice({ text: `已创建备份 ${data.backup.id}` });
      await load();
    } catch (err) {
      if (err instanceof ApiRequestError && err.status !== 401) {
        setNotice({ text: errorMessage(err), error: true });
      }
    } finally {
      setBusy(null);
    }
  };

  const uploadDbBackup = async (file: File) => {
    setBusy('upload');
    setError('');
    setNotice(null);
    try {
      const data = await api.upload<{ backup: BackupItem; operation: OperationItem }>(
        '/api/v1/admin/backups/upload',
        file,
      );
      setNotice({ text: `已上传备份 ${data.backup.id}` });
      await load();
    } catch (err) {
      if (err instanceof ApiRequestError && err.status !== 401) {
        setNotice({ text: errorMessage(err), error: true });
      }
    } finally {
      setBusy(null);
    }
  };

  const confirmDbRestore = async () => {
    if (!restoreTarget) return;
    setBusy('restore');
    setError('');
    setNotice(null);
    try {
      const data = await api.post<{
        operation: OperationItem;
        backup: BackupItem;
        safetyBackup: BackupItem;
      }>('/api/v1/admin/backups/restore', { backup_id: restoreTarget.id });
      setNotice({ text: `已恢复备份 ${data.backup.id}，安全备份：${data.safetyBackup.id}` });
      setRestoreTarget(null);
      await syncNow(true).catch(() => undefined);
      await load();
    } catch (err) {
      if (err instanceof ApiRequestError && err.status !== 401) {
        setNotice({ text: errorMessage(err), error: true });
      }
    } finally {
      setBusy(null);
    }
  };

  const updateConfig = <K extends keyof GitLabMigrationConfig>(
    key: K,
    value: GitLabMigrationConfig[K],
  ) => {
    setConfig(prev => ({ ...prev, [key]: value }));
  };

  const saveConfig = () => {
    const errors = validateMigrationConfig(config);
    if (errors.length) {
      setGitlabNotice({ text: errors[0], error: true });
      return;
    }
    saveMigrationConfig(config);
    setGitlabNotice({ text: 'GitLab 配置已保存到当前用户本地' });
  };

  const testConfig = async () => {
    setGitlabBusy('test');
    setGitlabNotice(null);
    try {
      const result = await testMigrationConnection(config);
      setGitlabNotice({
        text: `连接成功：项目 ${result.project} · 分支 ${result.branch} · 提交 ${result.commit} · 用户 ${result.user || '-'}`,
      });
    } catch (err) {
      setGitlabNotice({ text: errorMessage(err), error: true });
    } finally {
      setGitlabBusy(null);
    }
  };

  const refreshHistory = useCallback(
    async (silent = false) => {
      if (validateMigrationConfig(config).length) {
        if (!silent) setGitlabNotice({ text: '请先完整填写并保存 GitLab 配置', error: true });
        return;
      }
      setGitlabBusy('history');
      if (!silent) setGitlabNotice(null);
      try {
        const list = await listMigrationSnapshots(config);
        setCommits(list);
        if (!silent && list.length === 0) {
          setGitlabNotice({ text: 'GitLab 中暂无该文件的备份提交，请先执行“备份到 GitLab”' });
        }
      } catch (err) {
        setGitlabNotice({ text: errorMessage(err), error: true });
      } finally {
        setGitlabBusy(null);
      }
    },
    [config],
  );

  // 每次打开本页按本地已保存配置自动刷新一次 GitLab 历史
  useEffect(() => {
    void refreshHistory(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const backupToGitlab = async () => {
    const errors = validateMigrationConfig(config);
    if (errors.length) {
      setGitlabNotice({ text: errors[0], error: true });
      return;
    }
    setGitlabBusy('backup');
    setGitlabNotice(null);
    setGitlabResult(null);
    try {
      saveMigrationConfig(config);
      const data = await api.get<{ snapshot: unknown }>('/api/v1/admin/migrations/export');
      await uploadMigrationSnapshot(config, data.snapshot);
      const counts = (data.snapshot as any)?.counts ?? {};
      setGitlabNotice({
        text: `已备份到 GitLab：用户 ${counts.users ?? 0} / 类型 ${counts.taskTypes ?? 0} / 任务 ${counts.tasks ?? 0} / 审计 ${counts.auditLogs ?? 0}`,
      });
      await refreshHistory(true);
    } catch (err) {
      setGitlabNotice({ text: errorMessage(err), error: true });
    } finally {
      setGitlabBusy(null);
    }
  };

  const selectCommit = async (commit: GitLabSnapshotCommit) => {
    setGitlabBusy('load');
    setGitlabNotice(null);
    setPreview(null);
    setGitlabResult(null);
    setConfirmRestore(false);
    try {
      const data = await fetchMigrationSnapshot(config, commit.id);
      const parsedMeta = snapshotMeta(data.snapshot, adminIds);
      if (!parsedMeta) throw new GitLabError('快照文件格式无效');
      setSelectedCommit(commit);
      setOfflineFile(null);
      setSnapshotData(data.snapshot);
      setMeta(parsedMeta);
      setMode('overwrite');
      setDomains([...ALL_DOMAINS]);
    } catch (err) {
      setGitlabNotice({ text: errorMessage(err), error: true });
    } finally {
      setGitlabBusy(null);
    }
  };

  const selectOfflineFile = async (file: File) => {
    setGitlabBusy('load');
    setGitlabNotice(null);
    setPreview(null);
    setGitlabResult(null);
    setConfirmRestore(false);
    try {
      const snapshot = await readOfflineMigrationSnapshot(file);
      const parsedMeta = snapshotMeta(snapshot, adminIds);
      if (!parsedMeta) throw new GitLabError('快照文件格式无效');
      setSelectedCommit(null);
      setOfflineFile(file.name);
      setSnapshotData(snapshot);
      setMeta(parsedMeta);
      setMode('overwrite');
      setDomains([...ALL_DOMAINS]);
    } catch (err) {
      setGitlabNotice({ text: errorMessage(err), error: true });
    } finally {
      setGitlabBusy(null);
    }
  };

  const selectedDomains = () => (mode === 'selective' ? domains : []);

  const runPreview = async () => {
    if (!snapshotData) return;
    if (mode === 'selective' && domains.length === 0) {
      setGitlabNotice({ text: '请至少选择一个需要覆盖的数据域', error: true });
      return;
    }
    setGitlabBusy('preview');
    setGitlabNotice(null);
    try {
      const data = await api.post<any>('/api/v1/admin/migrations/preview', {
        snapshot: snapshotData,
        mode,
        domains: selectedDomains(),
      });
      setPreview(data);
    } catch (err) {
      setPreview(null);
      setGitlabNotice({ text: errorMessage(err), error: true });
    } finally {
      setGitlabBusy(null);
    }
  };

  const runGitlabRestore = async () => {
    if (!snapshotData || (!selectedCommit && !offlineFile)) return;
    setGitlabBusy('restore');
    setGitlabNotice(null);
    setGitlabResult(null);
    try {
      const data = await api.post<any>('/api/v1/admin/migrations/restore', {
        snapshot: snapshotData,
        mode,
        domains: selectedDomains(),
        commit_id: selectedCommit?.id ?? null,
      });
      setConfirmRestore(false);
      setGitlabResult(data);
      setPreview(null);
      if (data.actorActive) {
        setGitlabNotice({
          text: `已从${selectedCommit ? ' GitLab 快照' : '离线快照'}恢复，安全备份：${data.safetyBackup?.id ?? '—'}`,
        });
        void syncNow(true).catch(() => undefined);
        await load();
      } else {
        setGitlabNotice({
          text: '恢复完成，但当前管理员在快照中不存在或已停用，当前登录 Token 已失效；请重新登录或由 CLI reset-admin 重置管理员 Token。',
          error: true,
        });
      }
    } catch (err) {
      if (!(err instanceof ApiRequestError && err.status === 401)) {
        setGitlabNotice({ text: errorMessage(err), error: true });
      }
    } finally {
      setGitlabBusy(null);
    }
  };

  if (identity.role !== 'system_admin') {
    return <div className="tl-empty">仅系统管理员可访问备份恢复</div>;
  }

  const configReady = validateMigrationConfig(config).length === 0;
  const canOperate = reachable;

  return (
    <div className="tm-page">
      {!canOperate && <div className="tm-banner tm-banner--warn">服务不可用，备份恢复需要在线操作。</div>}
      <div className="tl-toolbar">
        <strong>备份恢复</strong>
        <span className="tm-muted">数据库备份与 GitLab 数据迁移恢复</span>
        <span className="tl-grow" />
        <span className="tm-muted">当前管理员 {displayUserName(identity.name, identity.role)}（{ROLE_LABELS[identity.role] ?? identity.role}）</span>
        <button className="tl-btn" disabled={loading} onClick={() => void load()}>
          刷新
        </button>
      </div>
      {(error || notice || gitlabNotice) && (
        <div className="tm-feedback">
          {error && <div className="tm-alert tm-alert--error">{error}</div>}
          {notice && (
            <div className={'tm-alert' + (notice.error ? ' tm-alert--error' : '')}>
              <span className="tm-alert-text">{notice.text}</span>
              {notice.inactive && onLogout && (
                <button className="tl-btn" onClick={onLogout}>退出登录</button>
              )}
            </div>
          )}
          {gitlabNotice && (
            <div className={'tm-alert' + (gitlabNotice.error ? ' tm-alert--error' : '')}>
              <span className="tm-alert-text">{gitlabNotice.text}</span>
              {gitlabResult?.actorActive === false && onLogout && (
                <button className="tl-btn" onClick={onLogout}>退出登录</button>
              )}
            </div>
          )}
        </div>
      )}
      <div className="tm-scroll" style={{ paddingTop: 8 }}>
        <div className="tm-card">
          <div className="tm-card-head">
            <span className="tm-card-title">1. 数据库备份与恢复</span>
            <span className="tl-grow" />
            <input
              ref={backupFileInputRef}
              type="file"
              accept=".db"
              style={{ display: 'none' }}
              onChange={e => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void uploadDbBackup(file);
              }}
            />
            <button className="tl-btn tl-btn--primary" disabled={!canOperate || busy === 'backup'} onClick={() => void runBackup()}>
              {busy === 'backup' ? '备份中…' : '立即备份'}
            </button>
            <button
              className="tl-btn"
              disabled={!canOperate || Boolean(busy)}
              onClick={() => backupFileInputRef.current?.click()}
            >
              {busy === 'upload' ? '上传中…' : '上传备份文件'}
            </button>
          </div>
          <div className="tm-card-body tm-card-body--row">
            <span className="tm-card-subtitle">自动备份计划</span>
            {schedule ? (
              <span className="tm-muted">
                {schedule.enabled ? `已启用 · 每日 ${schedule.time} 自动备份` : '已关闭自动备份'}
                {' · '}下次执行：{schedule.nextRunAt ? formatTime(schedule.nextRunAt) : '—'}
                {' · '}旧备份保留 {schedule.retentionDays} 天{schedule.retentionDays === 0 ? '（关闭自动清理）' : ''}
              </span>
            ) : (
              <span className="tm-muted">正在读取…</span>
            )}
          </div>
          <div className="tm-card-head tm-card-head--sub">
            <span className="tm-card-title">备份列表</span>
            <span className="tm-pill">{backups.length}</span>
          </div>
          {loading ? (
            <div className="tl-empty">正在加载…</div>
          ) : backups.length === 0 ? (
            <div className="tl-empty">暂无可用备份，可点击“立即备份”生成</div>
          ) : (
            <div className="tm-list-scroll">
              <table className="tm-table tm-table--fixed">
                <colgroup>
                  <col style={{ width: '25%' }} />
                  <col style={{ width: '16%' }} />
                  <col style={{ width: '9%' }} />
                  <col style={{ width: '7%' }} />
                  <col style={{ width: '11%' }} />
                  <col style={{ width: '22%' }} />
                  <col style={{ width: '10%' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>备份 ID</th>
                    <th>创建时间</th>
                    <th>大小</th>
                    <th>版本</th>
                    <th>触发方式</th>
                    <th>SHA-256</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {backups.map(backup => (
                    <tr key={backup.id}>
                      <td className="tm-cell-wrap" title={backup.id}>{backup.id}</td>
                      <td className="tm-cell-ellipsis" title={formatTime(backup.createdAt)}>{formatTime(backup.createdAt)}</td>
                      <td>{formatBytes(backup.sizeBytes)}</td>
                      <td>{backup.userVersion ?? '—'}</td>
                      <td className="tm-cell-ellipsis">{backup.trigger ? TRIGGER_LABELS[backup.trigger] ?? backup.trigger : '外部文件'}</td>
                      <td className="tm-cell-wrap tm-cell-mono" title={backup.sha256 ?? ''}>{backup.sha256 ?? '—'}</td>
                      <td>
                        <button
                          className="tl-btn tl-btn--danger"
                          disabled={!canOperate || busy === 'restore'}
                          onClick={() => setRestoreTarget(backup)}
                        >
                          恢复
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="tm-card">
          <div className="tm-card-head">
            <span className="tm-card-title">2. GitLab 数据迁移备份/恢复</span>
          </div>
          <div className="tm-card-body">
            <div className="tl-hint" style={{ padding: 0 }}>
              快照包含用户资料（不含 Token 凭据）、任务（含归档）、任务类型、审计日志与版本号；GitLab 配置与 Token 仅保存在当前用户本地。
            </div>
            <div className="tm-form" style={{ marginTop: 10 }}>
            <div className="tm-form-row">
              <label>GitLab 地址</label>
              <input className="tl-input" value={config.baseUrl} placeholder="https://gitlab.example.com" onChange={e => updateConfig('baseUrl', e.target.value)} />
            </div>
            <div className="tm-form-row">
              <label>项目</label>
              <input className="tl-input" value={config.project} placeholder="group/project 或项目数字 ID" onChange={e => updateConfig('project', e.target.value)} />
            </div>
            <div className="tm-form-row">
              <label>分支</label>
              <input className="tl-input" value={config.branch} onChange={e => updateConfig('branch', e.target.value)} />
            </div>
            <div className="tm-form-row">
              <label>快照文件路径</label>
              <input className="tl-input" value={config.filePath} onChange={e => updateConfig('filePath', e.target.value)} />
              <div className="tl-hint" style={{ padding: '4px 0 0', gridColumn: '2' }}>
                固定文件，历次备份通过 GitLab 提交历史保存；默认与现有个人/团队同步文件分开。
              </div>
            </div>
            <div className="tm-form-row">
              <label>GitLab Token</label>
              <input className="tl-input" type="password" autoComplete="off" value={config.token} onChange={e => updateConfig('token', e.target.value)} />
            </div>
            <div className="tm-form-row">
              <label />
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                <input
                  type="checkbox"
                  className="tl-checkbox"
                  checked={config.queryToken}
                  onChange={e => updateConfig('queryToken', e.target.checked)}
                />
                查询参数 Token 兼容模式（浏览器跨域受限时使用）
              </label>
            </div>
            <div className="tm-inline">
              <button className="tl-btn" disabled={Boolean(gitlabBusy)} onClick={saveConfig}>保存配置</button>
              <button className="tl-btn" disabled={Boolean(gitlabBusy)} onClick={() => void testConfig()}>
                {gitlabBusy === 'test' ? '测试中…' : '测试连接'}
              </button>
              <button className="tl-btn tl-btn--primary" disabled={Boolean(gitlabBusy) || !canOperate} onClick={() => void backupToGitlab()}>
                {gitlabBusy === 'backup' ? '备份中…' : '备份到 GitLab'}
              </button>
              <button className="tl-btn" disabled={Boolean(gitlabBusy) || !configReady} onClick={() => void refreshHistory()}>
                {gitlabBusy === 'history' ? '读取中…' : '刷新历史'}
              </button>
            </div>
            </div>

            <div className="tm-inline" style={{ marginTop: 10 }}>
              <input
                ref={offlineInputRef}
                type="file"
                accept=".json,application/json"
                style={{ display: 'none' }}
                onChange={e => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void selectOfflineFile(file);
                }}
              />
              <button className="tl-btn" disabled={Boolean(gitlabBusy)} onClick={() => offlineInputRef.current?.click()}>
                {gitlabBusy === 'load' ? '读取中…' : '选择离线快照文件'}
              </button>
              <span className="tl-hint" style={{ padding: 0 }}>
                读取本地导出的迁移快照 JSON（GitLab 备份文件或导出接口响应），无需连接 GitLab 即可校验预览与恢复
              </span>
            </div>
          </div>

          <div className="tm-card-head tm-card-head--sub">
            <span className="tm-card-title">GitLab 历史备份</span>
            <span className="tm-pill">{commits.length}</span>
          </div>
          {commits.length === 0 ? (
            <div className="tl-hint" style={{ padding: '8px 12px' }}>
              暂无历史备份。填写配置后点击“备份到 GitLab”，或点击“刷新历史”。
            </div>
          ) : (
            <div className="tm-list-scroll">
              <table className="tm-table tm-table--fixed">
                <colgroup>
                  <col style={{ width: '10%' }} />
                  <col style={{ width: '16%' }} />
                  <col style={{ width: '11%' }} />
                  <col style={{ width: '43%' }} />
                  <col style={{ width: '20%' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>提交</th>
                    <th>时间</th>
                    <th>作者</th>
                    <th>说明</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {commits.map(commit => (
                    <tr key={commit.id} style={selectedCommit?.id === commit.id ? { background: 'var(--dsw-alias-bg-layer-2)' } : undefined}>
                      <td title={commit.id}>{commit.shortId}</td>
                      <td className="tm-cell-ellipsis" title={formatTime(commit.date)}>{formatTime(commit.date)}</td>
                      <td className="tm-cell-ellipsis" title={commit.author}>{commit.author}</td>
                      <td className="tm-cell-wrap">{commit.title}</td>
                      <td>
                        <div className="tm-row-actions">
                          <button className="tl-btn" disabled={Boolean(gitlabBusy)} onClick={() => void selectCommit(commit)}>
                            查看详情/恢复
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {(selectedCommit || offlineFile) && snapshotData && meta && (
            <div className="tm-card-body" style={{ borderTop: '1px solid var(--dsw-alias-border-l1)', background: 'var(--dsw-alias-bg-base)' }}>
              <h3 style={{ margin: '0 0 4px', fontSize: 13 }}>{selectedCommit ? `快照详情 · ${selectedCommit.shortId}` : `离线快照详情 · ${offlineFile}`}</h3>
              <div className="tl-hint" style={{ padding: 0 }}>
                类型：{meta.schema} · 版本：{meta.version} · 数据库版本：{meta.databaseVersion} · 创建时间：{formatTime(meta.createdAt)} · 创建人：{meta.createdBy}
              </div>
              <div className="tl-hint" style={{ padding: '2px 0 0' }}>数据量：{meta.counts}</div>
              <div className="tl-hint" style={{ padding: '2px 0 0' }}>SHA-256：{meta.checksum}</div>
              <div style={{ marginTop: 10 }}>
                <div style={{ fontSize: 12, color: 'var(--dsw-alias-label-secondary)', marginBottom: 4 }}>恢复模式</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {(['overwrite', 'merge', 'selective'] as RestoreMode[]).map(value => (
                    <label key={value} style={{ display: 'flex', alignItems: 'flex-start', gap: 6, fontSize: 12, color: 'var(--dsw-alias-label-primary)' }}>
                      <input
                        type="radio"
                        style={{ width: 'auto', flex: 'none', margin: '2px 0 0' }}
                        checked={mode === value}
                        onChange={() => {
                          setMode(value);
                          setPreview(null);
                        }}
                      />
                      <span>{MODE_LABELS[value]}</span>
                      {value === 'overwrite' && <span className="tm-muted">（用户、任务与类型、审计全部按快照覆盖，快照外任务归档、用户软删除）</span>}
                      {value === 'merge' && <span className="tm-muted">（已存在跳过，缺失新增，审计去重追加，不删除本机数据）</span>}
                      {value === 'selective' && <span className="tm-muted">（仅覆盖勾选的数据域）</span>}
                    </label>
                  ))}
                </div>
              </div>
              {mode === 'selective' && (
                <div className="tl-field">
                  <label>覆盖数据域</label>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px' }}>
                    {ALL_DOMAINS.map(domain => (
                      <label key={domain} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                        <input
                          type="checkbox"
                          className="tl-checkbox"
                          checked={domains.includes(domain)}
                          onChange={e => {
                            setPreview(null);
                            setDomains(prev =>
                              e.target.checked ? [...new Set([...prev, domain])] : prev.filter(d => d !== domain),
                            );
                          }}
                        />
                        {DOMAIN_LABELS[domain]}
                      </label>
                    ))}
                  </div>
                  <div className="tl-hint" style={{ padding: '4px 0 0' }}>
                    仅勾选“任务与任务类型”时，负责人等用户按用户名映射本机用户；本机缺失用户会拒绝恢复。
                  </div>
                </div>
              )}
              <div className="tm-inline" style={{ marginTop: 8 }}>
                <button className="tl-btn" disabled={Boolean(gitlabBusy)} onClick={() => void runPreview()}>
                  {gitlabBusy === 'preview' ? '校验中…' : '校验预览'}
                </button>
                <button className="tl-btn tl-btn--danger" disabled={Boolean(gitlabBusy) || !canOperate} onClick={() => setConfirmRestore(true)}>
                  从该快照恢复
                </button>
              </div>
              {preview && (
                <div className="tm-alert tm-alert--info" style={{ marginTop: 10 }}>
                  <div>
                    <div style={{ marginBottom: 4, fontWeight: 600 }}>预览结果（{MODE_LABELS[preview.mode as RestoreMode] ?? preview.mode}）</div>
                    <SummaryView summary={preview.summary} />
                    {preview.warnings?.length > 0 && (
                      <div style={{ marginTop: 6, color: 'var(--dsw-alias-state-error-primary)' }}>
                        {preview.warnings.map((warning: string, index: number) => (
                          <div key={index}>{warning}</div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
              {gitlabResult && (
                <div className="tm-alert tm-alert--info" style={{ marginTop: 10 }}>
                  <div>
                    <div style={{ marginBottom: 4, fontWeight: 600 }}>
                      恢复结果：安全备份 {gitlabResult.safetyBackup?.id ?? '—'}
                    </div>
                    {gitlabResult.result?.summary && <SummaryView summary={gitlabResult.result.summary} />}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="tm-card">
          <div className="tm-card-head">
            <span className="tm-card-title">备份与恢复操作记录</span>
            <span className="tm-pill">{operations.length}</span>
            <span className="tm-muted">数据库与 GitLab 数据迁移共用 · 最近 {operations.length} 条</span>
          </div>
          {loading ? (
            <div className="tl-empty">正在加载…</div>
          ) : operations.length === 0 ? (
            <div className="tl-empty">暂无操作记录</div>
          ) : (
            <div className="tm-list-scroll">
              <table className="tm-table tm-table--fixed">
                <colgroup>
                  <col style={{ width: '5%' }} />
                  <col style={{ width: '12%' }} />
                  <col style={{ width: '9%' }} />
                  <col style={{ width: '7%' }} />
                  <col style={{ width: '10%' }} />
                  <col style={{ width: '18%' }} />
                  <col style={{ width: '8%' }} />
                  <col style={{ width: '31%' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>类型</th>
                    <th>触发</th>
                    <th>状态</th>
                    <th>操作人</th>
                    <th>开始时间</th>
                    <th>耗时</th>
                    <th>详情</th>
                  </tr>
                </thead>
                <tbody>
                  {operations.map(op => (
                    <React.Fragment key={op.id}>
                      <tr>
                        <td>{op.id}</td>
                        <td className="tm-cell-ellipsis" title={TYPE_LABELS[op.type] ?? op.type}>{TYPE_LABELS[op.type] ?? op.type}</td>
                        <td className="tm-cell-ellipsis" title={TRIGGER_LABELS[op.trigger] ?? op.trigger}>{TRIGGER_LABELS[op.trigger] ?? op.trigger}</td>
                        <td style={{ color: op.status === 'failed' ? 'var(--dsw-alias-state-error-primary)' : undefined }}>
                          {STATUS_LABELS[op.status] ?? op.status}
                        </td>
                        <td className="tm-cell-ellipsis" title={op.actorName ?? ''}>{op.actorName ?? '—'}</td>
                        <td className="tm-cell-ellipsis" title={formatTime(op.startedAt)}>{formatTime(op.startedAt)}</td>
                        <td>{op.durationMs} ms</td>
                        <td>
                          <button className="tl-btn" onClick={() => setExpandedOp(expandedOp === op.id ? null : op.id)}>
                            {expandedOp === op.id ? '收起' : '查看详情'}
                          </button>
                        </td>
                      </tr>
                      {expandedOp === op.id && (
                        <tr>
                          <td colSpan={8} className="tm-cell-wrap tm-op-detail">
                            <div>结束时间：{formatTime(op.finishedAt)} · 备份 ID：{op.backupId ?? '—'} · 安全备份 ID：{op.safetyBackupId ?? '—'}</div>
                            <div>大小：{formatBytes(op.sizeBytes)} · 数据版本：{op.userVersion ?? '—'} · SHA-256：{op.sha256 ?? '—'}</div>
                            {op.mode && <div>恢复模式：{MODE_LABELS[op.mode as RestoreMode] ?? op.mode} · 数据域：{(op.domains ?? []).map(d => DOMAIN_LABELS[d as RestoreDomain] ?? d).join('、') || '—'}</div>}
                            {op.gitlabCommitId && <div>GitLab 提交：{op.gitlabCommitId}</div>}
                            {op.snapshotCreatedAt && <div>快照创建时间：{formatTime(op.snapshotCreatedAt)}</div>}
                            {op.error && <div style={{ color: 'var(--dsw-alias-state-error-primary)' }}>错误：{op.error}</div>}
                            {op.removedBackups && op.removedBackups.length > 0 && <div>清理旧备份：{op.removedBackups.join('、')}</div>}
                            {op.summary && <SummaryView summary={op.summary} />}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {restoreTarget && (
        <div className="tl-modal-overlay">
          <div className="tl-modal" style={{ maxWidth: 520 }}>
            <div className="tl-modal-head">
              <div className="tl-grow">确认恢复数据库备份</div>
            </div>
            <div className="tl-modal-body">
              <div className="tm-alert tm-alert--error" style={{ marginBottom: 10 }}>
                将整库覆盖当前数据库（含用户与 Token、任务、任务类型、审计与版本号），恢复前会自动生成安全备份；当前登录 Token 可能失效。
              </div>
              <div className="tl-hint" style={{ padding: 0 }}>备份 ID：{restoreTarget.id}</div>
              <div className="tl-hint" style={{ padding: '2px 0 0' }}>创建时间：{formatTime(restoreTarget.createdAt)}</div>
              <div className="tm-inline" style={{ marginTop: 12 }}>
                <button className="tl-btn tl-btn--danger" disabled={busy === 'restore'} onClick={() => void confirmDbRestore()}>
                  {busy === 'restore' ? '恢复中…' : '确认恢复'}
                </button>
                <button className="tl-btn" disabled={busy === 'restore'} onClick={() => setRestoreTarget(null)}>取消</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {confirmRestore && (selectedCommit || offlineFile) && (
        <div className="tl-modal-overlay">
          <div className="tl-modal" style={{ maxWidth: 560 }}>
            <div className="tl-modal-head">
              <div className="tl-grow">{selectedCommit ? '确认从 GitLab 快照恢复' : '确认从离线快照恢复'}</div>
            </div>
            <div className="tl-modal-body">
              <div className="tm-alert tm-alert--error" style={{ marginBottom: 10 }}>
                恢复会修改服务端团队业务数据；恢复前会自动生成 {`pre_restore`} 安全备份。请确认模式与数据域无误。
              </div>
              <div className="tl-hint" style={{ padding: 0 }}>
                {selectedCommit ? `GitLab 提交：${selectedCommit.shortId} · ${formatTime(selectedCommit.date)}` : `离线文件：${offlineFile}`}
              </div>
              <div className="tl-hint" style={{ padding: '2px 0 0' }}>快照创建时间：{formatTime(meta?.createdAt)}</div>
              <div className="tl-hint" style={{ padding: '2px 0 0' }}>恢复模式：{MODE_LABELS[mode]}</div>
              {mode === 'selective' && (
                <div className="tl-hint" style={{ padding: '2px 0 0' }}>
                  覆盖数据域：{domains.length ? domains.map(d => DOMAIN_LABELS[d]).join('、') : '未选择'}
                </div>
              )}
              <div className="tm-inline" style={{ marginTop: 12 }}>
                <button
                  className="tl-btn tl-btn--danger"
                  disabled={gitlabBusy === 'restore' || (mode === 'selective' && domains.length === 0)}
                  onClick={() => void runGitlabRestore()}
                >
                  {gitlabBusy === 'restore' ? '恢复中…' : '确认恢复'}
                </button>
                <button className="tl-btn" disabled={gitlabBusy === 'restore'} onClick={() => setConfirmRestore(false)}>取消</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
