/** 会话模型目录的只读投影与展示辅助。 */

export interface ModelSelectionLike {
  provider: string;
  model: string;
  reasoningEffort?: string;
}

export interface ModelDirectoryStateLike {
  current: ModelSelectionLike | null;
  groups: readonly any[];
  status: string;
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

export interface ModelOption {
  provider: string;
  providerName: string;
  model: string;
  modelName: string;
  value: string;
}

export function modelKey(provider: string, model: string): string {
  return `${provider}\u0000${model}`;
}

export function modelOptions(state: ModelDirectoryStateLike | null): ModelOption[] {
  if (!state || !Array.isArray(state.groups)) return [];
  const out: ModelOption[] = [];
  for (const group of state.groups) {
    const provider = String(group?.id ?? '');
    if (!provider) continue;
    const providerName = String(group?.name ?? provider);
    const models = Array.isArray(group?.models) ? group.models : [];
    for (const model of models) {
      const id = String(model?.id ?? '');
      if (!id) continue;
      out.push({
        provider,
        providerName,
        model: id,
        modelName: String(model?.name ?? id),
        value: modelKey(provider, id),
      });
    }
  }
  return out;
}

export function currentModelLabel(state: ModelDirectoryStateLike | null, fallback: string): string {
  const current = state?.current;
  if (!current) return fallback;
  const option = modelOptions(state).find(item => item.value === modelKey(current.provider, current.model));
  return option?.modelName ?? current.model;
}

export function currentModelValue(state: ModelDirectoryStateLike | null): string {
  const current = state?.current;
  return current ? modelKey(current.provider, current.model) : '';
}
