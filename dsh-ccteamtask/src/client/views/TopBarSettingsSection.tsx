import React, { useMemo, useState } from 'react';
import type { Translate } from '../i18n';
import { useTablePrefs } from '../store';
import {
  createDefaultTopBarConfig,
  createTopBarButtonId,
  createTopBarGroupId,
  MAX_GROUP_TITLE_LENGTH,
  RESET_CYCLES,
  resolveTopBarConfig,
  TOP_BAR_STATS,
  type ResetCycle,
  type TopBarButtonConfig,
  type TopBarConfig,
  type TopBarGroupConfig,
  type TopBarStatKey,
} from '../reminderBarConfig';

interface Props {
  t: Translate;
}

const CYCLE_LABEL_KEYS: Record<ResetCycle, string> = {
  day: 'reminderBar.cycle.day',
  week: 'reminderBar.cycle.week',
  month: 'reminderBar.cycle.month',
  quarter: 'reminderBar.cycle.quarter',
  year: 'reminderBar.cycle.year',
};

/** 页面设置弹窗中的“顶部统计与提醒”配置区：草稿式编辑，点击保存后写入用户偏好。 */
export function TopBarSettingsSection(props: Props) {
  const { t } = props;
  const rawConfig = useTablePrefs(s => s.topBarConfig);
  const setTopBarConfig = useTablePrefs(s => s.setTopBarConfig);
  const [draft, setDraft] = useState<TopBarConfig>(() => resolveTopBarConfig(rawConfig, t));
  const [openGroupId, setOpenGroupId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  const selectedStats = useMemo(() => new Set(draft.stats), [draft.stats]);

  const markDirty = () => {
    setError('');
    setSaved(false);
  };

  const toggleStat = (key: TopBarStatKey) => {
    markDirty();
    setDraft(prev => ({
      ...prev,
      stats: prev.stats.includes(key)
        ? prev.stats.filter(item => item !== key)
        : [...prev.stats, key],
    }));
  };

  const moveStat = (key: TopBarStatKey, delta: number) => {
    markDirty();
    setDraft(prev => {
      const list = [...prev.stats];
      const at = list.indexOf(key);
      const to = at + delta;
      if (at < 0 || to < 0 || to >= list.length) return prev;
      [list[at], list[to]] = [list[to], list[at]];
      return { ...prev, stats: list };
    });
  };

  const moveGroup = (groupId: string, delta: number) => {
    markDirty();
    setDraft(prev => {
      const list = [...prev.groups];
      const at = list.findIndex(group => group.id === groupId);
      const to = at + delta;
      if (at < 0 || to < 0 || to >= list.length) return prev;
      [list[at], list[to]] = [list[to], list[at]];
      return { ...prev, groups: list };
    });
  };

  const moveButton = (groupId: string, buttonId: string, delta: number) => {
    updateGroup(groupId, group => {
      const list = [...group.buttons];
      const at = list.findIndex(button => button.id === buttonId);
      const to = at + delta;
      if (at < 0 || to < 0 || to >= list.length) return group;
      [list[at], list[to]] = [list[to], list[at]];
      return { ...group, buttons: list };
    });
  };

  const updateGroup = (groupId: string, updater: (group: TopBarGroupConfig) => TopBarGroupConfig) => {
    markDirty();
    setDraft(prev => ({
      ...prev,
      groups: prev.groups.map(group => (group.id === groupId ? updater(group) : group)),
    }));
  };

  const updateButton = (groupId: string, buttonId: string, patch: Partial<TopBarButtonConfig>) => {
    updateGroup(groupId, group => ({
      ...group,
      buttons: group.buttons.map(button => (button.id === buttonId ? { ...button, ...patch } : button)),
    }));
  };

  const addGroup = () => {
    markDirty();
    const id = createTopBarGroupId();
    setOpenGroupId(id);
    setDraft(prev => ({
      ...prev,
      groups: [
        ...prev.groups,
        {
          id,
          title: t('topBarSettings.newGroupTitle'),
          buttons: [
            {
              id: createTopBarButtonId(),
              pendingText: t('topBarSettings.newButtonPending'),
              doneText: t('topBarSettings.newButtonDone'),
              cycle: 'day',
            },
          ],
        },
      ],
    }));
  };

  const removeGroup = (group: TopBarGroupConfig) => {
    const title = group.title.trim() || '—';
    if (!window.confirm(t('topBarSettings.deleteGroupConfirm', { title }))) return;
    markDirty();
    if (openGroupId === group.id) setOpenGroupId(null);
    setDraft(prev => ({ ...prev, groups: prev.groups.filter(item => item.id !== group.id) }));
  };

  const addButton = (groupId: string) => {
    updateGroup(groupId, group => ({
      ...group,
      buttons: [
        ...group.buttons,
        {
          id: createTopBarButtonId(),
          pendingText: t('topBarSettings.newButtonPending'),
          doneText: t('topBarSettings.newButtonDone'),
          cycle: group.buttons[0]?.cycle ?? 'day',
        },
      ],
    }));
  };

  const removeButton = (groupId: string, buttonId: string) => {
    updateGroup(groupId, group => ({
      ...group,
      buttons: group.buttons.filter(button => button.id !== buttonId),
    }));
  };

  const resetDefault = () => {
    if (!window.confirm(t('topBarSettings.resetConfirm'))) return;
    setDraft(createDefaultTopBarConfig(t));
    setError('');
    setSaved(false);
  };

  const save = () => {
    for (const group of draft.groups) {
      const title = group.title.trim();
      if (!title) {
        setSaved(false);
        setError(t('topBarSettings.titleRequired'));
        return;
      }
      if (title.length > MAX_GROUP_TITLE_LENGTH) {
        setSaved(false);
        setError(t('topBarSettings.titleTooLong'));
        return;
      }
      if (group.buttons.length === 0) {
        setSaved(false);
        setError(t('topBarSettings.groupButtonsRequired'));
        return;
      }
      for (const button of group.buttons) {
        if (!button.pendingText.trim()) {
          setSaved(false);
          setError(t('topBarSettings.buttonPendingRequired'));
          return;
        }
        if (!button.doneText.trim()) {
          setSaved(false);
          setError(t('topBarSettings.buttonDoneRequired'));
          return;
        }
      }
    }
    const next: TopBarConfig = {
      stats: [...draft.stats],
      groups: draft.groups.map(group => ({
        ...group,
        title: group.title.trim(),
        buttons: group.buttons.map(button => ({
          ...button,
          pendingText: button.pendingText.trim(),
          doneText: button.doneText.trim(),
        })),
      })),
    };
    setTopBarConfig(next);
    setDraft(next);
    setError('');
    setSaved(true);
  };

  const count = (value: string) => Array.from(value).length;
  const orderedStats = [
    ...draft.stats.flatMap(key => TOP_BAR_STATS.filter(item => item.key === key)),
    ...TOP_BAR_STATS.filter(item => !selectedStats.has(item.key)),
  ];

  return (
    <section className="tl-settings-card tl-topbar-card">
      <div className="tl-settings-card-head tl-topbar-head">
        <div>
          <div className="tl-settings-title">{t('topBarSettings.title')}</div>
          <div className="tl-settings-desc">{t('topBarSettings.hint')}</div>
        </div>
        <div className="tl-topbar-actions">
          {saved && <span className="tl-topbar-saved">{t('topBarSettings.saved')}</span>}
          <button type="button" className="tl-btn" onClick={resetDefault}>
            {t('topBarSettings.reset')}
          </button>
          <button type="button" className="tl-btn tl-btn--primary" onClick={save}>
            {t('topBarSettings.save')}
          </button>
        </div>
      </div>

      {error && <div className="tl-notice tl-notice--error tl-settings-error">{error}</div>}

      <div className="tl-topbar-block">
        <div className="tl-settings-card-head tl-topbar-block-head">
          <div>
            <div className="tl-settings-title">{t('topBarSettings.statsTitle')}</div>
            <div className="tl-settings-desc">{t('topBarSettings.statsHint')}</div>
          </div>
        </div>
        <div className="tl-topbar-stat-grid">
          {orderedStats.map(item => {
            const checked = selectedStats.has(item.key);
            const selectedIndex = draft.stats.indexOf(item.key);
            return (
              <div key={item.key} className={`tl-topbar-stat-chip${checked ? ' tl-topbar-stat-chip--on' : ''}`}>
                <label className={`tl-topbar-stat-label${checked ? '' : ' tl-settings-col--off'}`}>
                  <input
                    type="checkbox"
                    className="tl-checkbox"
                    checked={checked}
                    onChange={() => toggleStat(item.key)}
                  />
                  <span title={t(item.labelKey)}>{t(item.labelKey)}</span>
                </label>
                {checked && (
                  <div className="tl-topbar-order-actions">
                    <button
                      type="button"
                      className="tl-icon-btn"
                      disabled={selectedIndex === 0}
                      title={t('topBarSettings.moveUp')}
                      onClick={() => moveStat(item.key, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="tl-icon-btn"
                      disabled={selectedIndex === draft.stats.length - 1}
                      title={t('topBarSettings.moveDown')}
                      onClick={() => moveStat(item.key, 1)}
                    >
                      ↓
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="tl-topbar-block">
        <div className="tl-settings-card-head tl-topbar-block-head">
          <div>
            <div className="tl-settings-title">{t('topBarSettings.groupsTitle')}</div>
            <div className="tl-settings-desc">{t('topBarSettings.groupsHint')}</div>
          </div>
          <button type="button" className="tl-btn" onClick={addGroup}>
            {t('topBarSettings.addGroup')}
          </button>
        </div>

        {draft.groups.length === 0 && (
          <div className="tl-settings-empty">{t('topBarSettings.emptyGroups')}</div>
        )}

        <div className="tl-topbar-groups">
          {draft.groups.map((group, groupIndex) => {
            const open = openGroupId === group.id;
            return (
              <div key={group.id} className={`tl-topbar-group${open ? ' tl-topbar-group--open' : ''}`}>
                <div className="tl-topbar-group-head">
                  <button
                    type="button"
                    className="tl-icon-btn tl-topbar-toggle"
                    aria-expanded={open}
                    title={t('topBarSettings.toggleGroup')}
                    onClick={() => setOpenGroupId(open ? null : group.id)}
                  >
                    {open ? '▾' : '▸'}
                  </button>
                  <input
                    className="tl-input tl-topbar-title-input"
                    maxLength={MAX_GROUP_TITLE_LENGTH}
                    placeholder={t('topBarSettings.groupTitlePlaceholder')}
                    aria-label={t('topBarSettings.groupTitleLabel')}
                    value={group.title}
                    onChange={e => updateGroup(group.id, current => ({ ...current, title: e.target.value }))}
                  />
                  <span className="tl-topbar-counter" title={t('topBarSettings.titleCounter')}>
                    {count(group.title)}/{MAX_GROUP_TITLE_LENGTH}
                  </span>
                  <span className="tl-topbar-count">
                    {t('topBarSettings.buttonCount', { count: group.buttons.length })}
                  </span>
                  <div className="tl-topbar-order-actions">
                    <button
                      type="button"
                      className="tl-icon-btn"
                      disabled={groupIndex === 0}
                      title={t('topBarSettings.moveUp')}
                      onClick={() => moveGroup(group.id, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="tl-icon-btn"
                      disabled={groupIndex === draft.groups.length - 1}
                      title={t('topBarSettings.moveDown')}
                      onClick={() => moveGroup(group.id, 1)}
                    >
                      ↓
                    </button>
                  </div>
                  <button
                    type="button"
                    className="tl-btn tl-btn--danger tl-settings-action"
                    onClick={() => removeGroup(group)}
                  >
                    {t('topBarSettings.deleteGroup')}
                  </button>
                </div>
                {open && (
                  <div className="tl-topbar-buttons">
                    {group.buttons.map((button, buttonIndex) => (
                      <div className="tl-topbar-btn-row" key={button.id}>
                        <input
                          className="tl-input tl-topbar-text-input"
                          placeholder={t('topBarSettings.buttonPending')}
                          aria-label={t('topBarSettings.buttonPending')}
                          value={button.pendingText}
                          onChange={e => updateButton(group.id, button.id, { pendingText: e.target.value })}
                        />
                        <input
                          className="tl-input tl-topbar-text-input"
                          placeholder={t('topBarSettings.buttonDone')}
                          aria-label={t('topBarSettings.buttonDone')}
                          value={button.doneText}
                          onChange={e => updateButton(group.id, button.id, { doneText: e.target.value })}
                        />
                        <select
                          className="tl-select tl-topbar-cycle-select"
                          aria-label={t('topBarSettings.cycleLabel')}
                          title={t('topBarSettings.cycleLabel')}
                          value={button.cycle}
                          onChange={e => updateButton(group.id, button.id, { cycle: e.target.value as ResetCycle })}
                        >
                          {RESET_CYCLES.map(cycle => (
                            <option key={cycle} value={cycle}>{t(CYCLE_LABEL_KEYS[cycle])}</option>
                          ))}
                        </select>
                        <div className="tl-topbar-order-actions">
                          <button
                            type="button"
                            className="tl-icon-btn"
                            disabled={buttonIndex === 0}
                            title={t('topBarSettings.moveUp')}
                            onClick={() => moveButton(group.id, button.id, -1)}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            className="tl-icon-btn"
                            disabled={buttonIndex === group.buttons.length - 1}
                            title={t('topBarSettings.moveDown')}
                            onClick={() => moveButton(group.id, button.id, 1)}
                          >
                            ↓
                          </button>
                        </div>
                        <button
                          type="button"
                          className="tl-btn tl-settings-action"
                          onClick={() => removeButton(group.id, button.id)}
                        >
                          {t('topBarSettings.deleteButton')}
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      className="tl-btn tl-settings-action tl-topbar-add-button"
                      onClick={() => addButton(group.id)}
                    >
                      {t('topBarSettings.addButton')}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
