import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { Identity } from '../auth/tokenStore';
import { db } from '../db';
import { useLiveQuery, useOptionsVersion } from '../hooks';
import type { Translate } from '../i18n';
import { fingerprintTasks } from '../merge';
import { allTaskTypes } from '../options';
import {
  computeScope,
  computeScopePreview,
  getEnabledSyncLedgers,
  getNextSyncTime,
  getSyncBase,
  getSyncConfig,
  getSyncState,
  getTeamLedgerSyncSnapshot,
  initializeSyncMerge,
  initializeSyncRemote,
  isSyncRunning,
  pushTeamBackup,
  saveEnabledSyncLedgers,
  saveSyncConfig,
  SYNC_LEDGERS,
  syncNow,
  SyncError,
  testConnection,
  validateSyncConfig,
  type SyncConfig,
  type SyncLedger,
  type SyncMode,
  type SyncOutcome,
  type SyncState,
  type TeamLedgerSyncSnapshot,
} from '../sync';
import type { TaskRecord, TaskTypeOption } from '../types';
import { SyncHistory } from './SyncHistory';
import { SyncCleanup } from './SyncCleanup';

interface Props {
  t: Translate;
  identity: Identity | null;
}

const INTERVALS = [0, 6, 24, 72, 168];
const EMPTY_SNAPSHOT: TeamLedgerSyncSnapshot = { records: [], taskTypes: [] };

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
  const { t, identity } = props;
  const [enabled, setEnabled] = useState<SyncLedger[]>(() => getEnabledSyncLedgers());
  const [activeLedger, setActiveLedger] = useState<SyncLedger>(() => {
    const list = getEnabledSyncLedgers();
    return list.includes('personal') ? 'personal' : list[0] ?? 'personal';
  });
  const [configs, setConfigs] = useState<Record<SyncLedger, SyncConfig>>(() => ({
    personal: getSyncConfig('personal'),
    team: getSyncConfig('team'),
  }));
  const [states, setStates] = useState<Record<SyncLedger, SyncState>>(() => ({
    personal: getSyncState('personal'),
    team: getSyncState('team'),
  }));
  const [base, setBase] = useState<Awaited<ReturnType<typeof getSyncBase>>>(undefined);
  const [teamSnapshot, setTeamSnapshot] = useState<TeamLedgerSyncSnapshot>(EMPTY_SNAPSHOT);
  const [busy, setBusy] = useState<null | 'save' | 'test' | 'sync' | 'pull' | 'init'>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const config = configs[activeLedger];
  const state = states[activeLedger];
  const personalRecords = useLiveQuery(() => db.tasks.toArray(), []) ?? [];
  const records: TaskRecord[] = activeLedger === 'team' ? teamSnapshot.records : personalRecords;

  const refresh = useCallback(async () => {
    setStates({ personal: getSyncState('personal'), team: getSyncState('team') });
    setBase(await getSyncBase());
    try {
      setTeamSnapshot(await getTeamLedgerSyncSnapshot());
    } catch {
      setTeamSnapshot(EMPTY_SNAPSHOT);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      void refresh();
    }, 15_000);
    return () => clearInterval(timer);
  }, [refresh]);

  const optionsVersion = useOptionsVersion();
  const typeOptions = useMemo<TaskTypeOption[]>(() => {
    const list = activeLedger === 'team' ? [...teamSnapshot.taskTypes] : allTaskTypes(personalRecords);
    const known = new Set(list.map(o => o.code));
    for (const code of config.scopeTypes) {
      if (!known.has(code)) {
        list.push({ code, name: code });
        known.add(code);
      }
    }
    return list;
  }, [activeLedger, teamSnapshot.taskTypes, personalRecords, config.scopeTypes, optionsVersion]);

  const preview = useMemo(() => computeScopePreview(records, config), [records, config]);
  const localScope = useMemo(
    () => computeScope(personalRecords, [], base?.tasks ?? [], configs.personal).ids,
    [personalRecords, base, configs.personal],
  );
  const dirty = useMemo(() => {
    if (activeLedger !== 'personal' || !base) return false;
    const local = personalRecords.filter(r => localScope.has(r.id));
    const before = (base.tasks ?? []).filter(r => localScope.has(r.id));
    return fingerprintTasks(local) !== fingerprintTasks(before);
  }, [activeLedger, personalRecords, base, localScope]);

  const nextAt = getNextSyncTime(config, state);
  const errors = validateSyncConfig(config);

  const update = <K extends keyof SyncConfig>(key: K, value: SyncConfig[K]) => {
    setConfigs(prev => ({ ...prev, [activeLedger]: { ...prev[activeLedger], [key]: value } }));
  };

  const toggleLedger = (ledger: SyncLedger, checked: boolean) => {
    const set = new Set(enabled);
    if (checked) set.add(ledger);
    else set.delete(ledger);
    const next = SYNC_LEDGERS.filter(item => set.has(item));
    setEnabled(next);
    if (checked) setActiveLedger(ledger);
    else if (activeLedger === ledger) setActiveLedger(next[0] ?? ledger);
  };

  const persist = (): boolean => {
    if (!enabled.length) {
      setNotice({ kind: 'error', text: t('sync.err.ledgerRequired') });
      return false;
    }
    if (errors.length) {
      setNotice({ kind: 'error', text: t(errors[0]) });
      return false;
    }
    saveSyncConfig(configs.personal, 'personal');
    saveSyncConfig(configs.team, 'team');
    saveEnabledSyncLedgers(enabled);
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
      const outcome = activeLedger === 'team'
        ? await pushTeamBackup(config)
        : await syncNow(config, mode);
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
  const teamBlocked = activeLedger === 'team' && !identity;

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
        <h3>{t('sync.ledgers')}</h3>
        <div className="tl-hint" style={{ padding: 0 }}>{t('sync.ledgersHint')}</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px', marginTop: 8 }}>
          {SYNC_LEDGERS.map(ledger => (
            <label key={ledger} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
              <input
                type="checkbox"
                className="tl-checkbox"
                checked={enabled.includes(ledger)}
                onChange={e => toggleLedger(ledger, e.target.checked)}
              />
              {t(`sync.ledger.${ledger}`)}
            </label>
          ))}
        </div>
        {enabled.length > 1 && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
            {enabled.map(ledger => (
              <button
                key={ledger}
                className={'tl-btn' + (activeLedger === ledger ? ' tl-btn--active' : '')}
                onClick={() => setActiveLedger(ledger)}
              >
                {t(`sync.ledger.${ledger}`)}
              </button>
            ))}
          </div>
        )}
        {enabled.length === 1 && (
          <div className="tl-hint" style={{ padding: '6px 0 0' }}>
            {t('sync.ledgerCurrent', { ledger: t(`sync.ledger.${enabled[0]}`) })}
          </div>
        )}
        {enabled.length === 0 && (
          <div className="tl-hint" style={{ padding: '6px 0 0', color: 'var(--dsw-alias-state-error-primary)' }}>
            {t('sync.err.ledgerRequired')}
          </div>
        )}
        {activeLedger === 'team' && (
          <div className="tl-hint" style={{ padding: '6px 0 0' }}>{t('sync.teamPushOnly')}</div>
        )}
        {teamBlocked && (
          <div className="tl-hint" style={{ padding: '4px 0 0', color: 'var(--dsw-alias-state-error-primary)' }}>
            {t('sync.teamLoginHint')}
          </div>
        )}
      </div>

      <div className="tl-section" style={{ borderTop: '1px solid var(--dsw-alias-border-l1)' }}>
        <h3>{t('sync.status')} · {t(`sync.ledger.${activeLedger}`)}</h3>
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
          {activeLedger === 'personal' && (
            <>
              {' · '}
              {base ? (dirty ? t('sync.localDirty') : t('sync.localClean')) : t('sync.baseMissing')}
            </>
          )}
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
          <div className="tl-hint" style={{ padding: '4px 0 0' }}>{t('sync.filePathHint')}</div>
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
        {activeLedger === 'personal' && (
          <div className="tl-hint" style={{ padding: '2px 0 0' }}>{t('sync.scopeUserHint')}</div>
        )}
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
          {activeLedger === 'personal' && (
            <button className="tl-btn" disabled={Boolean(busy)} onClick={() => void run('pull')}>
              {busy === 'pull' ? t('sync.pulling') : t('sync.pull')}
            </button>
          )}
          <button
            className="tl-btn tl-btn--primary"
            disabled={Boolean(busy) || teamBlocked}
            onClick={() => void run('sync')}
          >
            {activeLedger === 'team'
              ? (busy === 'sync' ? t('sync.pushing') : t('sync.pushBackup'))
              : (busy === 'sync' ? t('sync.running') : t('sync.run'))}
          </button>
        </div>
      </div>

      {activeLedger === 'personal' && state.needsInitialChoice && (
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

      {activeLedger === 'personal' ? (
        <>
          <SyncHistory t={t} config={config} onChanged={() => void refresh()} />
          <SyncCleanup t={t} config={config} onCleaned={() => void refresh()} />
        </>
      ) : (
        <div className="tl-section" style={{ borderTop: '1px solid var(--dsw-alias-border-l1)' }}>
          <h3>{t('sync.history')}</h3>
          <div className="tl-hint" style={{ padding: 0 }}>{t('sync.teamPushOnlyHint')}</div>
        </div>
      )}
    </div>
  );
}
