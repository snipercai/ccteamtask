import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { db } from '../db';
import { useLiveQuery, useOptionsVersion } from '../hooks';
import type { Translate } from '../i18n';
import { fingerprintTasks } from '../merge';
import { allTaskTypes } from '../options';
import {
  computeScope,
  computeScopePreview,
  getNextSyncTime,
  getSyncBase,
  getSyncConfig,
  getSyncState,
  initializeSyncMerge,
  initializeSyncRemote,
  isSyncRunning,
  saveSyncConfig,
  syncNow,
  SyncError,
  testConnection,
  validateSyncConfig,
  type SyncConfig,
  type SyncMode,
  type SyncOutcome,
  type SyncState,
} from '../sync';
import { SyncHistory } from './SyncHistory';
import { SyncCleanup } from './SyncCleanup';

interface Props {
  t: Translate;
}

const INTERVALS = [0, 6, 24, 72, 168];

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function formatTime(iso: string | null): string {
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

export function SyncView(props: Props) {
  const { t } = props;
  const [config, setConfig] = useState<SyncConfig>(() => getSyncConfig());
  const [state, setState] = useState<SyncState>(() => getSyncState());
  const [base, setBase] = useState<Awaited<ReturnType<typeof getSyncBase>>>(undefined);
  const [busy, setBusy] = useState<null | 'save' | 'test' | 'sync' | 'pull' | 'init'>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const records = useLiveQuery(() => db.tasks.toArray(), []) ?? [];

  const refresh = useCallback(async () => {
    setState(getSyncState());
    setBase(await getSyncBase());
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      void refresh();
    }, 15_000);
    return () => clearInterval(timer);
  }, [refresh]);

  const optionsVersion = useOptionsVersion();
  const typeOptions = useMemo(() => {
    const list = allTaskTypes(records);
    const known = new Set(list.map(o => o.code));
    for (const code of config.scopeTypes) {
      if (!known.has(code)) {
        list.push({ code, name: code });
        known.add(code);
      }
    }
    return list;
  }, [records, config.scopeTypes, optionsVersion]);

  const preview = useMemo(() => computeScopePreview(records, config), [records, config]);
  const localScope = useMemo(
    () => computeScope(records, [], base?.tasks ?? [], config).ids,
    [records, base, config],
  );
  const dirty = useMemo(() => {
    if (!base) return false;
    const local = records.filter(r => localScope.has(r.id));
    const before = (base.tasks ?? []).filter(r => localScope.has(r.id));
    return fingerprintTasks(local) !== fingerprintTasks(before);
  }, [records, base, localScope]);

  const nextAt = getNextSyncTime(config, state);
  const errors = validateSyncConfig(config);

  const update = <K extends keyof SyncConfig>(key: K, value: SyncConfig[K]) => {
    setConfig(prev => ({ ...prev, [key]: value }));
  };

  const persist = (): boolean => {
    if (errors.length) {
      setNotice({ kind: 'error', text: t(errors[0]) });
      return false;
    }
    saveSyncConfig(config);
    return true;
  };

  const describe = (outcome: SyncOutcome): string => {
    if (outcome.needsChoice) return t('sync.firstTitle');
    const result = outcome.result;
    if (!result) return '';
    if (result.skipped) return t('sync.skipped');
    return `${t('sync.resultCount', {
      added: result.added,
      updated: result.updated,
      deleted: result.deleted,
      conflicts: result.conflicts,
    })} · ${result.pushed ? t('sync.pushed') : t('sync.notPushed')}`;
  };

  const onSave = () => {
    setBusy('save');
    try {
      if (persist()) {
        setNotice({ kind: 'ok', text: t('sync.saved') });
        void refresh();
      }
    } finally {
      setBusy(null);
    }
  };

  const onTest = async () => {
    setBusy('test');
    try {
      const result = await testConnection(config);
      setNotice({
        kind: 'ok',
        text: t('sync.testOk', {
          project: result.project,
          branch: result.branch,
          commit: result.commit,
          user: result.user || '-',
        }),
      });
    } catch (error) {
      setNotice({ kind: 'error', text: t('sync.failed', { message: errorMessage(t, error) }) });
    } finally {
      setBusy(null);
    }
  };

  const run = async (mode: SyncMode) => {
    if (!persist()) return;
    if (isSyncRunning()) {
      setNotice({ kind: 'error', text: t('sync.err.busy') });
      return;
    }
    setBusy(mode === 'sync' ? 'sync' : 'pull');
    try {
      const outcome = await syncNow(config, mode);
      setNotice({ kind: 'ok', text: describe(outcome) });
      await refresh();
    } catch (error) {
      setNotice({ kind: 'error', text: t('sync.failed', { message: errorMessage(t, error) }) });
      await refresh();
    } finally {
      setBusy(null);
    }
  };

  const initialize = async (mode: 'remote' | 'merge') => {
    if (!persist()) return;
    setBusy('init');
    try {
      const outcome = mode === 'remote' ? await initializeSyncRemote(config) : await initializeSyncMerge(config);
      setNotice({ kind: 'ok', text: describe(outcome) });
      await refresh();
    } catch (error) {
      setNotice({ kind: 'error', text: t('sync.failed', { message: errorMessage(t, error) }) });
      await refresh();
    } finally {
      setBusy(null);
    }
  };

  const result = state.lastResult;

  return (
    <div className="tl-root" style={{ overflow: 'auto' }}>
      <div className="tl-section">
        <h3>{t('sync.title')}</h3>
        <div className="tl-hint" style={{ padding: 0 }}>{t('sync.desc')}</div>
        {notice && (
          <div
            className={'tl-notice' + (notice.kind === 'error' ? ' tl-notice--error' : '')}
            style={{ marginTop: 10 }}
          >
            {notice.text}
          </div>
        )}
      </div>

      <div className="tl-section" style={{ borderTop: '1px solid var(--dsw-alias-border-l1)' }}>
        <h3>{t('sync.status')}</h3>
        <div className="tl-hint" style={{ padding: 0 }}>
          {state.lastSuccessAt
            ? t('sync.lastSuccess', { time: formatTime(state.lastSuccessAt) })
            : t('sync.lastNone')}
          {config.intervalHours > 0 && (
            <>
              {' · '}
              {nextAt ? t('sync.next', { time: formatTime(nextAt) }) : t('sync.nextDue')}
            </>
          )}
        </div>
        {state.lastErrorKey && (
          <div className="tl-hint" style={{ padding: 0, color: 'var(--dsw-alias-state-error-primary)' }}>
            {t('sync.lastError', { message: t(state.lastErrorKey, { message: state.lastErrorDetail || '' }) })}
          </div>
        )}
        <div className="tl-hint" style={{ padding: 0 }}>
          {t('sync.taskCount', { total: records.length, scoped: preview.ids.size })}
          {' · '}
          {base ? (dirty ? t('sync.localDirty') : t('sync.localClean')) : t('sync.baseMissing')}
        </div>
      </div>

      <div className="tl-section" style={{ borderTop: '1px solid var(--dsw-alias-border-l1)' }}>
        <h3>{t('sync.connection')}</h3>
        <div className="tl-field">
          <label>{t('sync.baseUrl')}</label>
          <input
            className="tl-input"
            value={config.baseUrl}
            placeholder={t('sync.baseUrlPlaceholder')}
            onChange={e => update('baseUrl', e.target.value)}
          />
        </div>
        <div className="tl-field">
          <label>{t('sync.project')}</label>
          <input
            className="tl-input"
            value={config.project}
            placeholder={t('sync.projectPlaceholder')}
            onChange={e => update('project', e.target.value)}
          />
        </div>
        <div className="tl-field">
          <label>{t('sync.branch')}</label>
          <input className="tl-input" value={config.branch} onChange={e => update('branch', e.target.value)} />
          <div className="tl-hint" style={{ padding: '4px 0 0' }}>{t('sync.branchHint')}</div>
        </div>
        <div className="tl-field">
          <label>{t('sync.filePath')}</label>
          <input className="tl-input" value={config.filePath} onChange={e => update('filePath', e.target.value)} />
        </div>
        <div className="tl-field">
          <label>{t('sync.token')}</label>
          <input
            className="tl-input"
            type="password"
            value={config.token}
            onChange={e => update('token', e.target.value)}
            autoComplete="off"
          />
          <div className="tl-hint" style={{ padding: '4px 0 0' }}>{t('sync.tokenHint')}</div>
          <div className="tl-hint" style={{ padding: '4px 0 0', color: 'var(--dsw-alias-state-error-primary)' }}>
            {t('sync.tokenWarn')}
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 8, fontSize: 12 }}>
            <input
              type="checkbox"
              className="tl-checkbox"
              checked={config.queryToken}
              onChange={e => update('queryToken', e.target.checked)}
            />
            {t('sync.queryToken')}
          </label>
          <div className="tl-hint" style={{ padding: '4px 0 0' }}>{t('sync.queryTokenHint')}</div>
        </div>
      </div>

      <div className="tl-section" style={{ borderTop: '1px solid var(--dsw-alias-border-l1)' }}>
        <h3>{t('sync.scope')}</h3>
        <div className="tl-hint" style={{ padding: 0 }}>{t('sync.scopeHint')}</div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 8, fontSize: 12 }}>
          <input
            type="radio"
            checked={config.scopeAll}
            onChange={() => update('scopeAll', true)}
          />
          {t('sync.scopeAll')}
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4, fontSize: 12 }}>
          <input
            type="radio"
            checked={!config.scopeAll}
            onChange={() => update('scopeAll', false)}
          />
          {t('sync.scopeCustom')}
        </label>
        {!config.scopeAll && (
          <>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px', marginTop: 8 }}>
              {typeOptions.map(option => (
                <label key={option.code} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                  <input
                    type="checkbox"
                    className="tl-checkbox"
                    checked={config.scopeTypes.includes(option.code)}
                    onChange={e => {
                      const set = new Set(config.scopeTypes);
                      if (e.target.checked) set.add(option.code);
                      else set.delete(option.code);
                      update('scopeTypes', [...set]);
                    }}
                  />
                  {option.name}（{option.code}）
                </label>
              ))}
            </div>
            <div className="tl-hint" style={{ padding: '6px 0 0' }}>{t('sync.scopeRootHint')}</div>
          </>
        )}
        <div className="tl-hint" style={{ padding: '6px 0 0' }}>{t('sync.scopeRemoveHint')}</div>
        <div className="tl-hint" style={{ padding: '2px 0 0' }}>{t('sync.scopeUserHint')}</div>
        <div className="tl-hint" style={{ padding: '2px 0 0' }}>
          {t('sync.scopePreview', { roots: preview.roots.length, scoped: preview.ids.size, total: records.length })}
        </div>
      </div>

      <div className="tl-section" style={{ borderTop: '1px solid var(--dsw-alias-border-l1)' }}>
        <h3>{t('sync.auto')}</h3>
        <div className="tl-field">
          <label>{t('sync.interval')}</label>
          <select
            className="tl-select"
            value={config.intervalHours}
            onChange={e => update('intervalHours', Number(e.target.value))}
          >
            {INTERVALS.map(hours => (
              <option key={hours} value={hours}>
                {hours === 0 ? t('sync.interval.off') : t(`sync.interval.${hours}h`)}
              </option>
            ))}
          </select>
          <div className="tl-hint" style={{ padding: '4px 0 0' }}>{t('sync.autoHint')}</div>
        </div>
      </div>

      <div className="tl-section" style={{ borderTop: '1px solid var(--dsw-alias-border-l1)' }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="tl-btn" disabled={Boolean(busy)} onClick={onSave}>
            {busy === 'save' ? t('sync.saving') : t('sync.save')}
          </button>
          <button className="tl-btn" disabled={Boolean(busy)} onClick={() => void onTest()}>
            {busy === 'test' ? t('sync.testing') : t('sync.test')}
          </button>
          <button className="tl-btn" disabled={Boolean(busy)} onClick={() => void run('pull')}>
            {busy === 'pull' ? t('sync.pulling') : t('sync.pull')}
          </button>
          <button className="tl-btn tl-btn--primary" disabled={Boolean(busy)} onClick={() => void run('sync')}>
            {busy === 'sync' ? t('sync.running') : t('sync.run')}
          </button>
        </div>
      </div>

      {state.needsInitialChoice && (
        <div className="tl-section" style={{ borderTop: '1px solid var(--dsw-alias-border-l1)' }}>
          <h3>{t('sync.firstTitle')}</h3>
          <div className="tl-hint" style={{ padding: 0 }}>{t('sync.firstDesc')}</div>
          <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
            <button className="tl-btn" disabled={Boolean(busy)} onClick={() => void initialize('remote')}>
              {t('sync.firstRemote')}
            </button>
            <button className="tl-btn tl-btn--primary" disabled={Boolean(busy)} onClick={() => void initialize('merge')}>
              {t('sync.firstMerge')}
            </button>
          </div>
        </div>
      )}

      {result && (
        <div className="tl-section" style={{ borderTop: '1px solid var(--dsw-alias-border-l1)' }}>
          <h3>{t('sync.result')}</h3>
          <div className="tl-hint" style={{ padding: 0 }}>
            {formatTime(result.at)}
            {' · '}
            {result.skipped
              ? t('sync.skipped')
              : t('sync.resultCount', {
                  added: result.added,
                  updated: result.updated,
                  deleted: result.deleted,
                  conflicts: result.conflicts,
                })}
            {!result.skipped && ` · ${result.pushed ? t('sync.pushed') : t('sync.notPushed')}`}
          </div>
          {result.items.length > 0 ? (
            <div className="tl-table-wrap" style={{ maxHeight: 240 }}>
              <table className="tl-table">
                <colgroup>
                  <col style={{ width: '18%' }} />
                  <col style={{ width: '22%' }} />
                  <col style={{ width: '14%' }} />
                  <col style={{ width: '23%' }} />
                  <col style={{ width: '23%' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>{t('sync.conflict.taskId')}</th>
                    <th>{t('sync.conflict.task')}</th>
                    <th>{t('sync.conflict.field')}</th>
                    <th>{t('sync.conflict.local')}</th>
                    <th>{t('sync.conflict.remote')}</th>
                  </tr>
                </thead>
                <tbody>
                  {result.items.map((item, index) => (
                    <tr key={`${item.taskId}-${item.field ?? item.kind}-${index}`}>
                      <td>{item.taskId}</td>
                      <td title={item.taskName}>{item.taskName}</td>
                      <td>{item.kind === 'field' && item.field ? t(`columns.${item.field}`) : t('sync.conflict.deleted')}</td>
                      <td title={item.local}>{item.local ?? ''}</td>
                      <td title={item.remote}>{item.remote ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="tl-hint" style={{ padding: '6px 0 0' }}>{t('sync.conflictEmpty')}</div>
          )}
          {result.items.length > 0 && (
            <div className="tl-hint" style={{ padding: '6px 0 0' }}>{t('sync.conflictHint')}</div>
          )}
        </div>
      )}

      <SyncHistory t={t} config={config} onChanged={() => void refresh()} />
      <SyncCleanup t={t} config={config} onCleaned={() => void refresh()} />
    </div>
  );
}
