import React, { useRef } from 'react';
import {
  createCondition,
  createGroup,
  countIncompleteConditions,
  fieldTypeOf,
  FILTER_FIELDS,
  NO_VALUE_OPERATORS,
  operatorsOf,
  type FilterCondition,
  type FilterGroup,
  type FilterLogic,
} from '../filter';
import type { Translate } from '../i18n';
import { TASK_STATUSES, type TaskTypeOption } from '../types';

interface Props {
  t: Translate;
  filter: FilterGroup;
  onChange: (next: FilterGroup) => void;
  onClose: () => void;
  matchCount: number;
  total: number;
  taskTypes: readonly TaskTypeOption[];
  tags: readonly string[];
}

type ConditionPatch = Partial<Pick<FilterCondition, 'field' | 'operator' | 'value' | 'value2' | 'values'>>;

export function FilterPanel(props: Props): JSX.Element {
  const { t, filter, onChange, onClose, matchCount, total, taskTypes, tags } = props;
  const dragRef = useRef<{ groupId: string; index: number } | null>(null);

  /** 递归定位分组并应用不可变更新。 */
  function mapGroup(root: FilterGroup, id: string, fn: (g: FilterGroup) => FilterGroup): FilterGroup {
    if (root.id === id) return fn(root);
    let changed = false;
    const children = root.children.map(child => {
      if (child.kind !== 'group') return child;
      const next = mapGroup(child, id, fn);
      if (next !== child) changed = true;
      return next;
    });
    return changed ? { ...root, children } : root;
  }

  function addChild(groupId: string, child: FilterCondition | FilterGroup): void {
    onChange(mapGroup(filter, groupId, g => ({ ...g, children: [...g.children, child] })));
  }

  function removeChild(groupId: string, childId: string): void {
    onChange(mapGroup(filter, groupId, g => ({ ...g, children: g.children.filter(c => c.id !== childId) })));
  }

  function patchCondition(groupId: string, condId: string, patch: ConditionPatch): void {
    onChange(mapGroup(filter, groupId, g => ({
      ...g,
      children: g.children.map(c => (c.kind === 'condition' && c.id === condId ? { ...c, ...patch } : c)),
    })));
  }

  function changeField(groupId: string, condId: string, field: FilterCondition['field']): void {
    patchCondition(groupId, condId, {
      field,
      operator: operatorsOf(field)[0] ?? 'eq',
      value: '',
      value2: '',
      values: [],
    });
  }

  function setLogic(groupId: string, logic: FilterLogic): void {
    onChange(mapGroup(filter, groupId, g => ({ ...g, logic })));
  }

  function handleDragStart(groupId: string, index: number): void {
    dragRef.current = { groupId, index };
  }

  function handleDrop(groupId: string, to: number): void {
    const drag = dragRef.current;
    if (!drag || drag.groupId !== groupId) return;
    dragRef.current = null;
    const from = drag.index;
    if (from === to) return;
    onChange(mapGroup(filter, groupId, g => {
      if (from < 0 || from >= g.children.length) return g;
      const children = [...g.children];
      const [moved] = children.splice(from, 1);
      children.splice(to, 0, moved);
      return { ...g, children };
    }));
  }

  function renderMulti(groupId: string, c: FilterCondition): JSX.Element {
    if (!tags.length) return <span className="tl-filter-empty">{t('filter.tagsEmpty')}</span>;
    return (
      <div className="tl-filter-tags">
        {tags.map(tag => {
          const checked = c.values.includes(tag);
          return (
            <label key={tag}>
              <input
                type="checkbox"
                className="tl-checkbox"
                checked={checked}
                onChange={() => patchCondition(groupId, c.id, {
                  values: checked ? c.values.filter(v => v !== tag) : [...c.values, tag],
                })}
              />
              {tag}
            </label>
          );
        })}
      </div>
    );
  }

  function renderSingle(groupId: string, c: FilterCondition): JSX.Element {
    const field: string = c.field;
    let options: JSX.Element[] = [];
    if (field === 'status') {
      options = TASK_STATUSES.map(v => <option key={v} value={v}>{t(`status.${v}`)}</option>);
    } else if (field === 'taskType') {
      options = taskTypes.map(o => (
        <option key={o.code} value={o.code}>
          {o.name === o.code ? o.code : o.name + ' (' + o.code + ')'}
        </option>
      ));
    }
    return (
      <select
        className="tl-select"
        value={c.value}
        onChange={e => patchCondition(groupId, c.id, { value: e.target.value })}
      >
        <option value="">{t('filter.selectPlaceholder')}</option>
        {options}
      </select>
    );
  }

  function renderValue(groupId: string, c: FilterCondition): JSX.Element {
    if (NO_VALUE_OPERATORS.has(c.operator)) {
      return <span className="tl-filter-novalue">{t('filter.noValue')}</span>;
    }
    const type = fieldTypeOf(c.field);
    if (type === 'multi') return renderMulti(groupId, c);
    if (type === 'single') return renderSingle(groupId, c);
    if (type === 'date') {
      if (c.operator === 'between') {
        return (
          <>
            <input
              className="tl-input"
              type="date"
              value={c.value}
              onChange={e => patchCondition(groupId, c.id, { value: e.target.value })}
            />
            <span className="tl-filter-sep">{t('filter.betweenSep')}</span>
            <input
              className="tl-input"
              type="date"
              value={c.value2}
              onChange={e => patchCondition(groupId, c.id, { value2: e.target.value })}
            />
          </>
        );
      }
      return (
        <input
          className="tl-input"
          type="date"
          value={c.value}
          onChange={e => patchCondition(groupId, c.id, { value: e.target.value })}
        />
      );
    }
    if (type === 'number') {
      if (c.operator === 'between') {
        return (
          <>
            <input
              className="tl-input"
              type="number"
              placeholder={t('filter.valuePlaceholder')}
              value={c.value}
              onChange={e => patchCondition(groupId, c.id, { value: e.target.value })}
            />
            <span className="tl-filter-sep">{t('filter.betweenSep')}</span>
            <input
              className="tl-input"
              type="number"
              placeholder={t('filter.valuePlaceholder')}
              value={c.value2}
              onChange={e => patchCondition(groupId, c.id, { value2: e.target.value })}
            />
          </>
        );
      }
      return (
        <input
          className="tl-input"
          type="number"
          placeholder={t('filter.valuePlaceholder')}
          value={c.value}
          onChange={e => patchCondition(groupId, c.id, { value: e.target.value })}
        />
      );
    }
    return (
      <input
        className="tl-input"
        type="text"
        placeholder={t('filter.valuePlaceholder')}
        value={c.value}
        onChange={e => patchCondition(groupId, c.id, { value: e.target.value })}
      />
    );
  }

  function renderCondition(groupId: string, c: FilterCondition, index: number): JSX.Element {
    return (
      <div
        key={c.id}
        className="tl-filter-row"
        onDragOver={e => e.preventDefault()}
        onDrop={e => { e.stopPropagation(); handleDrop(groupId, index); }}
      >
        <span
          className="tl-filter-drag"
          draggable
          title={t('filter.dragHint')}
          onDragStart={() => handleDragStart(groupId, index)}
          onDragEnd={() => { dragRef.current = null; }}
        >
          ⋮⋮
        </span>
        <select
          className="tl-select"
          value={c.field}
          onChange={e => changeField(groupId, c.id, e.target.value as FilterCondition['field'])}
        >
          {FILTER_FIELDS.map(f => (
            <option key={f.field} value={f.field}>{t(`columns.${f.field}`)}</option>
          ))}
        </select>
        <select
          className="tl-select"
          value={c.operator}
          onChange={e => patchCondition(groupId, c.id, { operator: e.target.value as FilterCondition['operator'] })}
        >
          {operatorsOf(c.field).map(op => (
            <option key={op} value={op}>{t(`filter.op.${op}`)}</option>
          ))}
        </select>
        {renderValue(groupId, c)}
        <button
          type="button"
          className="tl-filter-remove"
          title={t('filter.remove')}
          onClick={() => removeChild(groupId, c.id)}
        >
          ×
        </button>
      </div>
    );
  }

  function renderGroup(
    group: FilterGroup,
    isRoot: boolean,
    dragInfo?: { groupId: string; index: number },
  ): JSX.Element {
    return (
      <div
        key={group.id}
        className={'tl-filter-group' + (isRoot ? '' : ' tl-filter-group--child')}
        onDragOver={dragInfo ? e => e.preventDefault() : undefined}
        onDrop={dragInfo ? () => handleDrop(dragInfo.groupId, dragInfo.index) : undefined}
      >
        <div className="tl-filter-group-head">
          <span className="tl-filter-group-name">{t(isRoot ? 'filter.rootGroup' : 'filter.group')}</span>
          <div className="tl-filter-logic">
            {(['and', 'or'] as const).map(logic => (
              <button
                key={logic}
                type="button"
                className={group.logic === logic ? 'tl-filter-logic--active' : ''}
                onClick={() => setLogic(group.id, logic)}
              >
                {t(logic === 'and' ? 'filter.logic.and' : 'filter.logic.or')}
              </button>
            ))}
          </div>
          {!isRoot && dragInfo && (
            <span
              className="tl-filter-drag"
              draggable
              title={t('filter.dragHint')}
              onDragStart={() => handleDragStart(dragInfo.groupId, dragInfo.index)}
              onDragEnd={() => { dragRef.current = null; }}
            >
              ⋮⋮
            </span>
          )}
          <div className="tl-grow" />
          {!isRoot && (
            <button
              type="button"
              className="tl-filter-remove"
              title={t('filter.remove')}
              onClick={() => removeChild(dragInfo!.groupId, group.id)}
            >
              ×
            </button>
          )}
        </div>
        {group.children.length === 0
          ? <div className="tl-filter-empty">{t('filter.empty')}</div>
          : group.children.map((child, index) => (
            child.kind === 'group'
              ? renderGroup(child, false, { groupId: group.id, index })
              : renderCondition(group.id, child, index)
          ))}
        <div className="tl-filter-foot">
          <button type="button" className="tl-btn" onClick={() => addChild(group.id, createCondition())}>
            + {t('filter.addCondition')}
          </button>
          {isRoot && (
            <button type="button" className="tl-btn" onClick={() => addChild(group.id, createGroup())}>
              + {t('filter.addGroup')}
            </button>
          )}
        </div>
      </div>
    );
  }

  const incomplete = countIncompleteConditions(filter);

  return (
    <div className="tl-filter-panel">
      <div className="tl-filter-head">
        <span className="tl-filter-title">{t('filter.panelTitle')}</span>
        <span className="tl-filter-match">{t('filter.match', { count: matchCount, total })}</span>
        <div className="tl-grow" />
        <button type="button" className="tl-btn" onClick={() => onChange({ ...filter, children: [] })}>
          {t('filter.clear')}
        </button>
        <button type="button" className="tl-btn" onClick={onClose}>{t('common.close')}</button>
      </div>
      {incomplete > 0 && <div className="tl-filter-warn">{t('filter.incomplete', { count: incomplete })}</div>}
      <div className="tl-filter-body">{renderGroup(filter, true)}</div>
    </div>
  );
}
