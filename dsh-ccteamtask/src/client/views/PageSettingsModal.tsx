import React, { useState } from 'react';
import type { Translate } from '../i18n';
import { useTablePrefs } from '../store';
import type { TaskTypeOption } from '../types';
import { TopBarSettingsSection } from './TopBarSettingsSection';

export interface PageSettingsColumn {
  id: string;
  label: string;
  visible: boolean;
  onToggle: () => void;
}

export interface PageSettingsTypeManager {
  canManage: boolean;
  onAdd: (option: TaskTypeOption) => Promise<void> | void;
  onUpdate?: (originalCode: string, option: TaskTypeOption) => Promise<void> | void;
  onDelete: (code: string) => Promise<void> | void;
}

interface Props {
  t: Translate;
  columns: readonly PageSettingsColumn[];
  frozenCount: number;
  onFrozenCountChange: (count: number) => void;
  typeOptions: readonly TaskTypeOption[];
  onMoveType: (code: string, delta: number) => void;
  onResetTypeOrder: () => void;
  onClose: () => void;
  /** 团队全局任务类型管理（可选）：提供后支持增删改类型与显示排序。 */
  typeManager?: PageSettingsTypeManager;
  /** 待办提醒页专属：显示顶部统计与提醒配置区。 */
  topBarSettings?: boolean;
}

