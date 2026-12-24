import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  badgeTextOf,
  currentModelChoice,
  effectiveEffort,
  effectiveEffortLabel,
  effortChoices,
  filterModelGroups,
  isAccountProvider,
  modelNameOf,
  orderedProviderGroups,
  type ModelCatalogModelLike,
  type ModelDirectoryStateLike,
  type ModelSelectionLike,
} from '../chat/model';
import type { Translate } from '../i18n';

type Pane = 'root' | 'model' | 'effort';

interface SelectResult {
  ok: boolean;
  error?: { code?: string; message?: string };
}

interface Props {
  t: Translate;
  state: ModelDirectoryStateLike | null;
  disabled?: boolean;
  onOpen: () => void;
  onReload: () => void;
  onSelect: (selection: ModelSelectionLike) => Promise<SelectResult | undefined>;
}

function ModelIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path
        d="M3 4.5h10M3 8h10M3 11.5h6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

function ChevronDown({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
      <path
        d="M3 4.5L6 7.5L9 4.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ChevronRight({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
      <path
        d="M4.5 3L7.5 6L4.5 9"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden="true">
      <path
        d="M2.5 7.2L5.6 10.3L11.5 4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path
        d="M4 4l8 8M12 4l-8 8"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * 个人台账助手模型选择器：复用宿主 modelDirectories 会话目录，
 * 交互与布局对齐 DSH 原生 composer 模型菜单（根菜单 / 模型列表 / 推理等级）。
 */
export function ModelMenu({ t, state, disabled, onOpen, onReload, onSelect }: Props) {
  const [open, setOpen] = useState(false);
  const [pane, setPane] = useState<Pane>('root');
  const [query, setQuery] = useState('');
  const [highlighted, setHighlighted] = useState<number | null>(null);
  const [selectError, setSelectError] = useState<string | null>(null);
  const [selectionFocus, setSelectionFocus] = useState(false);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const groups = useMemo(() => orderedProviderGroups(state), [state]);
  const choiceCount = useMemo(() => groups.reduce((sum, group) => sum + group.models.length, 0), [groups]);
  const showSearch = choiceCount > 4;
  const filteredGroups = useMemo(() => filterModelGroups(groups, showSearch ? query : ''), [groups, query, showSearch]);
  const visibleModels = useMemo(
    () => filteredGroups.flatMap(group => group.models.map(model => ({ provider: group.id, model }))),
    [filteredGroups],
  );
  const current = state?.current ?? null;
  const currentChoice = currentModelChoice(state);
  const reasoning = currentChoice?.reasoning;
  const pending = state?.pending ?? null;
  const busy = pending !== null || state?.status === 'selecting';
  const loading = !state || state.status === 'idle' || state.status === 'loading';
  const effortValue = effectiveEffort(state);
  const effortLabel = effectiveEffortLabel(state, t('chat.model.effortDefault'));
  const currentVisibleIndex = visibleModels.findIndex(item =>
    item.provider === current?.provider && item.model.id === current?.model);
  const activeIndex = Math.min(
    highlighted ?? Math.max(0, currentVisibleIndex),
    Math.max(0, visibleModels.length - 1),
  );

  const providerLabel = useCallback(
    (id: string, fallback?: string) => (isAccountProvider(id) ? t('chat.model.providerAccount') : fallback || id),
    [t],
  );

  const triggerModelLabel = currentChoice
    ? modelNameOf(currentChoice.model)
    : loading
      ? t('chat.model.loading')
      : t('chat.model.select');
  const triggerLabel = effortLabel === undefined ? triggerModelLabel : `${triggerModelLabel} · ${effortLabel}`;
  const triggerAria = loading && !currentChoice
    ? t('chat.model.loading')
    : currentChoice
      ? triggerAriaLabel(t, triggerModelLabel, effortLabel)
      : t('chat.model.select');

  const close = useCallback((restoreFocus = false) => {
    setOpen(false);
    setPane('root');
    setQuery('');
    setHighlighted(null);
    setSelectError(null);
    if (restoreFocus) queueMicrotask(() => triggerRef.current?.focus());
  }, []);

  const show = useCallback(() => {
    setSelectionFocus(false);
    setSelectError(null);
    setQuery('');
    setHighlighted(null);
    triggerRef.current?.focus();
    setPane(currentChoice ? 'root' : 'model');
    setOpen(true);
    onOpen();
  }, [currentChoice, onOpen]);

  useEffect(() => {
    if (!open) return undefined;
    const closeOutside = (event: MouseEvent) => {
      if (rootRef.current?.contains(event.target as Node) === true) return;
      close();
    };
    document.addEventListener('mousedown', closeOutside);
    document.addEventListener('pointerdown', closeOutside);
    return () => {
      document.removeEventListener('mousedown', closeOutside);
      document.removeEventListener('pointerdown', closeOutside);
    };
  }, [open, close]);

  useEffect(() => {
    if (!open || pane !== 'model' || !showSearch) return;
    searchRef.current?.focus();
  }, [open, pane, showSearch]);

  useEffect(() => {
    if (!open || pane !== 'model' || activeIndex < 0) return;
    itemRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [open, pane, activeIndex]);

  useEffect(() => {
    if (!showSearch) {
      setQuery('');
      setHighlighted(null);
    }
  }, [showSearch]);

  const failureText = (error?: { code?: string; message?: string }) => {
    if (error?.code === 'session/writer-held') return t('chat.model.sessionInUse');
    const message = `${error?.code ?? ''}${error?.code && error?.message ? ': ' : ''}${error?.message ?? ''}`;
    return t('chat.model.actionFailed', { message: message || 'unknown error' });
  };

  const submit = async (selection: ModelSelectionLike) => {
    if (busy) return;
    setSelectError(null);
    setSelectionFocus(true);
    triggerRef.current?.focus();
    try {
      const result = await onSelect(selection);
      if (result && result.ok === false) {
        setSelectError(failureText(result.error));
        return;
      }
      setOpen(false);
      setPane('root');
      setQuery('');
      setHighlighted(null);
      queueMicrotask(() => triggerRef.current?.focus());
    } catch (error) {
      setSelectError(failureText({
        message: error instanceof Error ? error.message : String(error),
      }));
    }
  };

  const closeAfterSelection = () => {
    setSelectionFocus(true);
    close(true);
  };

  const chooseModel = (provider: string, model: ModelCatalogModelLike) => {
    if (current?.provider === provider && current.model === model.id) {
      closeAfterSelection();
      return;
    }
    void submit({ provider, model: model.id });
  };

  const chooseEffort = (effort: string | undefined) => {
    if (!current) return;
    if (effortValue === effort) {
      closeAfterSelection();
      return;
    }
    void submit({
      provider: current.provider,
      model: current.model,
      ...(effort === undefined ? {} : { reasoningEffort: effort }),
    });
  };

  const drill = (next: Pane) => {
    setQuery('');
    setHighlighted(null);
    setSelectError(null);
    setPane(next);
  };

  const moveFocus = (offset: number) => {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>(
      'button[role="menuitem"]:not([disabled]), button[role="menuitemradio"]:not([disabled])',
    ) ?? []);
    if (items.length === 0) return;
    const active = items.findIndex(item => item === document.activeElement);
    const next = active === -1
      ? (offset > 0 ? 0 : items.length - 1)
      : (active + offset + items.length) % items.length;
    items[next]?.focus();
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      if (pane !== 'root' && currentChoice) {
        setPane('root');
        setSelectError(null);
      } else {
        close(true);
      }
      return;
    }
    if (!open) return;
    if (pane === 'model' && showSearch && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      if (!busy && visibleModels.length > 0) {
        const direction = event.key === 'ArrowDown' ? 1 : -1;
        setHighlighted((activeIndex + direction + visibleModels.length) % visibleModels.length);
        searchRef.current?.focus();
      }
      return;
    }
    if (pane === 'model' && showSearch && event.target === searchRef.current
      && (event.key === 'Enter' || event.key === 'Tab')) {
      if (event.key === 'Tab' && event.shiftKey) return;
      if (event.key === 'Tab' && visibleModels.length === 0) return;
      event.preventDefault();
      const highlightedModel = visibleModels[activeIndex];
      if (!busy && highlightedModel) chooseModel(highlightedModel.provider, highlightedModel.model);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      moveFocus(event.key === 'ArrowDown' ? 1 : -1);
    }
  };

  const onBlur = (event: React.FocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget as Node | null;
    if (next && rootRef.current?.contains(next)) return;
    if (open) close();
  };

  let flatIndex = -1;
  const nextIndex = (provider: string, modelId: string) => visibleModels.findIndex(item =>
    item.provider === provider && item.model.id === modelId);

  let itemIndex = 0;
  const itemRef = () => {
    const at = itemIndex++;
    return (node: HTMLButtonElement | null) => {
      itemRefs.current[at] = node;
    };
  };

  const errorStrip = selectError && (
    <div className="tl-model-error" role="alert">{selectError}</div>
  );
  const catalogError = state?.status === 'error'
    ? (
      <div className="tl-model-error" role="alert">
        <span>{t('chat.model.actionFailed', { message: state.error || t('chat.model.failed') })}</span>
        <button type="button" className="tl-model-retry" onClick={onReload}>{t('chat.model.reload')}</button>
      </div>
    )
    : null;
  const failures = state?.failures ?? [];

  return (
    <div
      ref={rootRef}
      className="tl-model"
      onKeyDown={onKeyDown}
      onBlur={onBlur}
      onMouseDown={event => {
        const target = event.target as Partial<Element>;
        if (target.closest?.('button') != null
          || (menuRef.current?.contains(event.target as Node) === true
            && target.closest?.('a[href], input, select, textarea, [role="button"], [contenteditable], [tabindex]') === null)
        ) event.preventDefault();
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="tl-model-trigger"
        aria-label={triggerAria}
        aria-haspopup="menu"
        aria-expanded={open}
        title={triggerLabel}
        aria-busy={busy}
        data-selection-focus={selectionFocus ? '' : undefined}
        onBlur={() => setSelectionFocus(false)}
        disabled={disabled}
        onClick={() => {
          if (open) close(true);
          else show();
        }}
      >
        <ModelIcon className="tl-model-trigger-icon" />
        <span className="tl-model-trigger-label">{triggerModelLabel}</span>
        {effortLabel !== undefined && <span className="tl-model-trigger-effort">{effortLabel}</span>}
        {busy
          ? <span className="tl-model-spinner" aria-hidden="true" />
          : <ChevronDown className={'tl-model-chevron' + (open ? ' tl-model-chevron--open' : '')} />}
      </button>

      {open && (
        <div
          ref={menuRef}
          className={'tl-model-menu' + (pane !== 'model' ? ' tl-model-menu--root' : '')}
          role={pane === 'model' ? 'group' : 'menu'}
          aria-label={t('chat.model.menuAria')}
          aria-busy={loading || busy}
        >
          {errorStrip}

          {pane === 'root' && (
            <>
              <button ref={itemRef()} type="button" role="menuitem" className="tl-model-cell" onClick={() => drill('model')}>
                <span className="tl-model-cell-label">{t('chat.model.label')}</span>
                <span className="tl-model-cell-value">
                  {currentChoice ? modelNameOf(currentChoice.model) : triggerModelLabel}
                </span>
                <ChevronRight className="tl-model-cell-chevron" />
              </button>
              {reasoning !== undefined && (
                <button ref={itemRef()} type="button" role="menuitem" className="tl-model-cell" onClick={() => drill('effort')}>
                  <span className="tl-model-cell-label">{t('chat.model.effort')}</span>
                  <span className="tl-model-cell-value">{effortLabel}</span>
                  <ChevronRight className="tl-model-cell-chevron" />
                </button>
              )}
            </>
          )}

          {pane === 'model' && (
            <>
              {showSearch && (
                <div className="tl-model-search-row">
                  <input
                    ref={searchRef}
                    className="tl-model-search"
                    type="text"
                    role="searchbox"
                    aria-label={t('chat.model.searchPlaceholder')}
                    placeholder={t('chat.model.searchPlaceholder')}
                    value={query}
                    readOnly={busy}
                    onChange={event => {
                      setQuery(event.target.value);
                      setHighlighted(0);
                    }}
                  />
                  {query !== '' && (
                    <button
                      type="button"
                      className="tl-model-search-clear"
                      aria-label={t('chat.model.searchClear')}
                      disabled={busy}
                      onClick={() => {
                        setQuery('');
                        setHighlighted(0);
                        searchRef.current?.focus();
                      }}
                    >
                      <CloseIcon />
                    </button>
                  )}
                </div>
              )}
              {loading && <div className="tl-model-status">{t('chat.model.refreshing')}</div>}
              {catalogError}
              {failures.map(failure => (
                <div className="tl-model-warning" key={failure.id}>
                  <span>
                    {t('chat.model.groupLoadFailed', {
                      name: providerLabel(failure.id, failure.name),
                      message: failure.message ?? '',
                    })}
                  </span>
                  <button type="button" className="tl-model-retry" onClick={onReload}>{t('chat.model.reload')}</button>
                </div>
              ))}
              <div className="tl-model-groups" role="menu" aria-label={t('chat.model.label')} hidden={filteredGroups.length === 0}>
                {filteredGroups.map(group => (
                  <section className="tl-model-group" role="group" key={group.id}>
                    <div className="tl-model-group-title">{providerLabel(group.id, group.name)}</div>
                    {group.models.map(model => {
                      flatIndex = nextIndex(group.id, model.id);
                      const selected = current?.provider === group.id && current.model === model.id;
                      const pendingRow = pending?.provider === group.id && pending.model === model.id;
                      const badge = badgeTextOf(model.badge);
                      return (
                        <button
                          ref={itemRef()}
                          key={model.id}
                          type="button"
                          role="menuitemradio"
                          aria-checked={selected}
                          data-highlighted={flatIndex === activeIndex ? '' : undefined}
                          className={'tl-model-option'
                            + (selected ? ' tl-model-option--selected' : '')
                            + (flatIndex === activeIndex ? ' tl-model-option--active' : '')}
                          title={modelNameOf(model)}
                          disabled={busy}
                          onMouseMove={() => {
                            if (showSearch && flatIndex !== activeIndex) setHighlighted(flatIndex);
                          }}
                          onClick={() => chooseModel(group.id, model)}
                        >
                          <span className="tl-model-option-copy">
                            <span className="tl-model-option-name">{modelNameOf(model)}</span>
                            {badge && <span className="tl-model-option-badge">{badge}</span>}
                          </span>
                          <span className="tl-model-option-check">
                            {pendingRow
                              ? <span className="tl-model-spinner" aria-hidden="true" />
                              : selected ? <CheckIcon /> : null}
                          </span>
                        </button>
                      );
                    })}
                  </section>
                ))}
              </div>
              {!loading && state?.status === 'ready' && filteredGroups.length === 0 && (
                <div className="tl-model-status" role="status">
                  {choiceCount === 0 ? t('chat.model.empty') : t('chat.model.searchEmpty')}
                </div>
              )}
            </>
          )}

          {pane === 'effort' && (
            <>
              {catalogError}
              <div className="tl-model-groups" role="menu" aria-label={t('chat.model.effort')}>
                {effortChoices(state, t('chat.model.effortDefault')).length === 0
                  ? <div className="tl-model-status">{t('chat.model.emptyEfforts')}</div>
                  : effortChoices(state, t('chat.model.effortDefault')).map(level => {
                    const selected = effortValue === level.effort;
                    const pendingRow = pending !== null && current !== null
                      && pending.provider === current.provider && pending.model === current.model
                      && pending.reasoningEffort === level.effort;
                    return (
                      <button
                        ref={itemRef()}
                        key={level.key}
                        type="button"
                        role="menuitemradio"
                        aria-checked={selected}
                        className={'tl-model-option' + (selected ? ' tl-model-option--selected' : '')}
                        disabled={busy}
                        onClick={() => chooseEffort(level.effort)}
                      >
                        <span className="tl-model-option-copy">
                          <span className="tl-model-option-name">{level.label}</span>
                        </span>
                        <span className="tl-model-option-check">
                          {pendingRow
                            ? <span className="tl-model-spinner" aria-hidden="true" />
                            : selected ? <CheckIcon /> : null}
                        </span>
                      </button>
                    );
                  })}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function triggerAriaLabel(t: Translate, model: string, effort?: string): string {
  return effort === undefined
    ? t('chat.model.triggerAria', { model })
    : t('chat.model.triggerAriaEffort', { model, effort });
}
