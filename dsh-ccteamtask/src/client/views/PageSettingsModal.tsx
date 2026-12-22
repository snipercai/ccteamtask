import React from 'react';
import type { Translate } from '../i18n';
import { useTablePrefs } from '../store';
import type { TaskTypeOption } from '../types';

export interface PageSettingsColumn {
  id: string;
  label: string;
  visible: boolean;
  onToggle: () => void;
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
}

/** 页面设置弹窗：台账与待办提醒共用，含显示设置、列设置与类型排序。 */
export function PageSettingsModal(props: Props) {
  const { t, columns, frozenCount, onFrozenCountChange, typeOptions, onMoveType, onResetTypeOrder, onClose } = props;
  const fontSize = useTablePrefs(s => s.fontSize);
  const rowHeight = useTablePrefs(s => s.rowHeight);
  const pageZoom = useTablePrefs(s => s.pageZoom);
  const setFontSize = useTablePrefs(s => s.setFontSize);
  const setRowHeight = useTablePrefs(s => s.setRowHeight);
  const setPageZoom = useTablePrefs(s => s.setPageZoom);

  const settingRange = (
    labelKey: string,
    value: number,
    min: number,
    max: number,
    step: number,
    format: (v: number) => string,
    onChange: (v: number) => void,
  ) => (
    <label className="tl-settings-field">
      <span>{t(labelKey)}</span>
      <input
        type="range"
        className="tl-range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={e => onChange(Number(e.target.value))}
      />
      <span className="tl-settings-value">{format(value)}</span>
    </label>
  );

  return (
    <div className="tl-modal-overlay">
      <div className="tl-modal" style={{ width: 'min(640px, 100%)' }}>
        <div className="tl-modal-head">
          <strong>{t('pageSettings.title')}</strong>
        </div>
        <div className="tl-modal-body">
          <div className="tl-settings-group">
            <div className="tl-settings-title">{t('pageSettings.display')}</div>
            <div className="tl-settings-grid">
              {settingRange('pageSettings.fontSize', fontSize, 8, 18, 1, v => `${v}px`, setFontSize)}
              {settingRange('pageSettings.rowHeight', rowHeight, 28, 80, 1, v => `${v}px`, setRowHeight)}
              {settingRange('pageSettings.pageZoom', Math.round(pageZoom * 100), 20, 200, 5, v => `${v}%`, v => setPageZoom(v / 100))}
            </div>
          </div>
          <div className="tl-settings-group">
            <div className="tl-settings-title">{t('pageSettings.columns')}</div>
            <label className="tl-settings-field" style={{ marginBottom: 8 }}>
              {t('columns.frozenCount')}
              <select
                className="tl-select"
                value={frozenCount}
                onChange={e => onFrozenCountChange(Number(e.target.value))}
              >
                {[0, 1, 2, 3, 4, 5, 6].map(n => <option key={n} value={n}>{String(n)}</option>)}
              </select>
            </label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 16px' }}>
              {columns.map(col => (
                <label key={col.id} style={{ fontSize: 12, display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                  <input type="checkbox" className="tl-checkbox" checked={col.visible} onChange={col.onToggle} />
                  {col.label}
                </label>
              ))}
            </div>
          </div>
          <div className="tl-settings-group">
            <div className="tl-settings-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ flex: 1 }}>{t('pageSettings.typeOrder')}</span>
              <button className="tl-btn" style={{ padding: '0 8px', fontSize: 12, fontWeight: 400 }} onClick={onResetTypeOrder}>
                {t('typeOrder.reset')}
              </button>
            </div>
            <div className="tl-hint" style={{ padding: '0 0 6px' }}>{t('typeOrder.hint')}</div>
            <div style={{ maxHeight: 240, overflow: 'auto' }}>
              {typeOptions.map((option, index) => (
                <div key={option.code} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '2px 0', fontSize: 12 }}>
                  <span style={{ flex: 1 }}>{option.name === option.code ? option.code : `${option.name}（${option.code}）`}</span>
                  <button
                    className="tl-btn"
                    disabled={index === 0}
                    title={t('typeOrder.moveUp')}
                    style={{ padding: '0 8px', fontSize: 12 }}
                    onClick={() => onMoveType(option.code, -1)}
                  >
                    ↑
                  </button>
                  <button
                    className="tl-btn"
                    disabled={index === typeOptions.length - 1}
                    title={t('typeOrder.moveDown')}
                    style={{ padding: '0 8px', fontSize: 12 }}
                    onClick={() => onMoveType(option.code, 1)}
                  >
                    ↓
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="tl-modal-foot">
          <button className="tl-btn" onClick={onClose}>{t('common.close')}</button>
        </div>
      </div>
    </div>
  );
}