/** 页面设置弹窗：台账与待办提醒共用，含显示设置、列设置与类型管理/排序。 */
export function PageSettingsModal(props: Props) {
  const { t, columns, frozenCount, onFrozenCountChange, typeOptions, onMoveType, onResetTypeOrder, onClose, typeManager, topBarSettings } = props;
  const fontSize = useTablePrefs(s => s.fontSize);
  const rowHeight = useTablePrefs(s => s.rowHeight);
  const pageZoom = useTablePrefs(s => s.pageZoom);
  const setFontSize = useTablePrefs(s => s.setFontSize);
  const setRowHeight = useTablePrefs(s => s.setRowHeight);
  const setPageZoom = useTablePrefs(s => s.setPageZoom);
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [editingCode, setEditingCode] = useState<string | null>(null);
  const [editCode, setEditCode] = useState('');
  const [editName, setEditName] = useState('');
  const [typeBusy, setTypeBusy] = useState(false);
  const [typeError, setTypeError] = useState('');
  const [deletingCode, setDeletingCode] = useState<string | null>(null);
  const busy = typeBusy || deletingCode !== null;
  const visibleCount = columns.filter(col => col.visible).length;

  const validateTypeInput = (rawCode: string, rawName: string): TaskTypeOption | null => {
    const code = rawCode.trim().toUpperCase();
    const name = rawName.trim();
    if (!/^[A-Z]{1,4}$/.test(code)) {
      setTypeError(t('validation.badTaskType', { value: code || rawCode }));
      return null;
    }
    if (!name) {
      setTypeError(t('validation.typeNameRequired'));
      return null;
    }
    return { code, name };
  };

  const submitAddType = async () => {
    if (!typeManager) return;
    const option = validateTypeInput(newCode, newName);
    if (!option) return;
    setTypeBusy(true);
    setTypeError('');
    try {
      await typeManager.onAdd(option);
      setNewCode('');
      setNewName('');
    } catch (err) {
      setTypeError(err instanceof Error ? err.message : String(err));
    } finally {
      setTypeBusy(false);
    }
  };

  const startEditType = (option: TaskTypeOption) => {
    setEditingCode(option.code);
    setEditCode(option.code);
    setEditName(option.name);
    setTypeError('');
  };

  const cancelEditType = () => {
    setEditingCode(null);
    setEditCode('');
    setEditName('');
    setTypeError('');
  };

  const submitEditType = async (original: TaskTypeOption) => {
    if (!typeManager?.onUpdate) return;
    const option = validateTypeInput(editCode, editName);
    if (!option) return;
    if (option.code === original.code && option.name === original.name) {
      cancelEditType();
      return;
    }
    setTypeBusy(true);
    setTypeError('');
    try {
      await typeManager.onUpdate(original.code, option);
      setEditingCode(null);
      setEditCode('');
      setEditName('');
    } catch (err) {
      setTypeError(err instanceof Error ? err.message : String(err));
    } finally {
      setTypeBusy(false);
    }
  };

  const submitDeleteType = async (option: TaskTypeOption) => {
    if (!typeManager) return;
    const label = option.name === option.code ? option.code : `${option.name}（${option.code}）`;
    if (!window.confirm(t('pageSettings.deleteTypeConfirm', { name: label }))) return;
    setDeletingCode(option.code);
    setTypeError('');
    try {
      await typeManager.onDelete(option.code);
      if (editingCode === option.code) cancelEditType();
    } catch (err) {
      setTypeError(err instanceof Error ? err.message : String(err));
    } finally {
      setDeletingCode(null);
    }
  };

  const settingSlider = (
    labelKey: string,
    value: number,
    min: number,
    max: number,
    step: number,
    format: (v: number) => string,
    onChange: (v: number) => void,
  ) => (
    <label className="tl-settings-slider">
      <span className="tl-settings-slider-head">
        <span>{t(labelKey)}</span>
        <span className="tl-settings-value">{format(value)}</span>
      </span>
      <input
        type="range"
        className="tl-range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={e => onChange(Number(e.target.value))}
      />
    </label>
  );

  return (
    <div className="tl-modal-overlay">
      <div className="tl-modal tl-settings-modal" role="dialog" aria-modal="true" aria-label={t('pageSettings.title')}>
        <div className="tl-modal-head tl-settings-head">
          <div>
            <div className="tl-settings-heading">{t('pageSettings.title')}</div>
            <div className="tl-settings-subtitle">{t('pageSettings.subtitle')}</div>
          </div>
        </div>
        <div className="tl-modal-body tl-settings-body">
          <section className="tl-settings-card">
            <div className="tl-settings-card-head">
              <div>
                <div className="tl-settings-title">{t('pageSettings.display')}</div>
                <div className="tl-settings-desc">{t('pageSettings.displayHint')}</div>
              </div>
            </div>
            <div className="tl-settings-sliders">
              {settingSlider('pageSettings.fontSize', fontSize, 8, 18, 1, v => `${v}px`, setFontSize)}
              {settingSlider('pageSettings.rowHeight', rowHeight, 28, 80, 1, v => `${v}px`, setRowHeight)}
              {settingSlider('pageSettings.pageZoom', Math.round(pageZoom * 100), 20, 200, 5, v => `${v}%`, v => setPageZoom(v / 100))}
            </div>
          </section>
          {topBarSettings && <TopBarSettingsSection t={t} />}
          <div className="tl-settings-layout">
            <section className="tl-settings-card">
              <div className="tl-settings-card-head">
                <div>
                  <div className="tl-settings-title">{t('pageSettings.columns')}</div>
                  <div className="tl-settings-desc">{t('pageSettings.columnsHint')}</div>
                </div>
                <span className="tl-settings-badge">
                  {t('pageSettings.visibleColumns', { visible: visibleCount, total: columns.length })}
                </span>
              </div>
              <label className="tl-settings-frozen">
                <span>{t('columns.frozenCount')}</span>
                <select
                  className="tl-select"
                  value={frozenCount}
                  onChange={e => onFrozenCountChange(Number(e.target.value))}
                >
                  {[0, 1, 2, 3, 4, 5, 6].map(n => <option key={n} value={n}>{String(n)}</option>)}
                </select>
              </label>
              <div className="tl-settings-cols">
                {columns.map(col => (
                  <label key={col.id} className={`tl-settings-col${col.visible ? '' : ' tl-settings-col--off'}`}>
                    <input type="checkbox" className="tl-checkbox" checked={col.visible} onChange={col.onToggle} />
                    <span title={col.label}>{col.label}</span>
                  </label>
                ))}
              </div>
            </section>
            <section className="tl-settings-card">
              <div className="tl-settings-card-head">
                <div>
                  <div className="tl-settings-title">
                    {typeManager ? t('pageSettings.taskTypes') : t('pageSettings.typeOrder')}
                  </div>
                  {typeManager && (
                    <div className="tl-settings-desc">
                      {typeManager.canManage ? t('pageSettings.typeManageHint') : t('pageSettings.typeReadonlyHint')}
                    </div>
                  )}
                </div>
                <button className="tl-btn tl-settings-reset" onClick={onResetTypeOrder}>
                  {t('typeOrder.reset')}
                </button>
              </div>
              <div className="tl-settings-order-hint">{t('typeOrder.hint')}</div>
              {typeManager?.canManage && (
                <div className="tl-settings-type-add">
                  <input
                    className="tl-input tl-settings-code-input"
                    maxLength={4}
                    placeholder={t('pageSettings.typeCode')}
                    aria-label={t('pageSettings.typeCode')}
                    value={newCode}
                    onChange={e => { setNewCode(e.target.value.toUpperCase()); setTypeError(''); }}
                    onKeyDown={e => { if (e.key === 'Enter') void submitAddType(); }}
                  />
                  <input
                    className="tl-input tl-settings-name-input"
                    placeholder={t('pageSettings.typeName')}
                    aria-label={t('pageSettings.typeName')}
                    value={newName}
                    onChange={e => { setNewName(e.target.value); setTypeError(''); }}
                    onKeyDown={e => { if (e.key === 'Enter') void submitAddType(); }}
                  />
                  <button
                    className="tl-btn tl-btn--primary tl-settings-action"
                    disabled={busy}
                    onClick={() => void submitAddType()}
                  >
                    {t('pageSettings.addType')}
                  </button>
                </div>
              )}
              {typeError && <div className="tl-notice tl-notice--error tl-settings-error">{typeError}</div>}
              <div className="tl-settings-type-list">
                {typeOptions.length === 0 && (
                  <div className="tl-settings-empty">{t('pageSettings.typeListEmpty')}</div>
                )}
                {typeOptions.map((option, index) => {
                  if (editingCode === option.code && typeManager?.onUpdate) {
                    return (
                      <div key={option.code} className="tl-settings-type-row tl-settings-type-row--editing">
                        <span className="tl-settings-order">{index + 1}</span>
                        <input
                          className="tl-input tl-settings-code-input"
                          maxLength={4}
                          aria-label={t('pageSettings.typeCode')}
                          value={editCode}
                          onChange={e => { setEditCode(e.target.value.toUpperCase()); setTypeError(''); }}
                          onKeyDown={e => {
                            if (e.key === 'Enter') void submitEditType(option);
                            if (e.key === 'Escape') cancelEditType();
                          }}
                        />
                        <input
                          className="tl-input tl-settings-name-input"
                          aria-label={t('pageSettings.typeName')}
                          value={editName}
                          onChange={e => { setEditName(e.target.value); setTypeError(''); }}
                          onKeyDown={e => {
                            if (e.key === 'Enter') void submitEditType(option);
                            if (e.key === 'Escape') cancelEditType();
                          }}
                        />
                        <button
                          className="tl-btn tl-btn--primary tl-settings-action"
                          disabled={busy}
                          onClick={() => void submitEditType(option)}
                        >
                          {t('common.save')}
                        </button>
                        <button
                          className="tl-btn tl-settings-action"
                          disabled={busy}
                          onClick={cancelEditType}
                        >
                          {t('common.cancel')}
                        </button>
                      </div>
                    );
                  }
                  return (
                    <div key={option.code} className="tl-settings-type-row">
                      <span className="tl-settings-order">{index + 1}</span>
                      <span className="tl-settings-type-code">{option.code}</span>
                      <span className="tl-settings-type-name" title={option.name}>{option.name}</span>
                      <div className="tl-settings-row-actions">
                        <button
                          className="tl-icon-btn"
                          disabled={index === 0 || busy}
                          title={t('typeOrder.moveUp')}
                          onClick={() => onMoveType(option.code, -1)}
                        >
                          ↑
                        </button>
                        <button
                          className="tl-icon-btn"
                          disabled={index === typeOptions.length - 1 || busy}
                          title={t('typeOrder.moveDown')}
                          onClick={() => onMoveType(option.code, 1)}
                        >
                          ↓
                        </button>
                        {typeManager?.canManage && typeManager.onUpdate && (
                          <button
                            className="tl-btn tl-settings-action"
                            disabled={busy}
                            title={t('pageSettings.editType')}
                            onClick={() => startEditType(option)}
                          >
                            {t('pageSettings.editType')}
                          </button>
                        )}
                        {typeManager?.canManage && (
                          <button
                            className="tl-btn tl-btn--danger tl-settings-action"
                            disabled={busy}
                            title={t('pageSettings.deleteType')}
                            onClick={() => void submitDeleteType(option)}
                          >
                            {deletingCode === option.code ? '…' : t('pageSettings.deleteType')}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        </div>
        <div className="tl-modal-foot">
          <button className="tl-btn" onClick={onClose}>{t('common.close')}</button>
        </div>
      </div>
    </div>
  );
}
