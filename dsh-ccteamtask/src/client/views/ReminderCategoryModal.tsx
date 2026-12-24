import React, { useMemo, useState } from 'react';
import {
  countIncompleteConditions,
  countValidConditions,
  createEmptyFilter,
  evaluateFilter,
  type FilterGroup,
} from '../filter';
import type { Translate } from '../i18n';
import {
  createCustomCategoryId,
  createDefaultReminderCategories,
  type CustomReminderCategory,
  type ReminderCategory,
} from '../reminderCategories';
import type { TaskDerived, TaskTypeOption } from '../types';
import { FilterPanel } from './FilterPanel';

interface Props {
  t: Translate;
  categories: readonly ReminderCategory[];
  taskTypes: readonly TaskTypeOption[];
  tags: readonly string[];
  leafRows: readonly TaskDerived[];
  today: string;
  onSave: (next: ReminderCategory[]) => void;
  onClose: () => void;
}

type EditorState =
  | { kind: 'list' }
  | { kind: 'custom'; editingId: string | null; name: string; filter: FilterGroup };

function cloneFilter(filter: FilterGroup): FilterGroup {
  return JSON.parse(JSON.stringify(filter)) as FilterGroup;
}

function cloneCategories(categories: readonly ReminderCategory[]): ReminderCategory[] {
  return categories.map(category => category.kind === 'builtin'
    ? { ...category }
    : { ...category, filter: cloneFilter(category.filter) });
}

