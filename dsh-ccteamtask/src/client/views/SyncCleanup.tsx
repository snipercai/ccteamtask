import React, { useEffect, useMemo, useState } from 'react';
import type { Translate } from '../i18n';
import {
  cleanupTypes,
  listSharedTypes,
  SyncError,
  validateConnection,
  type SharedTypeInfo,
  type SyncConfig,
} from '../sync';

interface Props {
  t: Translate;
  config: SyncConfig;
  onCleaned: () => void;
}

function errorMessage(t: Translate, error: unknown): string {
  if (error instanceof SyncError) return t(error.key, { message: error.detail || '' });
  return error instanceof Error ? error.message : String(error);
}

export function SyncCleanup(props: Props) {
  const { t, config, onCleaned } = props;
  const [types, setTypes] = useState<SharedTypeInfo[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [step, setStep] = useState<0 | 1 | 2>(0);

  const load = async () => {
    if (validateConnection(config).length) {
      setTypes([]);
      setSelected(new Set());
      setError('');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const list = await listSharedTypes(config);
      setTypes(list);
      setSelected(new Set());
    } catch (err) {
      setError(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chosen = useMemo(() => types.filter(item => selected.has(item.code)), [types, selected]);
  const totalRoots = chosen.reduce((sum, item) => sum + item.rootCount, 0);
  const totalTasks = chosen.reduce((sum, item) => sum + item.taskCount, 0);

  const toggle = (code: string, checked: boolean) => {
    const next = new Set(selected);
    if (checked) next.add(code);
    else next.delete(code);
    setSelected(next);
  };

  const execute = async () => {
    setBusy(true);
    setError('');
    try {
      const codes = [...selected];
      const result = await cleanupTypes(config, codes);
      setStep(0);
      setNotice(t('sync.cleanupOk', {
        roots: result.roots,
        tasks: result.tasks,
        local: result.localDeleted,
      }));
      onCleaned();
      await load();
    } catch (err) {
      setError(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="tl-section" style={{ borderTop: '1px solid var(--dsw-alias-border-l1)' }}>
      <h3>{t('sync.cleanup')}</h3>
      <div className="tl-hint" style={{ padding: 0 }}>{t('sync.cleanupSelectHint')}</div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '8px 0' }}>
        <button className="tl-btn" disabled={busy} onClick={() => void load()}>
          {busy ? t('sync.cleanupLoading') : t('sync.cleanupRefresh')}
        </button>
        <button
          className="tl-btn tl-btn--danger"
          disabled={busy || selected.size === 0}
          onClick={() => setStep(1)}
        >
          {t('sync.cleanupBtn')}
        </button>
        {notice && <span className="tl-hint" style={{ padding: 0 }}>{notice}</span>}
        {error && <span className="tl-hint" style={{ padding: 0, color: 'var(--dsw-alias-state-error-primary)' }}>{error}</span>}
      </div>
      {!types.length ? (
        <div className="tl-hint" style={{ padding: 0 }}>{t('sync.cleanupEmpty')}</div>
      ) : (
        <div className="tl-table-wrap" style={{ maxHeight: 240 }}>
          <table className="tl-table">
            <colgroup>
              <col style={{ width: '8%' }} />
              <col style={{ width: '42%' }} />
              <col style={{ width: '22%' }} />
              <col style={{ width: '28%' }} />
            </colgroup>
            <thead>
              <tr>
                <th />
                <th>{t('sync.cleanupTypes')}</th>
                <th>{t('sync.cleanupRootCount')}</th>
                <th>{t('sync.cleanupTaskCount')}</th>
              </tr>
            </thead>
            <tbody>
              {types.map(item => (
                <tr key={item.code}>
                  <td>
                    <input
                      type="checkbox"
                      className="tl-checkbox"
                      checked={selected.has(item.code)}
                      onChange={e => toggle(item.code, e.target.checked)}
                    />
                  </td>
                  <td>{item.name}（{item.code}）</td>
                  <td>{item.rootCount}</td>
                  <td>{item.taskCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {step === 1 && (
        <div className="tl-modal-overlay">
          <div className="tl-modal" style={{ width: 'min(600px, 100%)' }}>
            <div className="tl-modal-head">
              <strong>{t('sync.cleanupConfirmTitle')}</strong>
            </div>
            <div className="tl-modal-body">
              <div style={{ fontSize: 12 }}>
                {t('sync.cleanupConfirmDesc', {
                  types: chosen.map(item => `${item.name}（${item.code}）`).join('、'),
                  roots: totalRoots,
                  tasks: totalTasks,
                })}
              </div>
              <div className="tl-hint" style={{ padding: '8px 0 0', color: 'var(--dsw-alias-state-error-primary)' }}>
                {t('sync.cleanupConfirmWarn')}
              </div>
              <div className="tl-hint" style={{ padding: '6px 0 0' }}>{t('sync.cleanupHistoryWarn')}</div>
            </div>
            <div className="tl-modal-foot">
              <button className="tl-btn" onClick={() => setStep(0)}>{t('sync.cancel')}</button>
              <button className="tl-btn tl-btn--danger" onClick={() => setStep(2)}>
                {t('sync.cleanupNext')}
              </button>
            </div>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="tl-modal-overlay">
          <div className="tl-modal" style={{ width: 'min(560px, 100%)' }}>
            <div className="tl-modal-head">
              <strong>{t('sync.cleanupSecondTitle')}</strong>
            </div>
            <div className="tl-modal-body">
              <div style={{ fontSize: 12 }}>
                {t('sync.cleanupSecondDesc', {
                  types: chosen.map(item => `${item.name}（${item.code}）`).join('、'),
                  roots: totalRoots,
                  tasks: totalTasks,
                })}
              </div>
              <div className="tl-hint" style={{ padding: '8px 0 0', color: 'var(--dsw-alias-state-error-primary)' }}>
                {t('sync.cleanupAllUsers')}
              </div>
              {error && (
                <div className="tl-notice tl-notice--error" style={{ marginTop: 10 }}>{error}</div>
              )}
            </div>
            <div className="tl-modal-foot">
              <button className="tl-btn" disabled={busy} onClick={() => setStep(0)}>
                {t('sync.cancel')}
              </button>
              <button className="tl-btn tl-btn--danger" disabled={busy} onClick={() => void execute()}>
                {busy ? t('sync.cleanupRunning') : t('sync.cleanupSecondBtn')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
