import type { TaskDerived } from './types';

export interface DashboardStats {
  total: number;
  leaf: number;
  doing: number;
  done: number;
  delayed: number;
  notStarted: number;
  paused: number;
  canceled: number;
  workload: number;
  statusCounts: Record<string, number>;
  tagCounts: Record<string, number>;
  ownerCounts: Record<string, number>;
  delayCounts: Record<'是' | '否' | '待补', number>;
}

/** 仅统计叶子任务。 */
export function buildStats(leafs: readonly TaskDerived[]): DashboardStats {
  const stats: DashboardStats = {
    total: leafs.length,
    leaf: leafs.length,
    doing: 0,
    done: 0,
    delayed: 0,
    notStarted: 0,
    paused: 0,
    canceled: 0,
    workload: 0,
    statusCounts: {},
    tagCounts: {},
    ownerCounts: {},
    delayCounts: { 是: 0, 否: 0, 待补: 0 },
  };
  for (const r of leafs) {
    if (r.status === '进行中') stats.doing++;
    else if (r.status === '已完成') stats.done++;
    else if (r.status === '待启动') stats.notStarted++;
    else if (r.status === '暂停') stats.paused++;
    else if (r.status === '取消') stats.canceled++;
    if (r.isDelayed === '是') stats.delayed++;
    stats.workload += r.workload ?? 0;
    stats.statusCounts[r.status] = (stats.statusCounts[r.status] ?? 0) + 1;
    const tags = (r.taskTag ?? '').split(/[,，;；、]/).map(s => s.trim()).filter(Boolean);
    if (tags.length === 0) {
      stats.tagCounts.__untagged__ = (stats.tagCounts.__untagged__ ?? 0) + 1;
    } else {
      for (const tg of tags) stats.tagCounts[tg] = (stats.tagCounts[tg] ?? 0) + 1;
    }
    const owner = r.owner || '__unassigned__';
    stats.ownerCounts[owner] = (stats.ownerCounts[owner] ?? 0) + 1;
    stats.delayCounts[r.isDelayed] = (stats.delayCounts[r.isDelayed] ?? 0) + 1;
  }
  return stats;
}

export type EChartsOption = Record<string, unknown>;

export function statusPieOption(stats: DashboardStats, statusLabels: Record<string, string>): EChartsOption {
  const data = Object.entries(stats.statusCounts).map(([k, v]) => ({ name: statusLabels[k] ?? k, value: v }));
  return {
    tooltip: { trigger: 'item' },
    series: [{ type: 'pie', radius: ['40%', '70%'], data, label: { formatter: '{b}: {c}' } }],
  };
}

export function tagBarOption(stats: DashboardStats, labelOf: (tag: string) => string = s => s): EChartsOption {
  const data = Object.entries(stats.tagCounts).map(([k, v]) => ({ name: labelOf(k), value: v }));
  return {
    tooltip: { trigger: 'axis' },
    grid: { left: 8, right: 8, top: 8, bottom: 8, containLabel: true },
    xAxis: { type: 'category', data: data.map(d => d.name) },
    yAxis: { type: 'value', minInterval: 1 },
    series: [{ type: 'bar', data: data.map(d => d.value) }],
  };
}

export function ownerBarOption(stats: DashboardStats, labelOf: (owner: string) => string = s => s): EChartsOption {
  const data = Object.entries(stats.ownerCounts).sort((a, b) => b[1] - a[1]);
  return {
    tooltip: { trigger: 'axis' },
    grid: { left: 8, right: 8, top: 8, bottom: 8, containLabel: true },
    xAxis: { type: 'value', minInterval: 1 },
    yAxis: { type: 'category', data: data.map(d => labelOf(d[0])) },
    series: [{ type: 'bar', data: data.map(d => d[1]) }],
  };
}

export function delayPieOption(stats: DashboardStats, delayLabels: Record<string, string>): EChartsOption {
  const data = (['是', '否', '待补'] as const).map(k => ({ name: delayLabels[k] ?? k, value: stats.delayCounts[k] }));
  return {
    tooltip: { trigger: 'item' },
    series: [{ type: 'pie', radius: ['40%', '70%'], data, label: { formatter: '{b}: {c}' } }],
  };
}