/** 待办提醒分类配置弹窗：草稿编辑，点击保存后一次性写入用户偏好。 */
export function ReminderCategoryModal(props: Props) {
  const { t, categories, taskTypes, tags, leafRows, today, onSave, onClose } = props;
  const [draft, setDraft] = useState<ReminderCategory[]>(() => cloneCategories(categories));
  const [editor, setEditor] = useState<EditorState>({ kind: 'list' });
  const [error, setError] = useState('');

  const hitCount = useMemo(() => {
    if (editor.kind !== 'custom') return 0;
    const hits = evaluateFilter(leafRows, editor.filter, today);
    return hits ? hits.size : 0;
  }, [editor, leafRows, today]);

  const setCategoryVisible = (id: string, visible: boolean) => {
    setDraft(prev => prev.map(category => (category.id === id ? { ...category, visible } : category)));
  };

  const setCategoryName = (id: string, name: string) => {
    setError('');
    setDraft(prev => prev.map(category => (category.id === id ? { ...category, name } : category)));
  };

  const moveCategory = (id: string, delta: number) => {
    setDraft(prev => {
      const at = prev.findIndex(category => category.id === id);
      const to = at + delta;
      if (at < 0 || to < 0 || to >= prev.length) return prev;
      const next = [...prev];
      [next[at], next[to]] = [next[to], next[at]];
      return next;
    });
  };

  const startAddCustom = () => {
    setError('');
    setEditor({ kind: 'custom', editingId: null, name: '', filter: createEmptyFilter() });
  };

  const startEditCustom = (category: CustomReminderCategory) => {
    setError('');
    setEditor({
      kind: 'custom',
      editingId: category.id,
      name: category.name,
      filter: cloneFilter(category.filter),
    });
  };

  const backToList = () => {
    setError('');
    setEditor({ kind: 'list' });
  };

  const deleteCustom = (category: CustomReminderCategory) => {
    if (!window.confirm(t('reminderCategory.deleteConfirm', { name: category.name }))) return;
    setError('');
    setDraft(prev => prev.filter(item => item.id !== category.id));
  };

  const resetDraft = () => {
    if (!window.confirm(t('reminderCategory.resetConfirm'))) return;
    setError('');
    setEditor({ kind: 'list' });
    setDraft(createDefaultReminderCategories());
  };

  const validateCustom = (name: string, filter: FilterGroup): string | null => {
    if (!name.trim()) return t('reminderCategory.nameRequired');
    if (countIncompleteConditions(filter) > 0) return t('reminderCategory.ruleIncomplete');
    if (countValidConditions(filter) === 0) return t('reminderCategory.ruleRequired');
    return null;
  };

  const saveCustom = () => {
    if (editor.kind !== 'custom') return;
    const message = validateCustom(editor.name, editor.filter);
    if (message) {
      setError(message);
      return;
    }
    const name = editor.name.trim();
    if (editor.editingId) {
      const editingId = editor.editingId;
      setDraft(prev => prev.map(category => (
        category.kind === 'custom' && category.id === editingId
          ? { ...category, name, filter: cloneFilter(editor.filter) }
          : category
      )));
    } else {
      const next: CustomReminderCategory = {
        id: createCustomCategoryId(),
        kind: 'custom',
        name,
        visible: true,
        filter: cloneFilter(editor.filter),
      };
      setDraft(prev => [...prev, next]);
    }
    backToList();
  };

  const saveAll = () => {
    for (const category of draft) {
      if (category.kind !== 'custom') continue;
      const message = validateCustom(category.name, category.filter);
      if (message) {
        setError(message);
        return;
      }
    }
    const next: ReminderCategory[] = draft.map(category => {
      if (category.kind === 'builtin') {
        const trimmed = (category.name ?? '').trim();
        const defaultLabel = t(`reminder.${category.builtinKey}`);
        return { ...category, name: !trimmed || trimmed === defaultLabel ? null : trimmed };
      }
      return { ...category, name: category.name.trim(), filter: cloneFilter(category.filter) };
    });
    onSave(next);
    onClose();
  };

  const editingTitle = editor.kind === 'custom'
    ? t(editor.editingId ? 'reminderCategory.editTitle' : 'reminderCategory.addTitle')
    : t('reminderCategory.title');

  return (
    <div className="tl-modal-overlay">
      <div className="tl-modal tl-cat-modal" role="dialog" aria-modal="true" aria-label={t('reminderCategory.title')}>
        <div className="tl-modal-head tl-settings-head">
          <div>
            <div className="tl-settings-heading">{editingTitle}</div>
            <div className="tl-settings-subtitle">
              {t(editor.kind === 'list' ? 'reminderCategory.subtitle' : 'reminderCategory.editorHint')}
            </div>
          </div>
        </div>
        <div className="tl-modal-body tl-settings-body">
          {error && <div className="tl-notice tl-notice--error tl-cat-error">{error}</div>}
          {editor.kind === 'list' ? (
            <>
              <div className="tl-cat-add-row">
                <button className="tl-btn tl-btn--primary" onClick={startAddCustom}>
                  + {t('reminderCategory.add')}
                </button>
              </div>
              <div className="tl-cat-list">
                {draft.map((category, index) => (
                  <div
                    key={category.id}
                    className={`tl-cat-row${category.visible ? '' : ' tl-cat-row--hidden'}`}
                  >
                    <span className="tl-settings-order">{index + 1}</span>
                    <label className="tl-cat-visible" title={t('reminderCategory.visible')}>
                      <input
                        type="checkbox"
                        className="tl-checkbox"
                        checked={category.visible}
                        aria-label={t('reminderCategory.visible')}
                        onChange={e => setCategoryVisible(category.id, e.target.checked)}
                      />
                    </label>
                    <input
                      className="tl-input tl-cat-name-input"
                      aria-label={t('reminderCategory.nameLabel')}
                      value={category.kind === 'builtin'
                        ? (category.name ?? t(`reminder.${category.builtinKey}`))
                        : category.name}
                      onChange={e => setCategoryName(category.id, e.target.value)}
                    />
                    <span className={`tl-cat-tag tl-cat-tag--${category.kind}`}>
                      {t(category.kind === 'builtin' ? 'reminderCategory.builtinTag' : 'reminderCategory.customTag')}
                    </span>
                    <div className="tl-cat-actions">
                      <button
                        className="tl-icon-btn"
                        disabled={index === 0}
                        title={t('typeOrder.moveUp')}
                        onClick={() => moveCategory(category.id, -1)}
                      >
                        ↑
                      </button>
                      <button
                        className="tl-icon-btn"
                        disabled={index === draft.length - 1}
                        title={t('typeOrder.moveDown')}
                        onClick={() => moveCategory(category.id, 1)}
                      >
                        ↓
                      </button>
                      {category.kind === 'custom' && (
                        <>
                          <button
                            className="tl-btn tl-settings-action"
                            onClick={() => startEditCustom(category)}
                          >
                            {t('reminderCategory.editRule')}
                          </button>
                          <button
                            className="tl-btn tl-btn--danger tl-settings-action"
                            onClick={() => deleteCustom(category)}
                          >
                            {t('reminderCategory.delete')}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="tl-cat-editor">
              <label className="tl-cat-name-field">
                <span>{t('reminderCategory.nameLabel')}</span>
                <input
                  className="tl-input"
                  placeholder={t('reminderCategory.namePlaceholder')}
                  value={editor.name}
                  onChange={e => {
                    const name = e.target.value;
                    setError('');
                    setEditor(prev => (prev.kind === 'custom' ? { ...prev, name } : prev));
                  }}
                />
              </label>
              <div className="tl-cat-hint">{t('reminderCategory.ruleHint')}</div>
              <FilterPanel
                t={t}
                filter={editor.filter}
                onChange={filter => setEditor(prev => (prev.kind === 'custom' ? { ...prev, filter } : prev))}
                onClose={backToList}
                matchCount={hitCount}
                total={leafRows.length}
                taskTypes={taskTypes}
                tags={tags}
              />
            </div>
          )}
        </div>
        <div className="tl-modal-foot">
          {editor.kind === 'list' ? (
            <>
              <button className="tl-btn" onClick={resetDraft}>{t('reminderCategory.reset')}</button>
              <button className="tl-btn" onClick={onClose}>{t('common.cancel')}</button>
              <button className="tl-btn tl-btn--primary" onClick={saveAll}>{t('common.save')}</button>
            </>
          ) : (
            <>
              <button className="tl-btn" onClick={backToList}>{t('common.cancel')}</button>
              <button className="tl-btn tl-btn--primary" onClick={saveCustom}>
                {t('reminderCategory.saveCustom')}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
