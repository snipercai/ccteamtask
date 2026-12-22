import React from 'react';
import type { Translate } from '../i18n';

export interface CompleteDialogState {
  id: string;
  actualDate: string;
  workload: string;
  isLeaf: boolean;
  error?: string;
}

interface Props {
  t: Translate;
  dialog: CompleteDialogState;
  onChange: (next: CompleteDialogState) => void;
  onCancel: () => void;
  onConfirm: () => void;
}

export function CompleteTaskDialog(props: Props) {
  const { t, dialog, onChange, onCancel, onConfirm } = props;
  return React.createElement('div', { className: 'tl-modal-overlay' },
    React.createElement('div', { className: 'tl-modal', style: { width: 'min(420px, 100%)' } },
      React.createElement('div', { className: 'tl-modal-head' },
        React.createElement('strong', null, t('complete.title'))),
      React.createElement('div', { className: 'tl-modal-body' },
        React.createElement('div', { className: 'tl-hint', style: { padding: '0 0 10px' } }, t('complete.hint')),
        React.createElement('div', { className: 'tl-field' },
          React.createElement('label', null, t('columns.actualDate')),
          React.createElement('input', {
            className: 'tl-input', type: 'date', value: dialog.actualDate,
            onChange: e => onChange({ ...dialog, actualDate: e.target.value, error: undefined }),
          })),
        dialog.isLeaf && React.createElement('div', { className: 'tl-field' },
          React.createElement('label', null, t('columns.workload')),
          React.createElement('input', {
            className: 'tl-input', type: 'number', value: dialog.workload,
            onChange: e => onChange({ ...dialog, workload: e.target.value, error: undefined }),
          })),
        dialog.error && React.createElement('div', { className: 'tl-notice tl-notice--error' }, dialog.error)),
      React.createElement('div', { className: 'tl-modal-foot' },
        React.createElement('button', { className: 'tl-btn', onClick: onCancel }, t('common.cancel')),
        React.createElement('button', { className: 'tl-btn tl-btn--primary', onClick: onConfirm }, t('common.confirm')))));
}
