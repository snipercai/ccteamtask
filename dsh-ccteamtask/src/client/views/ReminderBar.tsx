import React, { useMemo, useState } from 'react';
import { db, getTeamDb } from '../db';
import { deriveAll, parseDate } from '../compute';
import { useLiveQuery, useToday } from '../hooks';
import type { Translate } from '../i18n';
import { scopedGetItem, scopedSetItem } from '../userStorage';
import { useTablePrefs } from '../store';
import { buildTeamRows } from '../team/views/TeamLedgerView';
import type { UserSummary } from '../teamStore';
import type { Identity } from '../auth/tokenStore';
import {
  computeTopBarStats,
  periodKeyFor,
  resolveTopBarConfig,
  TOP_BAR_STATS,
  type TopBarButtonConfig,
  type TopBarStatTask,
} from '../reminderBarConfig';
import type { OwnerScope } from './ReminderView';

interface Props {
  t: Translate;
  /** 登录入口 / 当前用户信息，渲染在今日待办数量所在行右侧。 */
  auth?: React.ReactNode;
  identity: Identity | null;
  /** 待办提醒页负责人范围筛选，顶部统计同步按该范围计算。 */
  ownerScope: OwnerScope;
}

const STORAGE_KEY = 'dsh-ccteamtask:reminder-checks';

interface CheckState {
  periodKey: string;
  done: boolean;
}

interface StoredChecksV2 {
  version: 2;
  checks: Record<string, CheckState>;
}

const LEGACY_WEEKLY_KEYS = ['taskEntry', 'rdClose', 'weeklyReport', 'standup', 'nextFocus', 'nextTopics'] as const;

/** 格式化为 YYYY-MM-DD。 */
function formatDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** 本周一（周一为一周第一天）。 */
function mondayOf(base: Date): Date {
  const offset = (base.getDay() + 6) % 7;
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() - offset);
}

/** 在基准日期上偏移若干天。 */
function shiftDay(base: Date, days: number): Date {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
}

