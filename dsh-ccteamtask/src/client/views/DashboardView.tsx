import React, { useEffect, useMemo, useRef } from 'react';
import * as echarts from 'echarts';
import { buildStats, delayPieOption, ownerBarOption, statusPieOption, tagBarOption } from '../dashboard';
import { deriveAll } from '../compute';
import { db } from '../db';
import { useLiveQuery, useToday } from '../hooks';
import { tr, type Translate } from '../i18n';
import { TASK_STATUSES } from '../types';

interface Props { t: Translate }

export function DashboardView(props: Props) {
  const { t } = props;
  const today = useToday();
  const records = useLiveQuery(() => db.tasks.toArray(), []) ?? [];
  const derived = useMemo(() => deriveAll(records, today), [records, today]);
  const leafs = useMemo(() => derived.filter(r => r.isLeaf), [derived]);
  const stats = useMemo(() => buildStats(leafs), [leafs]);

  const refs = [useRef<HTMLDivElement | null>(null), useRef<HTMLDivElement | null>(null), useRef<HTMLDivElement | null>(null), useRef<HTMLDivElement | null>(null)];

  useEffect(() => {
    const charts = refs.map(ref => (ref.current ? echarts.init(ref.current) : null));
    const statusLabels = Object.fromEntries(TASK_STATUSES.map(s => [s, t(`status.${s}`)]));
    const delayLabels = { 是: t('delay.是'), 否: t('delay.否'), 待补: t('delay.待补') };
    charts[0]?.setOption(statusPieOption(stats, statusLabels));
    charts[1]?.setOption(tagBarOption(stats, tg => (tg === '__untagged__' ? t('dashboard.untagged') : tg)));
    charts[2]?.setOption(ownerBarOption(stats, o => (o === '__unassigned__' ? t('dashboard.unassigned') : o)));
    charts[3]?.setOption(delayPieOption(stats, delayLabels));
    return () => { charts.forEach(c => c?.dispose()); };
  }, [stats, t]);

  const cards: Array<[string, string | number]> = [
    ['dashboard.card.total', stats.total],
    ['dashboard.card.leaf', stats.leaf],
    ['dashboard.card.doing', stats.doing],
    ['dashboard.card.done', stats.done],
    ['dashboard.card.delayed', stats.delayed],
    ['dashboard.card.notStarted', stats.notStarted],
    ['dashboard.card.paused', stats.paused],
    ['dashboard.card.canceled', stats.canceled],
    ['dashboard.card.workload', stats.workload],
  ];

  const charts: Array<[string, number]> = [
    ['dashboard.chart.status', 0],
    ['dashboard.chart.tag', 1],
    ['dashboard.chart.owner', 2],
    ['dashboard.chart.delay', 3],
  ];

  return React.createElement('div', { className: 'tl-root', style: { overflow: 'auto' } },
    React.createElement('div', { className: 'tl-hint', style: { paddingTop: 12 } }, t('dashboard.leafOnly')),
    React.createElement('div', { className: 'tl-grid-cards' },
      cards.map(([key, value]) => React.createElement('div', { key, className: 'tl-card' },
        React.createElement('b', null, String(value)),
        React.createElement('span', null, t(key))))),
    React.createElement('div', { className: 'tl-charts' },
      charts.map(([key, idx]) => React.createElement('div', { key, className: 'tl-chart' },
        React.createElement('h4', null, t(key)),
        React.createElement('div', { className: 'tl-chart-box', ref: refs[idx] })))),
  );
}
