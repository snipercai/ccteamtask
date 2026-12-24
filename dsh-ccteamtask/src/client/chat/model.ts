/** 会话模型目录的只读投影、搜索与展示辅助（对齐 DSH 原生 ModelSelect 语义）。 */

export interface ModelSelectionLike {
  provider: string;
  model: string;
  reasoningEffort?: string;
}

export interface ModelReasoningEffortLike {
  id: string;
  name?: string;
}

export interface ModelReasoningLike {
  defaultEffort?: string;
  efforts?: readonly ModelReasoningEffortLike[];
}

export interface ModelCatalogModelLike {
  id: string;
  name?: string;
  description?: string;
  reasoning?: ModelReasoningLike;
  badge?: { tone?: string; text?: string | Record<string, string> };
}

export interface ModelProviderGroupLike {
  id: string;
  name?: string;
  models?: readonly ModelCatalogModelLike[];
}

export interface ModelProviderFailureLike {
  id: string;
  name?: string;
  message?: string;
}

export interface ModelDirectoryStateLike {
  current: ModelSelectionLike | null;
  retainedEffort?: string;
  routable?: boolean | null;
  groups: readonly ModelProviderGroupLike[];
  failures?: readonly ModelProviderFailureLike[];
  status: string;
  pending?: ModelSelectionLike | null;
  error: string | null;
}

export interface ModelDirectoryLike {
  store: {
    getSnapshot(): ModelDirectoryStateLike;
    subscribe(listener: () => void): () => void;
  };
  load(): Promise<unknown>;
  select(selection: ModelSelectionLike): Promise<{ ok: boolean; error?: { code?: string; message?: string } }>;
}

/** index.ts 桥接对象：服务异步就绪，directoryFor 始终委托给当前服务实例。 */
export interface ModelDirectoryServiceLike {
  getSnapshot?: () => unknown;
  subscribe?: (listener: () => void) => () => void;
  directoryFor: (sessionId: string) => ModelDirectoryLike;
}

export interface OrderedModelGroup {
  id: string;
  name: string;
  models: readonly ModelCatalogModelLike[];
}

export interface ModelChoice {
  provider: string;
  providerName: string;
  model: ModelCatalogModelLike;
  reasoning?: ModelReasoningLike;
}

export interface EffortChoice {
  key: string;
  effort: string | undefined;
  label: string;
}

/** DeepSeek 自有渠道不展示关闭思考的 off 档（除非它是默认档）。 */
export const OFF_HIDDEN_PROVIDERS: ReadonlySet<string> = new Set(['deepseek-account', 'deepseek-official']);

export function isAccountProvider(provider: string): boolean {
  return provider === 'deepseek-account';
}

export function modelNameOf(model: ModelCatalogModelLike): string {
  return model.name || model.id;
}

export function badgeTextOf(badge: ModelCatalogModelLike['badge']): string | undefined {
  if (!badge || badge.text === undefined) return undefined;
  if (typeof badge.text === 'string') return badge.text;
  if (badge.text && typeof badge.text === 'object') {
    return badge.text.zh ?? badge.text.en ?? Object.values(badge.text)[0];
  }
  return undefined;
}

/** 原生排序：DeepSeek 账号 → DeepSeek 官方 → 其余保持目录顺序。 */
export function orderedProviderGroups(state: ModelDirectoryStateLike | null): OrderedModelGroup[] {
  if (!state || !Array.isArray(state.groups)) return [];
  const rank = (id: string) => (id === 'deepseek-account' ? 0 : id === 'deepseek-official' ? 1 : 2);
  return [...state.groups]
    .filter(group => Boolean(group?.id))
    .sort((left, right) => rank(left.id) - rank(right.id))
    .map(group => ({
      id: group.id,
      name: group.name || group.id,
      models: Array.isArray(group.models) ? group.models.filter(model => Boolean(model?.id)) : [],
    }));
}

export function findModelChoice(
  state: ModelDirectoryStateLike | null,
  provider?: string | null,
  model?: string | null,
): ModelChoice | null {
  if (!state || !provider || !model) return null;
  for (const group of orderedProviderGroups(state)) {
    if (group.id !== provider) continue;
    const found = group.models.find(item => item.id === model);
    if (found) return { provider: group.id, providerName: group.name, model: found, reasoning: found.reasoning };
  }
  return null;
}

export function currentModelChoice(state: ModelDirectoryStateLike | null): ModelChoice | null {
  const current = state?.current;
  if (!current) return null;
  return findModelChoice(state, current.provider, current.model);
}

export function effectiveEffort(state: ModelDirectoryStateLike | null): string | undefined {
  const choice = currentModelChoice(state);
  if (!choice) return undefined;
  return state?.current?.reasoningEffort ?? choice.reasoning?.defaultEffort;
}

export function effectiveEffortLabel(
  state: ModelDirectoryStateLike | null,
  defaultEffortLabel: string,
): string | undefined {
  const choice = currentModelChoice(state);
  if (!choice) return undefined;
  const reasoning = choice.reasoning;
  if (!reasoning) return state?.retainedEffort;
  const effort = effectiveEffort(state);
  if (effort === undefined) return defaultEffortLabel;
  return reasoning.efforts?.find(level => level.id === effort)?.name ?? effort;
}

export function effortChoices(
  state: ModelDirectoryStateLike | null,
  defaultEffortLabel: string,
): EffortChoice[] {
  const choice = currentModelChoice(state);
  const reasoning = choice?.reasoning;
  if (!choice || !reasoning) return [];
  const hidesOff = OFF_HIDDEN_PROVIDERS.has(choice.provider);
  const offered = (reasoning.efforts ?? []).filter(effort =>
    !hidesOff || effort.id !== 'off' || effort.id === reasoning.defaultEffort);
  const out: EffortChoice[] = [];
  if (reasoning.defaultEffort === undefined) {
    out.push({ key: 'provider-default', effort: undefined, label: defaultEffortLabel });
  }
  for (const effort of offered) {
    out.push({ key: `effort:${effort.id}`, effort: effort.id, label: effort.name || effort.id });
  }
  return out;
}

/**
 * 模型名搜索：忽略大小写与首尾空格的有序子序列匹配；前缀匹配优先，其次匹配紧凑度与目录顺序。
 * 空查询返回原目录顺序。
 */
function scoreMatch(text: string, query: string): number | null {
  const haystack = text.toLowerCase();
  let cursor = 0;
  let first = -1;
  let gaps = 0;
  for (const char of query) {
    const found = haystack.indexOf(char, cursor);
    if (found < 0) return null;
    if (first < 0) first = found;
    gaps += found - cursor;
    cursor = found + 1;
  }
  const prefix = first === 0 ? 0 : 1;
  return prefix * 1000 + gaps;
}

export function filterModelGroups(groups: readonly OrderedModelGroup[], query: string): OrderedModelGroup[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...groups];
  const out: OrderedModelGroup[] = [];
  for (const group of groups) {
    const ranked = group.models
      .map((model, index) => {
        const nameScore = scoreMatch(modelNameOf(model), needle);
        const idScore = scoreMatch(model.id, needle);
        const scores = [nameScore, idScore].filter((value): value is number => value !== null);
        return { model, index, score: scores.length > 0 ? Math.min(...scores) : null };
      })
      .filter(item => item.score !== null)
      .sort((left, right) => (left.score as number) - (right.score as number) || left.index - right.index)
      .map(item => item.model);
    if (ranked.length > 0) out.push({ ...group, models: ranked });
  }
  return out;
}