function readChecks(): unknown {
  try {
    const raw = scopedGetItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

/** 归一化勾选状态：兼容旧版 daily/weekly 结构，跨周期项由渲染时比对 periodKey 自动失效。 */
function normalizeChecks(raw: unknown, today: string, weekStart: string): Record<string, CheckState> {
  const result: Record<string, CheckState> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
  const o = raw as Record<string, unknown>;
  if (o.version === 2 && o.checks && typeof o.checks === 'object' && !Array.isArray(o.checks)) {
    for (const [id, value] of Object.entries(o.checks as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      const v = value as Record<string, unknown>;
      if (typeof v.periodKey === 'string' && typeof v.done === 'boolean') {
        result[id] = { periodKey: v.periodKey, done: v.done };
      }
    }
    return result;
  }
  const daily = o.daily && typeof o.daily === 'object' ? (o.daily as Record<string, unknown>) : null;
  if (o.date === today && daily) {
    for (const key of ['morning', 'evening']) {
      if (daily[key] === true) result[key] = { periodKey: today, done: true };
    }
  }
  const weekly = o.weekly && typeof o.weekly === 'object' ? (o.weekly as Record<string, unknown>) : null;
  if (o.weekStart === weekStart && weekly) {
    for (const key of LEGACY_WEEKLY_KEYS) {
      if (weekly[key] === true) result[key] = { periodKey: weekStart, done: true };
    }
  }
  return result;
}

function writeChecks(checks: Record<string, CheckState>): void {
  const stored: StoredChecksV2 = { version: 2, checks };
  scopedSetItem(STORAGE_KEY, JSON.stringify(stored));
}

export function ReminderBar(props: Props) {
  const { t, auth, identity, ownerScope } = props;
  const today = useToday();
  const records = useLiveQuery(() => db.tasks.toArray(), []) ?? [];
  const teamTasks = useLiveQuery(() => getTeamDb().teamTasks.toArray(), []) ?? [];
  const teamUsers =
    useLiveQuery(async () => {
      const row = await getTeamDb().kv.get('users');
      return (row?.value as UserSummary[]) ?? [];
    }, []) ?? [];
  const weekStart = useMemo(() => {
    const base = parseDate(today);
    return base ? formatDate(mondayOf(base)) : '';
  }, [today]);

  const rawTopBarConfig = useTablePrefs(s => s.topBarConfig);
  const topBarConfig = useMemo(() => resolveTopBarConfig(rawTopBarConfig, t), [rawTopBarConfig, t]);

  // 统计口径：聚合个人台账与团队台账的叶子任务；周期待办不含已延期任务，避免与延期数重复。
  // 与待办提醒页一致按负责人范围筛选：团队=所有人，本人=负责人为当前登录用户（未登录为空）。
  const stats = useMemo(() => {
    const all = [...deriveAll(records, today), ...buildTeamRows(teamTasks, teamUsers, today)];
    const me = (identity?.name ?? '').trim();
    const rows: TopBarStatTask[] = ownerScope === 'team'
      ? all
      : me ? all.filter(r => (r.owner ?? '').trim() === me) : [];
    return computeTopBarStats(rows, today);
  }, [records, teamTasks, teamUsers, today, ownerScope, identity]);

  const [stored, setStored] = useState<unknown>(() => readChecks());
  const checks = useMemo(() => normalizeChecks(stored, today, weekStart), [stored, today, weekStart]);

  const isButtonDone = (button: TopBarButtonConfig): boolean => {
    const key = periodKeyFor(button.cycle, today);
    if (!key) return false;
    const entry = checks[button.id];
    return !!entry && entry.periodKey === key && entry.done;
  };

  const toggle = (button: TopBarButtonConfig) => {
    const key = periodKeyFor(button.cycle, today);
    if (!key) return;
    setStored(prev => {
      const current = normalizeChecks(prev, today, weekStart);
      const entry = current[button.id];
      const done = !!entry && entry.periodKey === key && entry.done;
      const next = { ...current, [button.id]: { periodKey: key, done: !done } };
      writeChecks(next);
      return { version: 2, checks: next };
    });
  };

  const dateLabel = useMemo(() => {
    const base = parseDate(today);
    if (!base) return '';
    const weekday = base.getDay() === 0 ? 7 : base.getDay();
    return t('reminderBar.dateFormat', {
      year: base.getFullYear(),
      month: String(base.getMonth() + 1).padStart(2, '0'),
      day: String(base.getDate()).padStart(2, '0'),
      weekday: t(`reminderBar.weekday.${weekday}`),
    });
  }, [today, t]);

  const weekDays = useMemo(() => {
    const base = parseDate(today);
    if (!base) return [];
    const monday = mondayOf(base);
    const todayIndex = (base.getDay() + 6) % 7;
    return Array.from({ length: 7 }, (_, index) => {
      const date = shiftDay(monday, index);
      return {
        key: formatDate(date),
        weekdayKey: `reminderBar.weekShort.${index + 1}`,
        day: String(date.getDate()),
        isToday: index === todayIndex,
      };
    });
  }, [today]);

  const statItems = topBarConfig.stats.flatMap(key => {
    const item = TOP_BAR_STATS.find(entry => entry.key === key);
    return item ? [{ key, labelKey: item.labelKey, count: stats[key] }] : [];
  });

  return React.createElement('div', { className: 'tl-reminder-bar' },
    React.createElement('div', { className: 'tl-reminder-bar-row tl-reminder-bar-row--stats' },
      statItems.map(item => React.createElement('div', { className: 'tl-reminder-stat', key: item.key },
        React.createElement('span', null, t(item.labelKey)),
        React.createElement('b', {
          className: 'tl-reminder-stat-value' + (item.key === 'delayed' && item.count > 0 ? ' tl-reminder-stat-value--danger' : ''),
        }, String(item.count)))),
      (dateLabel || weekDays.length > 0) && React.createElement('div', { className: 'tl-reminder-date-block' },
        dateLabel && React.createElement('span', { className: 'tl-reminder-date' }, dateLabel),
        weekDays.length > 0 && React.createElement('div', { className: 'tl-reminder-week' },
          weekDays.map(day => React.createElement('div', {
            key: day.key,
            className: 'tl-reminder-day' + (day.isToday ? ' tl-reminder-day--today' : ''),
            title: day.key,
          },
            React.createElement('span', { className: 'tl-reminder-day-label' }, t(day.weekdayKey)),
            React.createElement('b', { className: 'tl-reminder-day-num' }, day.day)))),
      ),
      auth && React.createElement('div', { className: 'tl-reminder-auth' }, auth),
    ),
    topBarConfig.groups.length > 0 && React.createElement('div', { className: 'tl-reminder-bar-row tl-reminder-bar-row--checks' },
      topBarConfig.groups.map(group => React.createElement('div', { className: 'tl-reminder-group', key: group.id },
        React.createElement('span', { className: 'tl-reminder-group-title' }, group.title),
        group.buttons.map(button => {
          const done = isButtonDone(button);
          return React.createElement('button', {
            key: button.id,
            type: 'button',
            className: 'tl-reminder-check ' + (done ? 'tl-reminder-check--done' : 'tl-reminder-check--pending'),
            'aria-pressed': done,
            onClick: () => toggle(button),
          }, done ? button.doneText : button.pendingText);
        }),
      )),
    ),
  );
}
