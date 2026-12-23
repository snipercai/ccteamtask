import React, { useMemo, useState } from 'react';
import { db } from '../db';
import { deriveAll, parseDate } from '../compute';
import { useLiveQuery, useToday } from '../hooks';
import type { Translate } from '../i18n';
import { scopedGetItem, scopedSetItem } from '../userStorage';

interface Props {
  t: Translate;
  /** 登录入口 / 当前用户信息，渲染在今日待办数量所在行右侧。 */
  auth?: React.ReactNode;
}

const STORAGE_KEY = 'dsh-ccteamtask:reminder-checks';
const UNFINISHED = ['进行中', '待启动', '暂停'];

type DailyKey = 'morning' | 'evening';
type WeeklyKey = 'taskEntry' | 'rdClose' | 'weeklyReport' | 'standup' | 'nextFocus' | 'nextTopics';
type CheckScope = 'daily' | 'weekly';

interface ReminderChecks {
  date: string;
  daily: Record<DailyKey, boolean>;
  weekStart: string;
  weekly: Record<WeeklyKey, boolean>;
}

interface StoredChecks {
  date?: unknown;
  daily?: Partial<Record<DailyKey, unknown>>;
  weekStart?: unknown;
  weekly?: Partial<Record<WeeklyKey, unknown>>;
}

interface CheckButtonConfig {
  scope: CheckScope;
  key: DailyKey | WeeklyKey;
  pendingKey: string;
  doneKey: string;
}

interface CheckGroupConfig {
  titleKey: string;
  buttons: CheckButtonConfig[];
}

const CHECK_GROUPS: readonly CheckGroupConfig[] = [
  {
    titleKey: 'reminderBar.group.attendance',
    buttons: [
      { scope: 'daily', key: 'morning', pendingKey: 'reminderBar.check.morningPending', doneKey: 'reminderBar.check.morningDone' },
      { scope: 'daily', key: 'evening', pendingKey: 'reminderBar.check.eveningPending', doneKey: 'reminderBar.check.eveningDone' },
    ],
  },
  {
    titleKey: 'reminderBar.group.taskEntry',
    buttons: [
      { scope: 'weekly', key: 'taskEntry', pendingKey: 'reminderBar.check.entryPending', doneKey: 'reminderBar.check.entryDone' },
      { scope: 'weekly', key: 'rdClose', pendingKey: 'reminderBar.check.rdClosePending', doneKey: 'reminderBar.check.rdCloseDone' },
    ],
  },
  {
    titleKey: 'reminderBar.group.standupReport',
    buttons: [
      { scope: 'weekly', key: 'weeklyReport', pendingKey: 'reminderBar.check.reportPending', doneKey: 'reminderBar.check.reportDone' },
      { scope: 'weekly', key: 'standup', pendingKey: 'reminderBar.check.standupPending', doneKey: 'reminderBar.check.standupDone' },
    ],
  },
  {
    titleKey: 'reminderBar.group.nextFocus',
    buttons: [
      { scope: 'weekly', key: 'nextFocus', pendingKey: 'reminderBar.check.nextFocusPending', doneKey: 'reminderBar.check.nextFocusDone' },
    ],
  },
  {
    titleKey: 'reminderBar.group.nextTopics',
    buttons: [
      { scope: 'weekly', key: 'nextTopics', pendingKey: 'reminderBar.check.nextTopicsPending', doneKey: 'reminderBar.check.nextTopicsDone' },
    ],
  },
];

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

function emptyChecks(today: string, weekStart: string): ReminderChecks {
  return {
    date: today,
    daily: { morning: false, evening: false },
    weekStart,
    weekly: { taskEntry: false, rdClose: false, weeklyReport: false, standup: false, nextFocus: false, nextTopics: false },
  };
}

function readChecks(): StoredChecks | null {
  try {
    const raw = scopedGetItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as StoredChecks) : null;
  } catch {
    return null;
  }
}

