import { installI18n, I18N_NS, tr } from './i18n';
import { installLogger, log } from './logger';
import { startSyncScheduler } from './sync';
import { PanelIcon } from './PanelIcon';
import { TeamRoot } from './team/TeamRoot';

/** 硬依赖：slots/layout/sessions/remote；locale 与 uiWorkspace 走动态获取。 */
export const inject = ['slots', 'layout', 'sessions', 'remote'];

interface SkillEntryLike {
  name: string;
  description?: string;
  modelInvocable?: boolean;
}

interface SkillsBridge {
  list: (sessionId: string, signal?: AbortSignal) => Promise<SkillEntryLike[]>;
}

/** 技能目录同样只能在注入作用域内读取，这里暴露一个最小列表接口。 */
function createSkillsBridge(ctx: any): SkillsBridge {
  let fetch: ((sessionId: string, signal?: AbortSignal) => Promise<SkillEntryLike[]>) | null = null;
  if (typeof ctx.inject === 'function') {
    ctx.inject(['remote', 'remote.skills'], (child: any) => {
      fetch = async (sessionId, signal) => {
        const result = await child.remote.skills.list({ sessionId }, signal);
        if (!result || result.ok === false) {
          const code = result?.error?.code ?? 'skills/list-failed';
          const message = result?.error?.message ?? 'skill catalog failed';
          throw new Error(`${code}: ${message}`);
        }
        return Array.isArray(result.value?.skills) ? result.value.skills : [];
      };
    });
  }
  return {
    list: async (sessionId, signal) => (fetch ? fetch(sessionId, signal) : []),
  };
}

interface SessionHome {
  workspaceId?: string;
  cwd?: string;
}

/**
 * 为台账对话准备专用工作区：~/.dsh/ccteamtask。
 * 优先用 browse 能力创建目录；桌面端只有 native picker 时，改为从现有会话 cwd
 * 推导路径，必要时让用户通过系统文件夹选择器指定。
 */
