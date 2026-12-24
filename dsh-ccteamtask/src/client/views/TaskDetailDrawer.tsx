import React, { useMemo, useState } from 'react';
import { nameTooLong, suggestTaskId, sumDescendantWorkload, TASK_NAME_MAX_LENGTH, validateTask } from '../compute';
import { db, nextTaskId } from '../db';
import { tr, type Translate } from '../i18n';
import { appendTaskHistory, taskHistoryLines } from '../taskHistory';
import {
  addCommonOwner,
  addCustomTaskTag,
  addCustomTaskType,
  allTaskTags,
  allTaskTypes,
  getCommonOwners,
  removeCommonOwner,
  removeCustomTaskTag,
} from '../options';
import {
  joinTaskTags,
  splitTaskTags,
  taskTypeCode,
  TASK_STATUSES,
  type TaskRecord,
  type TaskStatus,
  type TaskTypeOption,
} from '../types';

export interface TaskDetailDrawerProps {
  t: Translate;
  mode: 'create' | 'edit';
  parentId?: string | null;
  presetTaskType?: string | null;
  initial?: TaskRecord | null;
  existing: readonly TaskRecord[];
  onClose: () => void;
  onSave: (record: TaskRecord, isNew: boolean) => Promise<void> | void;
}

type FormState = TaskRecord;

function emptyForm(parentId: string | null, existing: readonly TaskRecord[], now: string, presetTaskType?: string | null): FormState {
  const id = nextTaskId(existing.map(r => r.id));
  const taskType = (presetTaskType && taskTypeCode(presetTaskType)) || 'SP';
  return {
    id,
    parentId,
    taskType,
    taskId: suggestTaskId(taskType, parentId, existing),
    name: '',
    owner: '',
    coOwner: '',
    status: '待启动',
    plannedDate: null,
    actualDate: null,
    workload: null,
    progress: '',
    riskNext: '',
    deliverable: '',
    taskTag: '',
    lastUpdated: now.slice(0, 10),
    history: '',
  };
}

const inlineRowStyle: React.CSSProperties = { display: 'flex', gap: 8, alignItems: 'center', marginTop: 8, flexWrap: 'wrap' };
const chipStyle: React.CSSProperties = { padding: '2px 10px', fontSize: 12 };