/** 日期或周变化时丢弃过期状态，保证跨天 / 跨周自动重置。 */
function normalizeChecks(raw: StoredChecks | null, today: string, weekStart: string): ReminderChecks {
  const base = emptyChecks(today, weekStart);
  if (!raw) return base;
  if (raw.date === today && raw.daily && typeof raw.daily === 'object') {
    base.daily = {
      morning: raw.daily.morning === true,
      evening: raw.daily.evening === true,
    };
  }
  if (raw.weekStart === weekStart && raw.weekly && typeof raw.weekly === 'object') {
    base.weekly = {
      taskEntry: raw.weekly.taskEntry === true,
      rdClose: raw.weekly.rdClose === true,
      weeklyReport: raw.weekly.weeklyReport === true,
      standup: raw.weekly.standup === true,
      nextFocus: raw.weekly.nextFocus === true,
      nextTopics: raw.weekly.nextTopics === true,
    };
  }
  return base;
}

function writeChecks(checks: ReminderChecks): void {
  scopedSetItem(STORAGE_KEY, JSON.stringify(checks));
}

export function ReminderBar(props: Props) {
  const { t, auth } = props;
  const today = useToday();
  const records = useLiveQuery(() => db.tasks.toArray(), []) ?? [];
  const weekStart = useMemo(() => {
    const base = parseDate(today);
    return base ? formatDate(mondayOf(base)) : '';
  }, [today]);

  // 统计口径与待办提醒页一致：仅叶子任务、未完成状态；本周排除已延期任务。
  const stats = useMemo(() => {
    const base = parseDate(today);
    if (!base) return { todayCount: 0, weekCount: 0, delayedCount: 0 };
    const monday = mondayOf(base);
    const start = formatDate(monday);
    const end = formatDate(shiftDay(monday, 6));
    const pending = deriveAll(records, today).filter(r => r.isLeaf && UNFINISHED.includes(r.status));
    return {
      todayCount: pending.filter(r => r.plannedDate === today).length,
      weekCount: pending.filter(r => !!r.plannedDate && r.plannedDate >= start && r.plannedDate <= end && r.isDelayed !== '是').length,
      delayedCount: pending.filter(r => r.isDelayed === '是').length,
    };
  }, [records, today]);

  const [stored, setStored] = useState<StoredChecks | null>(() => readChecks());
  const checks = useMemo(() => normalizeChecks(stored, today, weekStart), [stored, today, weekStart]);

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

  const toggle = (scope: CheckScope, key: DailyKey | WeeklyKey) => {
    setStored(prev => {
      const current = normalizeChecks(prev, today, weekStart);
      const next: ReminderChecks = scope === 'daily'
        ? { ...current, daily: { ...current.daily, [key as DailyKey]: !current.daily[key as DailyKey] } }
        : { ...current, weekly: { ...current.weekly, [key as WeeklyKey]: !current.weekly[key as WeeklyKey] } };
      writeChecks(next);
      return next;
    });
  };

  const statItems: Array<[string, number]> = [
    ['reminderBar.stats.today', stats.todayCount],
    ['reminderBar.stats.thisWeek', stats.weekCount],
    ['reminderBar.stats.delayed', stats.delayedCount],
  ];

  return React.createElement('div', { className: 'tl-reminder-bar' },
    React.createElement('div', { className: 'tl-reminder-bar-row tl-reminder-bar-row--stats' },
      statItems.map(([labelKey, count]) => React.createElement('div', { className: 'tl-reminder-stat', key: labelKey },
        React.createElement('span', null, t(labelKey)),
        React.createElement('b', {
          className: 'tl-reminder-stat-value' + (labelKey === 'reminderBar.stats.delayed' && count > 0 ? ' tl-reminder-stat-value--danger' : ''),
        }, String(count)))),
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
    React.createElement('div', { className: 'tl-reminder-bar-row tl-reminder-bar-row--checks' },
      CHECK_GROUPS.map(group => React.createElement('div', { className: 'tl-reminder-group', key: group.titleKey },
        React.createElement('span', { className: 'tl-reminder-group-title' }, t(group.titleKey)),
        group.buttons.map(button => {
          const done = button.scope === 'daily'
            ? checks.daily[button.key as DailyKey]
            : checks.weekly[button.key as WeeklyKey];
          return React.createElement('button', {
            key: button.key,
            type: 'button',
            className: 'tl-reminder-check ' + (done ? 'tl-reminder-check--done' : 'tl-reminder-check--pending'),
            'aria-pressed': done,
            onClick: () => toggle(button.scope, button.key),
          }, t(done ? button.doneKey : button.pendingKey));
        }),
      )),
    ),
  );
}