function createSessionHomeResolver(
  ctx: any,
  uiWorkspace: any,
): (title: string, options?: { pick?: boolean }) => Promise<SessionHome | null> {
  const workspaces = ctx.get?.('workspaces');
  let cached: Promise<SessionHome | null> | null = null;
  const normalize = (value: string) => value.replace(/[\\/]+/g, '/').toLowerCase();

  const register = async (path: string, title: string): Promise<SessionHome> => {
    const items = workspaces.list.getSnapshot().items ?? [];
    const existing = items.find((item: any) => typeof item.path === 'string' && normalize(item.path) === normalize(path));
    if (existing) {
      if (title && existing.title !== title && typeof workspaces.rename === 'function') {
        try {
          await workspaces.rename(existing.workspaceId, title);
        } catch {
          // 重命名失败不影响归属。
        }
      }
      log('info', 'workspace', `reuse ledger workspace: ${String(existing.workspaceId)}`);
      return { workspaceId: existing.workspaceId, cwd: existing.path };
    }
    const created = await workspaces.create({ path });
    log('info', 'workspace', `create ledger workspace: ${String(created?.workspaceId)}`);
    if (created?.workspaceId && title) {
      try {
        await workspaces.rename(created.workspaceId, title);
      } catch {
        // 重命名失败不影响归属。
      }
    }
    return { workspaceId: created?.workspaceId, cwd: created?.path ?? path };
  };

  const derive = (): string | null => {
    const sessions = ctx.sessions?.list?.getSnapshot?.();
    const candidates: any[] = [
      ...(sessions?.byId ? Object.values(sessions.byId) : []),
      ...(workspaces.list.getSnapshot().items ?? []),
    ];
    for (const item of candidates) {
      const cwd = item?.cwd ?? item?.path;
      if (typeof cwd !== 'string') continue;
      const match = /^(.*?[\\/]\.dsh)(?:[\\/]|$)/.exec(cwd);
      if (!match) continue;
      const separator = match[1].includes('\\') ? '\\' : '/';
      return `${match[1]}${separator}ccteamtask`;
    }
    return null;
  };

  const resolveOnce = async (title: string, allowPick: boolean): Promise<SessionHome | null> => {
    if (!workspaces?.list?.getSnapshot || !workspaces?.create) return null;
    let path: string | null = null;

    if (uiWorkspace?.listDirectory && uiWorkspace?.createDirectory) {
      try {
        const home = await uiWorkspace.listDirectory();
        const dsh = home.entries?.find((entry: any) => entry.name === '.dsh');
        const dshPath = dsh?.path ?? await uiWorkspace.createDirectory(home.home, '.dsh');
        const listing = await uiWorkspace.listDirectory(dshPath);
        const ledger = listing.entries?.find((entry: any) => entry.name === 'ccteamtask');
        path = ledger?.path ?? await uiWorkspace.createDirectory(dshPath, 'ccteamtask');
      } catch (error) {
        log('warn', 'workspace', `ledger directory failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    if (!path) path = derive();
    if (path) {
      try {
        return await register(path, title);
      } catch (error) {
        log('warn', 'workspace', `ledger workspace failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    if (allowPick && uiWorkspace?.pickDirectory) {
      try {
        const picked = await uiWorkspace.pickDirectory();
        if (picked) return await register(picked, title);
      } catch (error) {
        log('warn', 'workspace', `ledger directory pick failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    log('warn', 'workspace', 'ledger workspace unavailable');
    return null;
  };

  return (title: string, options?: { pick?: boolean }) => {
    if (cached) return cached;
    const pending = resolveOnce(title, Boolean(options?.pick)).catch(error => {
      log('warn', 'workspace', `ledger workspace resolve failed: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    });
    cached = pending;
    // 失败不缓存，允许“新建对话”时改用系统选择器重试。
    void pending.then(home => {
      if (!home) cached = null;
    });
    return pending;
  };
}

/**
 * 模型目录服务由 model-selection 插件异步挂载，apply 时 ctx.get('modelDirectories')
 * 可能尚未就绪；这里用注入作用域桥接，并允许界面订阅其就绪变化。
 */
function createModelDirectoriesBridge(ctx: any) {
  let service: any = ctx.get?.('modelDirectories') ?? null;
  const listeners = new Set<() => void>();
  const publish = (next: any) => {
    if (service === next) return;
    service = next;
    for (const listener of [...listeners]) listener();
  };
  if (typeof ctx.inject === 'function') {
    ctx.inject(['modelDirectories'], (child: any) => {
      publish(child.modelDirectories);
      child.effect(() => () => {
        if (service === child.modelDirectories) publish(null);
      }, 'ccteamtask: model directories');
    });
  }
  return {
    getSnapshot: () => service,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    directoryFor: (sessionId: string) => {
      if (!service) throw new Error('model directories unavailable');
      return service.directoryFor(sessionId);
    },
  };
}

interface SpeechReadinessLike {
  catalog: any;
  connected: boolean;
  error: string | null;
}

interface SpeechBridge {
  get: () => any;
  getReadiness: () => SpeechReadinessLike;
  transcribe: (
    payload: { audioBase64: string; providerId?: string; language?: string },
    signal: AbortSignal,
  ) => Promise<string>;
  subscribe: (listener: () => void) => () => void;
}

/**
 * 语音服务只能在注入作用域内读取；就在该作用域内完成 readiness 订阅与转写，
 * 外部只消费快照。语音 Bundle 缺失时 get() 保持 null，不阻塞插件加载。
 */
function createSpeechBridge(ctx: any): SpeechBridge {
  const listeners = new Set<() => void>();
  let speech: any = null;
  let readiness: SpeechReadinessLike = { catalog: null, connected: false, error: null };
  const notify = () => {
    for (const listener of [...listeners]) listener();
  };
  const publish = (next: SpeechReadinessLike) => {
    readiness = next;
    notify();
  };
  const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);

  if (typeof ctx.inject !== 'function') {
    return {
      get: () => null,
      getReadiness: () => readiness,
      transcribe: async () => {
        throw new Error('speech unavailable');
      },
      subscribe: () => () => undefined,
    };
  }

  const scope = ctx.inject(['remote.speech'], (child: any) => {
    speech = child.remote.speech;
    log('info', 'voice', 'speech service acquired');
    let active = true;
    let sawCatalog = false;

    const consume = (iterable: AsyncIterable<any>) => {
      void (async () => {
        try {
          for await (const item of iterable) {
            if (!active) return;
            if (item?.value && !sawCatalog) {
              sawCatalog = true;
              log('info', 'voice', `readiness connected: providers=${item.value?.providers?.length ?? 0}`);
            }
            publish({ catalog: item?.value ?? null, connected: Boolean(item?.value), error: null });
            try {
              item?.accept?.();
            } catch {
              // 接收确认失败不影响下一次快照。
            }
          }
        } catch (error) {
          if (!active) return;
          log('warn', 'voice', `readiness failed: ${messageOf(error)}`);
          publish({ catalog: readiness.catalog, connected: false, error: messageOf(error) });
        }
      })();
    };

    let disposeStream: () => void = () => undefined;
    try {
      const stream = child.remote.$stream({
        name: 'Speech readiness',
        open: (signal: AbortSignal) => child.remote.speech.follow(signal),
        ended: () => new Error('speech readiness stream ended'),
        carrierFailed: (error: unknown) => {
          publish({ catalog: readiness.catalog, connected: false, error: messageOf(error) });
        },
      });
      disposeStream = () => {
        try {
          void stream.dispose?.();
        } catch {
          // 忽略释放失败。
        }
      };
      consume(stream);
    } catch {
      // 老版本没有 $stream 时退化为直接消费 follow。
      const controller = new AbortController();
      disposeStream = () => controller.abort();
      consume(child.remote.speech.follow(controller.signal));
    }
    publish({ catalog: readiness.catalog, connected: readiness.connected, error: readiness.error });

    child.effect(() => () => {
      active = false;
      disposeStream();
      speech = null;
      publish({ catalog: null, connected: false, error: null });
      log('info', 'voice', 'speech service released');
    }, 'ccteamtask: speech presence');
  });

  ctx.effect(() => () => {
    try {
      void scope?.dispose?.();
    } catch {
      // 忽略释放失败。
    }
    speech = null;
    publish({ catalog: null, connected: false, error: null });
  }, 'ccteamtask: speech bridge');

  return {
    get: () => speech,
    getReadiness: () => readiness,
    transcribe: async (payload, signal) => {
      if (!speech || typeof speech.transcribe !== 'function') throw new Error('speech unavailable');
      const result = await speech.transcribe(payload, signal);
      if (!result || result.ok === false) {
        const code = result?.error?.code ?? 'speech/transcription-failed';
        const message = result?.error?.message ?? 'transcription failed';
        throw new Error(`${code}: ${message}`);
      }
      return String(result.value?.text ?? '');
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function apply(ctx: any): void {
  // 最先安装日志器：全局捕获 window error / unhandledrejection / console，便于排查白屏。
  installLogger();
  log('info', 'apply', 'ccteamtask client applying');
  // 第一件事：注册词典、绑定 t（locale 缺失时保持中文兜底）。
  installI18n(ctx);
  // uiWorkspace 可选：AI 分析“在会话中讨论”用到，缺失时仅复制。
  const uiWorkspace = ctx.get?.('uiWorkspace');
  // 对话增强能力：全部按可选服务处理，缺失时输入区局部降级。
  const speech = createSpeechBridge(ctx);
  const skills = createSkillsBridge(ctx);
  const sessionHome = createSessionHomeResolver(ctx, uiWorkspace);
  const fileUpload = ctx.get?.('fileUpload');
  const modelDirectories = createModelDirectoriesBridge(ctx);
  const uiSession = ctx.get?.('uiSession');
  log('info', 'apply', `optional services: fileUpload=${Boolean(fileUpload)} modelDirectories=${Boolean(modelDirectories.getSnapshot())} uiSession=${Boolean(uiSession)}`);

  ctx.effect(() => {
    const stopScheduler = startSyncScheduler();
    return () => stopScheduler();
  }, 'ccteamtask: gitlab sync scheduler');

  ctx.effect(() => {
    const disposeSidebar = ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
      name: 'sidebar.panellist',
      id: 'ccteamtask',
      order: 20,
      label: () => tr('panel.title'),
      locale: I18N_NS,
    }, PanelIcon));

    const disposeMain = ctx.slots.inject('main', () => ctx.slots.register({
      name: 'main',
      key: 'ccteamtask',
      locale: I18N_NS,
      inject: () => ({
        aiServices: {
          sessions: ctx.sessions,
          speech,
          skills,
          fileUpload,
          modelDirectories,
          uiSession: uiSession ?? ctx.get?.('uiSession'),
          sessionHome,
        },
      }),
    }, TeamRoot));

    return () => {
      disposeSidebar();
      disposeMain();
    };
  }, 'ccteamtask: slots');
}
