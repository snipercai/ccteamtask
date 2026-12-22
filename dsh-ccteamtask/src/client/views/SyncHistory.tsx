import React, { useEffect, useState } from 'react';
import { db } from '../db';
import { toJson, downloadBlob } from '../export';
import type { Translate } from '../i18n';
import { sameTask } from '../merge';
import {
  computeScope,
  fetchVersion,
  listHistory,
  restoreVersion,
  SyncError,
  validateConnection,
  type SyncConfig,
  type SyncHistoryEntry,
} from '../sync';
import type { TaskRecord } from '../types';

interface Props {
  t: Translate;
  config: SyncConfig;
  onChanged: () => void;
}

interface PreviewState {
  entry: SyncHistoryEntry;
  tasks: TaskRecord[];
  localCount: number;
  added: number;
  updated: number;
  deleted: number;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function formatTime(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} `
    + `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function errorMessage(t: Translate, error: unknown): string {
  if (error instanceof SyncError) return t(error.key, { message: error.detail || '' });
  return error instanceof Error ? error.message : String(error);
}

export function SyncHistory(props: Props) {
  const { t, config, onChanged } = props;
  const [entries, setEntries] = useState<SyncHistoryEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [confirm, setConfirm] = useState<SyncHistoryEntry | null>(null);
  const [restoring, setRestoring] = useState(false);

  const load = async () => {
    if (validateConnection(config).length) {
      setEntries([]);
      setError('');
      return;
    }
    setBusy(true);
    setError('');
    try {
      setEntries(await listHistory(config));
    } catch (err) {
      setError(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void load();
    // 仅在挂载时读取；配置修改后由用户点「刷新」重新拉取。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openPreview = async (entry: SyncHistoryEntry) => {
    setPreviewBusy(true);
    setError('');
    try {
      const snapshot = await fetchVersion(config, entry.id);
      const versionScope = computeScope(snapshot.tasks, [], [], config);
      const versionTasks = snapshot.tasks.filter(r => versionScope.ids.has(r.id));
      const local = await db.tasks.toArray();
      const localScope = computeScope(local, [], [], config);
      const localTasks = local.filter(r => localScope.ids.has(r.id));
      const versionMap = new Map(versionTasks.map(r => [r.id, r]));
      const localMap = new Map(localTasks.map(r => [r.id, r]));
      let added = 0;
      let updated = 0;
      for (const record of versionTasks) {
        const before = localMap.get(record.id);
        if (!before) added++;
        else if (!sameTask(before, record)) updated++;
      }
      let deleted = 0;
      for (const id of localMap.keys()) {
        if (!versionMap.has(id)) deleted++;
      }
      setPreview({
        entry,
        tasks: versionTasks,
        localCount: localTasks.length,
        added,
        updated,
        deleted,
      });
    } catch (err) {
      setError(errorMessage(t, err));
    } finally {
      setPreviewBusy(false);
    }
  };

  const download = () => {
    if (!preview) return;
    downloadBlob(
      `task-ledger-${preview.entry.shortId || preview.entry.id.slice(0, 8)}.json`,
      toJson(preview.tasks),
      'application/json;charset=utf-8',
    );
  };

  const doRestore = async () => {
    if (!confirm) return;
    setRestoring(true);
    setError('');
    try {
      await restoreVersion(config, confirm.id);
      setConfirm(null);
      onChanged();
      await load();
    } catch (err) {
      setError(errorMessage(t, err));
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="tl-section" style={{ borderTop: '1px solid var(--dsw-alias-border-l1)' }}>
      <h3>{t('sync.history')}</h3>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
        <button className="tl-btn" disabled={busy || previewBusy} onClick={() => void load()}>
          {busy ? t('sync.historyLoading') : t('sync.historyRefresh')}
        </button>
        {error && <span className="tl-hint" style={{ padding: 0, color: 'var(--dsw-alias-state-error-primary)' }}>{error}</span>}
      </div>
      {!entries.length ? (
        <div className="tl-hint" style={{ padding: 0 }}>{t('sync.historyEmpty')}</div>
      ) : (
        <div className="tl-table-wrap" style={{ maxHeight: 300 }}>
          <table className="tl-table">
            <colgroup>
              <col style={{ width: '14%' }} />
              <col style={{ width: '38%' }} />
              <col style={{ width: '16%' }} />
              <col style={{ width: '18%' }} />
              <col style={{ width: '14%' }} />
            </colgroup>
            <thead>
              <tr>
                <th>{t('sync.historyCommit')}</th>
                <th>{t('sync.historyMessage')}</th>
                <th>{t('sync.historyAuthor')}</th>
                <th>{t('sync.historyTime')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {entries.map(entry => (
                <tr key={entry.id}>
                  <td title={entry.id}>{entry.shortId || entry.id.slice(0, 8)}</td>
                  <td title={entry.title}>{entry.title}</td>
                  <td>{entry.author}</td>
                  <td>{formatTime(entry.date)}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button className="tl-btn" disabled={previewBusy} onClick={() => void openPreview(entry)}>
                      {t('sync.historyView')}
                    </button>
                    <button
                      className="tl-btn"
                      style={{ marginLeft: 6 }}
                      disabled={restoring}
                      onClick={() => setConfirm(entry)}
                    >
                      {t('sync.historyRestore')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {preview && (
        <div className="tl-modal-overlay">
          <div className="tl-modal" style={{ width: 'min(640px, 100%)' }}>
            <div className="tl-modal-head">
              <strong>{t('sync.previewTitle')}</strong>
              <span className="tl-hint" style={{ marginLeft: 'auto', padding: 0 }}>
                {preview.entry.shortId || preview.entry.id.slice(0, 8)}
              </span>
            </div>
            <div className="tl-modal-body">
              <div className="tl-hint" style={{ padding: 0 }}>
                {t('sync.previewTasks', { count: preview.tasks.length, local: preview.localCount })}
              </div>
              <div className="tl-hint" style={{ padding: '4px 0 0' }}>
                {t('sync.previewDiff', {
                  added: preview.added,
                  updated: preview.updated,
                  deleted: preview.deleted,
                })}
              </div>
              <div className="tl-hint" style={{ padding: '8px 0 0' }}>{t('sync.restoreWarn')}</div>
            </div>
            <div className="tl-modal-foot">
              <button className="tl-btn" onClick={() => setPreview(null)}>{t('sync.close')}</button>
              <button className="tl-btn" onClick={download}>{t('sync.historyDownload')}</button>
              <button
                className="tl-btn tl-btn--primary"
                onClick={() => {
                  setConfirm(preview.entry);
                  setPreview(null);
                }}
              >
                {t('sync.historyRestore')}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirm && (
        <div className="tl-modal-overlay">
          <div className="tl-modal" style={{ width: 'min(560px, 100%)' }}>
            <div className="tl-modal-head">
              <strong>{t('sync.restoreTitle')}</strong>
            </div>
            <div className="tl-modal-body">
              <div style={{ fontSize: 12 }}>
                {t('sync.restoreDesc', {
                  commit: confirm.shortId || confirm.id.slice(0, 8),
                  time: formatTime(confirm.date),
                })}
              </div>
              <div className="tl-hint" style={{ padding: '8px 0 0', color: 'var(--dsw-alias-state-error-primary)' }}>
                {t('sync.restoreWarn')}
              </div>
              {error && (
                <div className="tl-notice tl-notice--error" style={{ marginTop: 10 }}>{error}</div>
              )}
            </div>
            <div className="tl-modal-foot">
              <button className="tl-btn" disabled={restoring} onClick={() => setConfirm(null)}>
                {t('sync.cancel')}
              </button>
              <button className="tl-btn tl-btn--danger" disabled={restoring} onClick={() => void doRestore()}>
                {restoring ? t('sync.restoreRunning') : t('sync.restoreOk')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