export function TaskDetailDrawer(props: TaskDetailDrawerProps) {
  const { t, mode, parentId, presetTaskType, initial, existing, onClose, onSave } = props;
  const now = useMemo(() => localNow(), []);
  const [form, setForm] = useState<FormState>(() => {
    if (mode === 'edit' && initial) return { ...initial };
    return emptyForm(parentId ?? null, existing, now, presetTaskType);
  });
  const [issues, setIssues] = useState<string[]>([]);
  const [typeOptions, setTypeOptions] = useState<TaskTypeOption[]>(() => allTaskTypes(existing));
  const [tagOptions, setTagOptions] = useState<string[]>(() => allTaskTags(existing));
  const [addingType, setAddingType] = useState(false);
  const [newTypeCode, setNewTypeCode] = useState('');
  const [newTypeName, setNewTypeName] = useState('');
  const [editingType, setEditingType] = useState(false);
  const [editTypeName, setEditTypeName] = useState('');
  const [addingTag, setAddingTag] = useState(false);
  const [newTag, setNewTag] = useState('');
  const [commonOwners, setCommonOwners] = useState<string[]>(() => getCommonOwners());
  const [personField, setPersonField] = useState<'owner' | 'coOwner' | null>(() => (getCommonOwners().length ? 'owner' : null));
  const [addingOwner, setAddingOwner] = useState(false);
  const [newOwner, setNewOwner] = useState('');

  const currentParentId = mode === 'edit' && initial ? initial.parentId : (parentId ?? null);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm(f => ({ ...f, [key]: value }));
  const setTaskType = (value: string) => setForm(f => ({
    ...f,
    taskType: value,
    taskId: suggestTaskId(value, currentParentId, existing, initial?.id),
  }));

  const toggleTag = (tag: string) => setForm(f => {
    const tags = new Set(splitTaskTags(f.taskTag));
    if (tags.has(tag)) tags.delete(tag);
    else tags.add(tag);
    return { ...f, taskTag: joinTaskTags([...tags]) };
  });

  const commitNewType = () => {
    const code = newTypeCode.trim().toUpperCase();
    const name = newTypeName.trim();
    if (!/^[A-Z]{1,4}$/.test(code) || !name) {
      setIssues([tr('validation.badTaskType', { value: code || newTypeCode })]);
      return;
    }
    addCustomTaskType({ code, name });
    setTypeOptions(allTaskTypes(existing));
    setTaskType(code);
    setAddingType(false);
    setNewTypeCode('');
    setNewTypeName('');
  };

  const commitNewTag = () => {
    const tag = newTag.trim();
    if (!tag) return;
    addCustomTaskTag(tag);
    setTagOptions(allTaskTags(existing));
    setForm(f => {
      const tags = new Set(splitTaskTags(f.taskTag));
      tags.add(tag);
      return { ...f, taskTag: joinTaskTags([...tags]) };
    });
    setNewTag('');
    setAddingTag(false);
  };

  /** 点击常用人名：负责人替换，协办人按逗号追加并去重。 */
  const applyCommonOwner = (target: 'owner' | 'coOwner', name: string) => {
    if (target === 'owner') {
      set('owner', name);
      return;
    }
    setForm(f => {
      const names = f.coOwner.split(/[,，、]/).map(x => x.trim()).filter(Boolean);
      if (!names.includes(name)) names.push(name);
      return { ...f, coOwner: names.join(',') };
    });
  };

  const commitNewOwner = () => {
    const name = newOwner.trim();
    if (!name) return;
    addCommonOwner(name);
    setCommonOwners(getCommonOwners());
    setNewOwner('');
    setAddingOwner(false);
  };

  const removeOwner = (name: string) => {
    removeCommonOwner(name);
    setCommonOwners(getCommonOwners());
  };

  /** 常用人名标签行：跟随当前聚焦的负责人/协办人字段展示。 */
  const personPicker = (target: 'owner' | 'coOwner') => {
    if (personField !== target) return null;
    return React.createElement(React.Fragment, null,
      React.createElement('div', { style: { ...inlineRowStyle, marginTop: 8 } },
        commonOwners.map(name => React.createElement('span', { key: name, className: 'tl-tag-chip' },
          React.createElement('button', { type: 'button', className: 'tl-btn', style: chipStyle, onClick: () => applyCommonOwner(target, name) }, name),
          React.createElement('button', { type: 'button', className: 'tl-tag-del', title: t('detail.deleteCommonOwner'), onClick: () => removeOwner(name) }, '×'))),
        React.createElement('button', { type: 'button', className: 'tl-btn', style: chipStyle, onClick: () => setAddingOwner(v => !v) }, '＋ ' + t('detail.addCommonOwner')),
      ),
      addingOwner && React.createElement('div', { style: inlineRowStyle },
        React.createElement('input', { className: 'tl-input', style: { flex: 1 }, placeholder: t('detail.commonOwnerName'), value: newOwner, autoFocus: true, onChange: e => setNewOwner(e.target.value), onKeyDown: e => { if (e.key === 'Enter') commitNewOwner(); } }),
        React.createElement('button', { type: 'button', className: 'tl-btn tl-btn--primary', onClick: commitNewOwner }, t('common.confirm')),
        React.createElement('button', { type: 'button', className: 'tl-btn', onClick: () => { setAddingOwner(false); setNewOwner(''); } }, t('common.cancel')),
      ),
    );
  };

  /** 删除标签：同步移除所有任务上的该标签，并从可选标签中彻底移除。 */
  const removeTag = async (tag: string) => {
    if (!window.confirm(tr('detail.deleteTagConfirm', { tag }))) return;
    await db.transaction('rw', db.tasks, async () => {
      const all = await db.tasks.toArray();
      for (const r of all) {
        const tags = splitTaskTags(r.taskTag);
        if (!tags.includes(tag)) continue;
        const nextTag = joinTaskTags(tags.filter(x => x !== tag));
        await db.tasks.update(r.id, {
          taskTag: nextTag,
          history: appendTaskHistory(r.history, r, { taskTag: nextTag }),
        });
      }
    });
    removeCustomTaskTag(tag);
    setForm(f => ({ ...f, taskTag: joinTaskTags(splitTaskTags(f.taskTag).filter(x => x !== tag)) }));
    setTagOptions(allTaskTags(await db.tasks.toArray()));
  };

  const save = async () => {
    const problems = validateTask(form, existing, { forId: initial?.id });
    const messages = problems.map(p => tr(p.messageKey, p.params));
    // 仅限制本次录入的名称，存量超长记录改其它字段不受影响。
    const nameChanged = !initial || form.name !== initial.name;
    if (nameChanged && nameTooLong(form.name)) messages.push(tr('validation.nameTooLong'));
    if (messages.length) {
      setIssues(messages);
      return;
    }
    await onSave(form, !initial);
    onClose();
  };

  const currentCode = taskTypeCode(form.taskType);
  const typeList: TaskTypeOption[] = currentCode && !typeOptions.some(o => o.code === currentCode)
    ? [...typeOptions, { code: currentCode, name: currentCode }]
    : typeOptions;
  const currentTypeName = typeList.find(o => o.code === currentCode)?.name ?? currentCode;

  const startEditType = () => {
    if (!currentCode) return;
    setAddingType(false);
    setEditTypeName(currentTypeName);
    setEditingType(true);
  };

  const commitEditType = () => {
    const name = editTypeName.trim();
    if (!currentCode || !name) {
      setIssues([tr('validation.typeNameRequired')]);
      return;
    }
    addCustomTaskType({ code: currentCode, name });
    setTypeOptions(allTaskTypes(existing));
    setEditingType(false);
    setEditTypeName('');
    setIssues([]);
  };
  const selectedTags = splitTaskTags(form.taskTag);
  const tagList = [...new Set([...tagOptions, ...selectedTags])];
  // 父节点工时只读，取全部后代叶子工时汇总值。
  const parentWorkload = initial && existing.some(r => r.parentId === initial.id)
    ? sumDescendantWorkload(initial.id, existing)
    : null;

  return React.createElement(
    'div', { className: 'tl-drawer-overlay' },
    React.createElement('div', { className: 'tl-drawer' },
      React.createElement('div', { className: 'tl-drawer-head' },
        React.createElement('div', { className: 'tl-grow', style: { fontWeight: 600 } },
          mode === 'create' ? t('actions.add') : t('detail.title')),
        React.createElement('button', { className: 'tl-btn', onClick: onClose }, t('common.close')),
      ),
      React.createElement('div', { className: 'tl-drawer-body' },
        issues.length > 0 && React.createElement('div', { className: 'tl-notice tl-notice--error', style: { marginBottom: 12 } },
          issues.map((m, i) => React.createElement('div', { key: i }, m))),
        field(t, 'id', () => React.createElement('input', { className: 'tl-input', value: form.id, disabled: true, title: t('detail.idLocked') })),
        field(t, 'parentId', () => React.createElement('input', { className: 'tl-input', value: form.parentId ?? '', placeholder: t('common.optional'), onChange: e => set('parentId', e.target.value || null) })),
        field(t, 'taskType', () => React.createElement(React.Fragment, null,
          React.createElement('div', { style: inlineRowStyle },
            React.createElement('select', {
              className: 'tl-select', style: { flex: 1 }, value: currentCode,
              onChange: e => {
                if (e.target.value === '__add__') {
                  setEditingType(false);
                  setAddingType(true);
                } else {
                  setEditingType(false);
                  setTaskType(e.target.value);
                }
              },
            },
              typeList.map(o => React.createElement('option', { key: o.code, value: o.code }, o.name === o.code ? o.code : `${o.name}（${o.code}）`)),
              React.createElement('option', { key: '__add__', value: '__add__' }, '＋ ' + t('detail.addType')),
            ),
            React.createElement('button', { type: 'button', className: 'tl-btn', onClick: () => { setEditingType(false); setAddingType(v => !v); } }, '＋ ' + t('detail.addType')),
            React.createElement('button', { type: 'button', className: 'tl-btn', onClick: startEditType, disabled: !currentCode }, t('detail.editType')),
          ),
          addingType && React.createElement('div', { style: inlineRowStyle },
            React.createElement('input', { className: 'tl-input', style: { width: 90 }, maxLength: 4, placeholder: t('detail.typeCode'), value: newTypeCode, onChange: e => setNewTypeCode(e.target.value.toUpperCase()) }),
            React.createElement('input', { className: 'tl-input', style: { flex: 1 }, placeholder: t('detail.typeName'), value: newTypeName, onChange: e => setNewTypeName(e.target.value) }),
            React.createElement('button', { type: 'button', className: 'tl-btn tl-btn--primary', onClick: commitNewType }, t('common.confirm')),
            React.createElement('button', { type: 'button', className: 'tl-btn', onClick: () => { setAddingType(false); setNewTypeCode(''); setNewTypeName(''); } }, t('common.cancel')),
          ),
          editingType && React.createElement('div', { style: inlineRowStyle },
            React.createElement('input', { className: 'tl-input', style: { width: 90 }, value: currentCode, disabled: true }),
            React.createElement('input', { className: 'tl-input', style: { flex: 1 }, placeholder: t('detail.typeName'), value: editTypeName, autoFocus: true, onChange: e => setEditTypeName(e.target.value), onKeyDown: e => { if (e.key === 'Enter') commitEditType(); } }),
            React.createElement('button', { type: 'button', className: 'tl-btn tl-btn--primary', onClick: commitEditType }, t('common.confirm')),
            React.createElement('button', { type: 'button', className: 'tl-btn', onClick: () => { setEditingType(false); setEditTypeName(''); } }, t('common.cancel')),
          ),
        )),
        field(t, 'taskId', () => React.createElement('input', { className: 'tl-input', value: form.taskId, onChange: e => set('taskId', e.target.value) })),
        field(t, 'name', () => React.createElement('input', { className: 'tl-input', value: form.name, maxLength: TASK_NAME_MAX_LENGTH, onChange: e => set('name', e.target.value) })),
        field(t, 'owner', () => React.createElement(React.Fragment, null,
          React.createElement('input', { className: 'tl-input', value: form.owner, onChange: e => set('owner', e.target.value), onFocus: () => setPersonField('owner') }),
          personPicker('owner'),
        )),
        field(t, 'coOwner', () => React.createElement(React.Fragment, null,
          React.createElement('input', { className: 'tl-input', value: form.coOwner, onChange: e => set('coOwner', e.target.value), onFocus: () => setPersonField('coOwner') }),
          personPicker('coOwner'),
        )),
        field(t, 'status', () => React.createElement('select', { className: 'tl-select', value: form.status, onChange: e => set('status', e.target.value as TaskStatus) },
          TASK_STATUSES.map(s => React.createElement('option', { key: s, value: s }, t(`status.${s}`))))),
        field(t, 'plannedDate', () => React.createElement('input', { className: 'tl-input', type: 'date', value: form.plannedDate ?? '', onChange: e => set('plannedDate', e.target.value || null) })),
        field(t, 'actualDate', () => React.createElement('input', { className: 'tl-input', type: 'date', value: form.actualDate ?? '', onChange: e => set('actualDate', e.target.value || null) })),
        field(t, 'workload', () => parentWorkload !== null
          ? React.createElement('input', { className: 'tl-input', value: parentWorkload, disabled: true, title: t('detail.parentWorkloadAuto') })
          : React.createElement('input', { className: 'tl-input', type: 'number', step: '1', min: '0', value: form.workload ?? '', onChange: e => set('workload', e.target.value === '' ? null : Number(e.target.value)) })),
        field(t, 'progress', () => React.createElement('textarea', { className: 'tl-input', rows: 3, value: form.progress, onChange: e => set('progress', e.target.value) })),
        field(t, 'riskNext', () => React.createElement('textarea', { className: 'tl-input', rows: 3, value: form.riskNext, onChange: e => set('riskNext', e.target.value) })),
        field(t, 'deliverable', () => React.createElement('textarea', { className: 'tl-input', rows: 2, value: form.deliverable, onChange: e => set('deliverable', e.target.value) })),
        field(t, 'taskTag', () => React.createElement(React.Fragment, null,
          React.createElement('div', { style: { ...inlineRowStyle, marginTop: 0 } },
            tagList.map(tag => React.createElement('span', { key: tag, className: 'tl-tag-chip' },
              React.createElement('button', {
                type: 'button',
                className: 'tl-btn' + (selectedTags.includes(tag) ? ' tl-btn--primary' : ''),
                style: chipStyle,
                onClick: () => toggleTag(tag),
              }, tag),
              React.createElement('button', {
                type: 'button', className: 'tl-tag-del', title: t('detail.deleteTag'),
                onClick: () => void removeTag(tag),
              }, '×'))),
            React.createElement('button', { type: 'button', className: 'tl-btn', style: chipStyle, onClick: () => setAddingTag(v => !v) }, '＋ ' + t('detail.addTag')),
          ),
          addingTag && React.createElement('div', { style: inlineRowStyle },
            React.createElement('input', { className: 'tl-input', style: { flex: 1 }, placeholder: t('detail.tagName'), value: newTag, onChange: e => setNewTag(e.target.value), onKeyDown: e => { if (e.key === 'Enter') commitNewTag(); } }),
            React.createElement('button', { type: 'button', className: 'tl-btn tl-btn--primary', onClick: commitNewTag }, t('common.confirm')),
            React.createElement('button', { type: 'button', className: 'tl-btn', onClick: () => { setAddingTag(false); setNewTag(''); } }, t('common.cancel')),
          ),
        )),
        field(t, 'lastUpdated', () => React.createElement('input', { className: 'tl-input', type: 'date', value: form.lastUpdated ?? '', onChange: e => set('lastUpdated', e.target.value || null) })),
        mode === 'edit' && field(t, 'history', () => {
          const lines = taskHistoryLines(form.history).reverse();
          if (!lines.length) return React.createElement('div', { className: 'tl-hint' }, t('history.empty'));
          return React.createElement('div', { style: { fontSize: 12, lineHeight: 1.7, color: 'var(--dsw-alias-label-secondary)', wordBreak: 'break-all' } },
            lines.map((line, i) => React.createElement('div', { key: i }, line)));
        }),
      ),
      React.createElement('div', { className: 'tl-drawer-head', style: { justifyContent: 'flex-end', borderTop: '1px solid var(--dsw-alias-border-l1)', borderBottom: 'none' } },
        React.createElement('button', { className: 'tl-btn', onClick: onClose }, t('common.cancel')),
        React.createElement('button', { className: 'tl-btn tl-btn--primary', onClick: save }, t('common.save')),
      ),
    ),
  );
}

function field(t: Translate, key: string, render: () => React.ReactNode) {
  return React.createElement('div', { className: 'tl-field' },
    React.createElement('label', null, t(`columns.${key}`)),
    render(),
  );
}

function localNow(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}
