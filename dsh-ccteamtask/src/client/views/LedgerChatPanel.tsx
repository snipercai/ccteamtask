import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Identity } from '../auth/tokenStore';
import { executePlan, planActions, type PlanResult, type PlanRow } from '../chat/actions';
import {
  createAttachment,
  formatBytes,
  uploadAttachment,
  type PendingAttachment,
} from '../chat/attachments';
import {
  buildChatPrompt,
  buildLedgerSnapshot,
  clearSnapshotCache,
  USER_QUESTION_MARKER,
  type LedgerSnapshot,
  type TeamChatContext,
} from '../chat/context';
import {
  type ModelDirectoryLike,
  type ModelDirectoryServiceLike,
  type ModelDirectoryStateLike,
  type ModelSelectionLike,
} from '../chat/model';
import { parseActionBlock, stripActionBlocks } from '../chat/protocol';
import {
  executeTeamPlan,
  planTeamActions,
  type TeamActionContext,
  type TeamPlanResult,
  type TeamPlanRow,
} from '../chat/teamActions';
import { log } from '../logger';
import { scopedGetItem, scopedRemoveItem, scopedSetItem } from '../userStorage';
import {
  audioBase64,
  RecordingError,
  voiceMaxBytes,
  voiceMaxDuration,
  voiceReady,
  voiceSelection,
  VoiceRecording,
  type VoiceReadiness,
} from '../chat/voice';
import { deriveAll } from '../compute';
import { db, getTeamDb, type TeamTaskDto } from '../db';
import { useLiveQuery, useToday } from '../hooks';
import type { Translate } from '../i18n';
import type { TaskTypeSummary, UserSummary } from '../teamStore';
import { buildTeamRows, type TeamEditableRow } from '../team/teamRows';
import type { TaskRecord } from '../types';
import { ArrowUpIcon, MicIcon, PlusIcon, StopIcon } from './ChatIcons';
import { MarkdownText } from './MarkdownText';
import { ModelMenu } from './ModelMenu';

const SESSION_KEY = 'dsh-ccteamtask:chat-session-id';
const COLLAPSED_KEY = 'dsh-ccteamtask:chat-collapsed';
const HEIGHT_KEY = 'dsh-ccteamtask:chat-height';
const HINT_KEY = 'dsh-ccteamtask:chat-hint-dismissed';
const CHAT_MIN_HEIGHT = 160;
const CHAT_RESERVED_HEIGHT = 160;
const TEAM_MENTION_RE = /团队台账|团队任务|团队/;
const PERSONAL_MENTION_RE = /个人台账|个人任务|个人/;

type PendingPlan =
  | { ledger: 'personal'; plan: PlanResult }
  | { ledger: 'team'; plan: TeamPlanResult };

interface ChatAttachment {
  name: string;
  kind: 'file' | 'image';
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  attachments?: ChatAttachment[];
  error?: boolean;
}

interface PendingApprovalLike {
  kind?: string;
  toolName?: string;
  reason?: string;
  displayReason?: Record<string, string>;
  answerable?: boolean;
  answer: (outcome: 'allowed-once' | 'rejected') => Promise<void>;
}

function isApprovalInteraction(value: any): value is PendingApprovalLike {
  if (!value || typeof value.answer !== 'function') return false;
  return value.kind === 'approval' || typeof value.toolName === 'string';
}

interface SpeechBridge {
  get: () => any;
  getReadiness: () => VoiceReadiness;
  transcribe: (
    payload: { audioBase64: string; providerId?: string; language?: string },
    signal: AbortSignal,
  ) => Promise<string>;
  subscribe: (listener: () => void) => () => void;
}

interface SkillOption {
  name: string;
  description?: string;
  userOnly?: boolean;
}

interface SkillsBridge {
  list: (sessionId: string, signal?: AbortSignal) => Promise<Array<{
    name: string;
    description?: string;
    modelInvocable?: boolean;
  }>>;
}

interface Props {
  t: Translate;
  identity?: Identity | null;
  online?: boolean;
  sessions?: any;
  fileUpload?: any;
  modelDirectories?: ModelDirectoryServiceLike;
  uiSession?: any;
  speech?: SpeechBridge;
  skills?: SkillsBridge;
  sessionHome?: (
    title: string,
    options?: { pick?: boolean },
  ) => Promise<{ workspaceId?: string; cwd?: string } | null>;
}

type VoicePhase = 'idle' | 'requesting' | 'recording' | 'transcribing';

function readFlag(key: string): boolean {
  return scopedGetItem(key) === '1';
}

function writeFlag(key: string, value: boolean): void {
  if (value) scopedSetItem(key, '1');
  else scopedRemoveItem(key);
}

function readChatHeight(): number | null {
  const raw = scopedGetItem(HEIGHT_KEY);
  if (!raw) return null;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? Math.round(value) : null;
}

function clampChatHeight(value: number, rootHeight: number): number {
  const max = Math.max(CHAT_MIN_HEIGHT, rootHeight - CHAT_RESERVED_HEIGHT);
  return Math.round(Math.min(Math.max(value, CHAT_MIN_HEIGHT), max));
}

function chatRootHeight(element: Element): number {
  const root = element.closest('.tl-root') as HTMLElement | null;
  return root?.clientHeight || window.innerHeight;
}

function textOf(content: unknown): string {
  if (!Array.isArray(content)) return '';
  return content
    .filter((block: any) => block && block.type === 'text' && typeof block.text === 'string')
    .map((block: any) => block.text as string)
    .join('');
}

function attachmentsOf(content: unknown): ChatAttachment[] {
  if (!Array.isArray(content)) return [];
  const out: ChatAttachment[] = [];
  for (const block of content as any[]) {
    if (!block || (block.type !== 'file' && block.type !== 'image')) continue;
    const name = block.attachment?.name;
    out.push({ name: typeof name === 'string' ? name : '', kind: block.type });
  }
  return out;
}

/** 从事件窗口投影出可展示的用户/助手消息；忽略工具调用与合成上下文。 */
function projectMessages(entries: readonly any[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const entry of entries) {
    if (!entry || entry.type !== 'event') continue;
    const event = entry.event;
    if (!event) continue;
    if (event.type === 'user/message') {
      const message = event.data;
      if (message?.source?.kind !== 'user') continue;
      const text = textOf(message.content);
      const at = text.lastIndexOf(USER_QUESTION_MARKER);
      out.push({
        id: `u-${event.seq}`,
        role: 'user',
        text: at >= 0 ? text.slice(at + USER_QUESTION_MARKER.length).trim() : text,
        attachments: attachmentsOf(message.content),
      });
    } else if (event.type === 'assistant/message') {
      const text = stripActionBlocks(textOf(event.data?.message?.content));
      if (text) out.push({ id: `a-${event.seq}`, role: 'assistant', text });
    }
  }
  return out;
}

function lastAssistantTextBefore(entries: readonly any[], seq: number): string {
  let text = '';
  for (const entry of entries) {
    if (!entry || entry.type !== 'event') continue;
    const event = entry.event;
    if (!event) continue;
    if (event.seq === seq) break;
    if (event.type === 'assistant/message') text = textOf(event.data?.message?.content);
  }
  return text;
}

function displayValue(value: unknown): string {
  return value === null || value === undefined || value === '' ? '—' : String(value);
}

const DIFF_FIELDS: readonly (keyof TaskRecord)[] = [
  'parentId', 'taskType', 'taskId', 'name', 'owner', 'coOwner', 'status',
  'plannedDate', 'actualDate', 'workload', 'progress', 'riskNext', 'deliverable',
  'taskTag', 'lastUpdated',
];

function describeChanges(row: PlanRow, t: Translate): Array<{ label: string; from: string; to: string }> {
  if (row.op === 'create') {
    const record = row.after[0];
    return [
      { label: t('columns.taskType'), from: '—', to: displayValue(record.taskType) },
      { label: t('columns.owner'), from: '—', to: displayValue(record.owner) },
      { label: t('columns.status'), from: '—', to: t(`status.${record.status}`) },
      { label: t('columns.plannedDate'), from: '—', to: displayValue(record.plannedDate) },
    ];
  }
  const out: Array<{ label: string; from: string; to: string }> = [];
  row.after.forEach((after, index) => {
    const before = row.before[index];
    const prefix = row.after.length > 1 ? `${after.taskId || after.id} · ` : '';
    for (const field of DIFF_FIELDS) {
      const from = before?.[field];
      const to = after[field];
      if (String(from ?? '') === String(to ?? '')) continue;
      out.push({
        label: prefix + t(`columns.${field}`),
        from: field === 'status' ? t(`status.${String(from ?? '')}`) : displayValue(from),
        to: field === 'status' ? t(`status.${String(to ?? '')}`) : displayValue(to),
      });
    }
  });
  return out;
}

function describeTeamChanges(row: TeamPlanRow, t: Translate): Array<{ label: string; from: string; to: string }> {
  if (row.op === 'assign') {
    return [{
      label: t('columns.owner'),
      from: displayValue(row.before[0]?.owner),
      to: displayValue(row.after[0]?.owner),
    }];
  }
  if (row.op === 'move') {
    return [{
      label: t('columns.parentId'),
      from: row.parentLabels?.from ?? t('team.drawer.parentRoot'),
      to: row.parentLabels?.to ?? t('team.drawer.parentRoot'),
    }];
  }
  if (row.op === 'delete') return [];
  return describeChanges(row, t);
}

/**
 * 主面板底部的台账对话助手：复用 DSH 会话，助手输出动作块后由用户确认再落库。
 */
export function LedgerChatPanel({
  t, identity, online, sessions, fileUpload, modelDirectories, uiSession, speech, skills, sessionHome,
}: Props) {
  const today = useToday();
  const records = useLiveQuery(() => db.tasks.toArray(), []) ?? [];
  const teamRecords = useLiveQuery(() => getTeamDb().teamTasks.toArray(), []) ?? [];
  const teamUsers =
    useLiveQuery(async () => {
      const row = await getTeamDb().kv.get('users');
      return (row?.value as UserSummary[]) ?? [];
    }, []) ?? [];
  const teamTaskTypes =
    useLiveQuery(async () => {
      const row = await getTeamDb().kv.get('taskTypes');
      return (row?.value as TaskTypeSummary[]) ?? [];
    }, []) ?? [];
  const teamRows = useMemo(() => buildTeamRows(teamRecords, teamUsers, today), [teamRecords, teamUsers, today]);

  const [entries, setEntries] = useState<any[]>([]);
  const [running, setRunning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState('');
  const [notice, setNotice] = useState<{ key: string; error?: boolean; detail?: string } | null>(null);
  const [systemMessages, setSystemMessages] = useState<ChatMessage[]>([]);
  const [plan, setPlan] = useState<PendingPlan | null>(null);
  const [planBusy, setPlanBusy] = useState(false);
  const [pendingApproval, setPendingApproval] = useState<PendingApprovalLike | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(() => readFlag(COLLAPSED_KEY));
  const [chatHeight, setChatHeight] = useState<number | null>(() => readChatHeight());
  const [resizingChat, setResizingChat] = useState(false);
  const [hintOpen, setHintOpen] = useState(() => !readFlag(HINT_KEY));
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [modelState, setModelState] = useState<ModelDirectoryStateLike | null>(null);
  const [modelServiceReady, setModelServiceReady] = useState(false);
  const [voice, setVoice] = useState<VoiceReadiness>(() => speech?.getReadiness() ?? {
    catalog: null,
    connected: false,
    error: null,
  });
  const [voicePhase, setVoicePhase] = useState<VoicePhase>('idle');
  const [speechApi, setSpeechApi] = useState<any>(() => speech?.get() ?? null);
  const [dragging, setDragging] = useState(false);
  const [skillOpen, setSkillOpen] = useState(false);
  const [skillLoading, setSkillLoading] = useState(false);
  const [skillLoaded, setSkillLoaded] = useState(false);
  const [skillAll, setSkillAll] = useState<SkillOption[]>([]);
  const [skillOptions, setSkillOptions] = useState<SkillOption[]>([]);
  const [skillIndex, setSkillIndex] = useState(0);

  const bindingRef = useRef<any>(null);
  const releaseRef = useRef<null | (() => void)>(null);
  const mountedAttachRef = useRef(false);
  const handledTurnRef = useRef(0);
  const sentRef = useRef(false);
  const entriesRef = useRef<any[]>([]);
  entriesRef.current = entries;
  const aliveRef = useRef(true);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const modelDirRef = useRef<ModelDirectoryLike | null>(null);
  const modelUnsubRef = useRef<null | (() => void)>(null);
  const recordingRef = useRef<VoiceRecording | null>(null);
  const recordTimerRef = useRef<number | null>(null);
  const recordAnchorRef = useRef<{ value: string; start: number; end: number } | null>(null);
  const voiceAbortRef = useRef<AbortController | null>(null);
  const recordsRef = useRef<TaskRecord[]>([]);
  recordsRef.current = records as TaskRecord[];
  const teamRecordsRef = useRef<TeamTaskDto[]>([]);
  teamRecordsRef.current = teamRecords;
  const teamUsersRef = useRef<UserSummary[]>([]);
  teamUsersRef.current = teamUsers;
  const teamTaskTypesRef = useRef<TaskTypeSummary[]>([]);
  teamTaskTypesRef.current = teamTaskTypes;
  const teamRowsRef = useRef<TeamEditableRow[]>([]);
  teamRowsRef.current = teamRows;
  const identityRef = useRef<Identity | null>(identity ?? null);
  identityRef.current = identity ?? null;
  const onlineRef = useRef(Boolean(online));
  onlineRef.current = Boolean(online);
  const todayRef = useRef(today);
  todayRef.current = today;
  const inputRef = useRef(input);
  inputRef.current = input;
  const attachmentsRef = useRef(attachments);
  attachmentsRef.current = attachments;
  const voicePhaseRef = useRef(voicePhase);
  voicePhaseRef.current = voicePhase;
  const voiceRef = useRef(voice);
  voiceRef.current = voice;
  const speechRef = useRef<SpeechBridge | undefined>(speech);
  speechRef.current = speech;
  const dragDepthRef = useRef(0);
  const skillSessionRef = useRef<string | null>(null);
  const chatResizeRef = useRef<{
    pointerId: number;
    startY: number;
    startHeight: number;
    rootHeight: number;
    pending: number;
    moved: boolean;
  } | null>(null);

  const appendSystem = useCallback((text: string, error?: boolean) => {
    setSystemMessages(prev => [...prev, { id: `s-${Date.now()}-${prev.length}`, role: 'system', text, error }]);
  }, []);

  const clearModelDirectory = useCallback(() => {
    modelUnsubRef.current?.();
    modelUnsubRef.current = null;
    modelDirRef.current = null;
    setModelState(null);
  }, []);

  const bindModelDirectory = useCallback((binding: any) => {
    clearModelDirectory();
    const sessionId = binding?.session?.sessionId;
    if (!sessionId || !modelDirectories?.directoryFor) {
      log('warn', 'model', `directory unavailable: session=${Boolean(sessionId)} service=${Boolean(modelDirectories)}`);
      return;
    }
    if (typeof modelDirectories.getSnapshot === 'function' && !modelDirectories.getSnapshot()) {
      log('info', 'model', 'directory deferred: service not ready');
      return;
    }
    try {
      const directory = modelDirectories.directoryFor(String(sessionId)) as ModelDirectoryLike;
      modelDirRef.current = directory;
      log('info', 'model', `directory bound: ${String(sessionId)}`);
      const publish = () => setModelState(directory.store.getSnapshot());
      publish();
      modelUnsubRef.current = directory.store.subscribe(publish);
      void directory.load().then(() => {
        log('info', 'model', 'directory loaded');
      }).catch((error: unknown) => {
        log('warn', 'model', `directory load failed: ${error instanceof Error ? error.message : String(error)}`);
      });
    } catch (error) {
      modelDirRef.current = null;
      setModelState(null);
      log('warn', 'model', `directory bind failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [clearModelDirectory, modelDirectories]);

  // 模型目录服务由宿主异步提供；就绪后订阅其状态变化，并把已恢复的会话补绑到目录。
  useEffect(() => {
    if (!modelDirectories) {
      setModelServiceReady(false);
      return undefined;
    }
    const available = () => (typeof modelDirectories.getSnapshot === 'function'
      ? Boolean(modelDirectories.getSnapshot())
      : typeof modelDirectories.directoryFor === 'function');
    const update = () => setModelServiceReady(available());
    update();
    return modelDirectories.subscribe?.(update);
  }, [modelDirectories]);

  useEffect(() => {
    if (!modelServiceReady) return;
    const binding = bindingRef.current;
    if (binding && !modelDirRef.current) bindModelDirectory(binding);
  }, [bindModelDirectory, modelServiceReady]);

  const attach = useCallback(async (sessionId: string) => {
    if (!sessions?.retain) return null;
    const reference = sessions.retain(sessionId, { source: 'taskLedgerChat' });
    try {
      await reference.ready;
    } catch {
      try {
        reference.release();
      } catch {
        // 忽略释放失败。
      }
      return null;
    }
    if (!aliveRef.current) {
      try {
        reference.release();
      } catch {
        // 忽略释放失败。
      }
      return null;
    }

    releaseRef.current?.();
    bindingRef.current = reference.binding;
    const binding = reference.binding;
    setActiveSessionId(String(binding.session.sessionId));
    bindModelDirectory(binding);
    const publishEntries = () => setEntries([...binding.eventSource.getSnapshot().entries]);
    const publishRunning = () => setRunning(Boolean(binding.session.getSnapshot().running));
    publishEntries();
    publishRunning();
    const offEntries = binding.eventSource.subscribe(publishEntries);
    const offSession = binding.session.subscribe(publishRunning);
    releaseRef.current = () => {
      offEntries();
      offSession();
      try {
        reference.release();
      } catch {
        // 忽略释放失败。
      }
    };
    return binding;
  }, [bindModelDirectory, sessions]);

  const ensureBinding = useCallback(async () => {
    if (bindingRef.current) return bindingRef.current;
    let sessionId: string | null = null;
    try {
      sessionId = scopedGetItem(SESSION_KEY);
    } catch {
      sessionId = null;
    }
    if (sessionId) {
      const binding = await attach(sessionId);
      if (binding) return binding;
      clearSnapshotCache(String(sessionId));
      scopedRemoveItem(SESSION_KEY);
    }
    if (!sessions?.create) return null;
    const home = await sessionHome?.(t('chat.workspaceTitle')) ?? null;
    const target = home?.workspaceId
      ? { workspaceId: home.workspaceId }
      : home?.cwd
        ? { cwd: home.cwd }
        : {};
    let created: string;
    try {
      created = await sessions.create(target);
    } catch {
      created = home?.cwd
        ? await sessions.create({ cwd: home.cwd })
        : await sessions.create({});
    }
    scopedSetItem(SESSION_KEY, created);
    return attach(created);
  }, [attach, sessionHome, sessions, t]);

  /** 模型选择无法脱离会话存在；首次点击选择器时按需建立/恢复会话，打开菜单时刷新目录。 */
  const ensureModelBinding = useCallback(async () => {
    if (!modelDirectories || !modelServiceReady) return;
    if (modelDirRef.current) {
      await modelDirRef.current.load().catch((error: unknown) => {
        log('warn', 'model', `directory load failed: ${error instanceof Error ? error.message : String(error)}`);
      });
      return;
    }
    const binding = bindingRef.current ?? await ensureBinding();
    if (binding && !modelDirRef.current) bindModelDirectory(binding);
  }, [bindModelDirectory, ensureBinding, modelDirectories, modelServiceReady]);

  const openModelMenu = useCallback(() => {
    void ensureModelBinding().catch((error: unknown) => {
      const detail = error instanceof Error ? error.message : String(error);
      log('warn', 'model', `model binding failed: ${detail}`);
      setNotice({ key: 'chat.model.failed', error: true, detail });
    });
  }, [ensureModelBinding]);

  const reloadModels = useCallback(() => {
    const directory = modelDirRef.current;
    if (!directory) {
      openModelMenu();
      return;
    }
    void directory.load().catch((error: unknown) => {
      log('warn', 'model', `directory load failed: ${error instanceof Error ? error.message : String(error)}`);
    });
  }, [openModelMenu]);

  const selectModel = useCallback(async (selection: ModelSelectionLike) => {
    const directory = modelDirRef.current;
    if (!directory) return { ok: false, error: { message: 'model directory unavailable' } };
    try {
      const result = await directory.select(selection);
      if (!result.ok) log('warn', 'model', `select failed: ${result.error?.code ?? ''} ${result.error?.message ?? ''}`.trim());
      return result;
    } catch (error) {
      return {
        ok: false,
        error: { message: error instanceof Error ? error.message : String(error) },
      };
    }
  }, []);

  const detach = useCallback(() => {
    releaseRef.current?.();
    releaseRef.current = null;
    bindingRef.current = null;
    setActiveSessionId(null);
    clearModelDirectory();
    setEntries([]);
    setRunning(false);
  }, [clearModelDirectory]);

  useEffect(() => {
    const store = uiSession?.pendingInteractions;
    if (!store || typeof store.getSnapshot !== 'function' || typeof store.subscribe !== 'function' || !activeSessionId) {
      setPendingApproval(null);
      return undefined;
    }
    const publish = () => {
      const interaction = store.getSnapshot().get(activeSessionId);
      setPendingApproval(isApprovalInteraction(interaction) ? interaction : null);
    };
    publish();
    return store.subscribe(publish);
  }, [uiSession, activeSessionId]);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      releaseRef.current?.();
      releaseRef.current = null;
      bindingRef.current = null;
      modelUnsubRef.current?.();
      modelUnsubRef.current = null;
      modelDirRef.current = null;
      if (recordTimerRef.current !== null) {
        window.clearTimeout(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      voiceAbortRef.current?.abort();
      voiceAbortRef.current = null;
      void recordingRef.current?.dispose();
      recordingRef.current = null;
    };
  }, []);

  // 页面打开时恢复已存在的会话，让历史消息与模型选择器立即可用；不主动创建新会话。
  useEffect(() => {
    if (mountedAttachRef.current) return;
    mountedAttachRef.current = true;
    if (!sessions?.retain) return;
    const stored = scopedGetItem(SESSION_KEY);
    if (!stored) return;
    const storedId = stored;
    void attach(stored).then(binding => {
      if (!binding) throw new Error('stored session unavailable');
    }).catch(() => {
      clearSnapshotCache(storedId);
      scopedRemoveItem(SESSION_KEY);
    });
  }, [attach, sessions]);

  // 语音服务与 readiness 都由宿主注入作用域维护，这里只消费桥接快照。
  useEffect(() => {
    if (!speech) return undefined;
    const update = () => {
      setSpeechApi(speech.get() ?? null);
      setVoice(speech.getReadiness());
    };
    update();
    return speech.subscribe(update);
  }, [speech]);

  // 一轮结束后解析最后一条助手消息的动作块。
  useEffect(() => {
    if (!sentRef.current) return;
    let lastEnd: any = null;
    for (const entry of entries) {
      if (entry?.type === 'event' && entry.event?.type === 'turn/end') lastEnd = entry;
    }
    if (!lastEnd) return;
    const seq = Number(lastEnd.event.seq);
    if (seq === handledTurnRef.current || running) return;
    handledTurnRef.current = seq;

    const text = lastAssistantTextBefore(entries, seq);
    if (!text) return;
    const parsed = parseActionBlock(text);
    if (parsed.error) {
      appendSystem(t(parsed.error), true);
      return;
    }
    if (parsed.actions.length === 0) return;
    if (parsed.ledger === 'team') {
      const currentIdentity = identityRef.current;
      if (!currentIdentity) {
        appendSystem(t('chat.teamLoginRequired'), true);
        return;
      }
      if (!onlineRef.current) {
        appendSystem(t('team.offlineWrite'), true);
        return;
      }
      const ctx: TeamActionContext = {
        identity: currentIdentity,
        online: onlineRef.current,
        tasks: teamRecordsRef.current,
        users: teamUsersRef.current,
        taskTypes: teamTaskTypesRef.current,
        today: todayRef.current,
      };
      setPlan({ ledger: 'team', plan: planTeamActions(parsed.actions, ctx) });
      return;
    }
    setPlan({ ledger: 'personal', plan: planActions(parsed.actions, recordsRef.current, todayRef.current) });
  }, [entries, running, t, appendSystem]);

  const messages = useMemo(() => [...projectMessages(entries), ...systemMessages], [entries, systemMessages]);

  useEffect(() => {
    const body = bodyRef.current;
    if (body) body.scrollTop = body.scrollHeight;
  }, [messages.length, running]);

  useEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, 140)}px`;
  }, [input, collapsed]);

  const cancelRecording = useCallback(() => {
    if (recordTimerRef.current !== null) {
      window.clearTimeout(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    const recording = recordingRef.current;
    recordingRef.current = null;
    if (recording) void recording.dispose();
    if (voicePhaseRef.current !== 'idle') setVoicePhase('idle');
  }, []);

  const insertTranscript = (text: string) => {
    const current = inputRef.current;
    const anchor = recordAnchorRef.current;
    recordAnchorRef.current = null;
    let next = current;
    let caret = current.length;
    if (anchor && current === anchor.value) {
      const before = current.slice(0, anchor.start);
      const after = current.slice(anchor.end);
      const lead = before && !/\s$/.test(before) ? ' ' : '';
      const trail = after && !/^\s/.test(after) ? ' ' : '';
      next = before + lead + text + trail + after;
      caret = before.length + lead.length + text.length;
    } else {
      const lead = current && !/\s$/.test(current) ? ' ' : '';
      next = current + lead + text;
      caret = next.length;
    }
    setInput(next);
    requestAnimationFrame(() => {
      const element = textareaRef.current;
      if (!element) return;
      element.focus();
      element.setSelectionRange(caret, caret);
    });
  };

  const stopRecording = async () => {
    if (voicePhaseRef.current !== 'recording') return;
    setVoicePhase('transcribing');
    if (recordTimerRef.current !== null) {
      window.clearTimeout(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    const recording = recordingRef.current;
    recordingRef.current = null;
    if (!recording) {
      setVoicePhase('idle');
      return;
    }
    const controller = new AbortController();
    voiceAbortRef.current = controller;
    const catalog = voiceRef.current.catalog;
    try {
      const bytes = await recording.stop(voiceMaxDuration(catalog));
      if (bytes.length > voiceMaxBytes(catalog)) {
        setNotice({ key: 'chat.voice.tooLarge', error: true });
        return;
      }
      const selection = voiceSelection(catalog);
      const bridge = speechRef.current;
      if (!bridge) throw new Error('speech unavailable');
      const text = await bridge.transcribe(
        { audioBase64: audioBase64(bytes), ...selection },
        controller.signal,
      );
      if (!aliveRef.current) return;
      if (!text.trim()) {
        setNotice({ key: 'chat.voice.empty', error: true });
        return;
      }
      insertTranscript(text.trim());
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof RecordingError && error.kind === 'empty') {
        setNotice({ key: 'chat.voice.empty', error: true });
      } else if (error instanceof RecordingError && error.kind === 'cancelled') {
        // 主动取消，不提示。
      } else {
        setNotice({
          key: 'chat.voice.failed',
          error: true,
          detail: error instanceof Error ? error.message : undefined,
        });
      }
    } finally {
      voiceAbortRef.current = null;
      if (aliveRef.current) setVoicePhase('idle');
    }
  };

  const startRecording = async () => {
    if (voicePhaseRef.current !== 'idle') return;
    if (!speechRef.current?.get()) return;
    if (!voiceReady(voiceRef.current.catalog)) {
      setNotice({ key: 'chat.voice.notReady', error: true });
      return;
    }
    setNotice(null);
    setVoicePhase('requesting');
    const recording = new VoiceRecording();
    recordingRef.current = recording;
    try {
      await recording.start();
      if (!aliveRef.current || recordingRef.current !== recording) {
        await recording.dispose();
        return;
      }
      const element = textareaRef.current;
      recordAnchorRef.current = {
        value: inputRef.current,
        start: element?.selectionStart ?? inputRef.current.length,
        end: element?.selectionEnd ?? inputRef.current.length,
      };
      setVoicePhase('recording');
      const limit = voiceMaxDuration(voiceRef.current.catalog);
      recordTimerRef.current = window.setTimeout(() => {
        recordTimerRef.current = null;
        void stopRecording();
      }, Math.max(1, limit) * 1000);
    } catch (error) {
      recordingRef.current = null;
      void recording.dispose();
      if (error instanceof RecordingError && error.kind === 'cancelled') {
        setVoicePhase('idle');
        return;
      }
      setVoicePhase('idle');
      if (error instanceof RecordingError && error.kind === 'permission') {
        setNotice({ key: 'chat.voice.permission', error: true });
      } else if (error instanceof RecordingError && error.kind === 'deviceMissing') {
        setNotice({ key: 'chat.voice.deviceMissing', error: true });
      } else if (error instanceof RecordingError && error.kind === 'unavailable') {
        setNotice({ key: 'chat.voice.unavailable', error: true });
      } else {
        setNotice({
          key: 'chat.voice.failed',
          error: true,
          detail: error instanceof Error ? error.message : undefined,
        });
      }
    }
  };

  useEffect(() => {
    const onBlur = () => cancelRecording();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') cancelRecording();
    };
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [cancelRecording]);

  const addFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setAttachments(prev => [...prev, ...Array.from(files).map(createAttachment)]);
    setNotice(null);
  };

  const removeAttachment = (id: string) => {
    setAttachments(prev => prev.filter(item => item.id !== id));
  };

  const retryAttachment = (id: string) => {
    setAttachments(prev => prev.map(item => item.id === id
      ? { ...item, status: 'pending', receiptId: undefined, error: undefined, loaded: 0 }
      : item));
  };

  const uploadPending = async (sessionId: string): Promise<string[] | null> => {
    let list = attachmentsRef.current.map(item => ({ ...item }));
    for (let index = 0; index < list.length; index++) {
      const item = list[index];
      if (item.status === 'ready' && item.receiptId) continue;
      list[index] = { ...item, status: 'uploading', error: undefined, loaded: 0 };
      setAttachments([...list]);
      try {
        const receiptId = await uploadAttachment(fileUpload, sessionId, item, (loaded, total) => {
          list[index] = { ...list[index], loaded, total };
          setAttachments([...list]);
        });
        list[index] = { ...list[index], status: 'ready', receiptId, loaded: item.file.size, total: item.file.size };
        setAttachments([...list]);
      } catch (error) {
        list[index] = {
          ...list[index],
          status: 'error',
          error: error instanceof Error ? error.message : String(error),
        };
        setAttachments([...list]);
        setNotice({
          key: 'chat.uploadFailed',
          error: true,
          detail: error instanceof Error ? error.message : undefined,
        });
        return null;
      }
    }
    return list.map(item => item.receiptId).filter((value): value is string => Boolean(value));
  };

  const selectSkill = (skill: SkillOption) => {
    const next = `/${skill.name} `;
    setInput(next);
    setSkillOpen(false);
    setSkillOptions([]);
    setSkillIndex(0);
    requestAnimationFrame(() => {
      const element = textareaRef.current;
      if (!element) return;
      element.focus();
      element.setSelectionRange(next.length, next.length);
    });
  };

  const loadSkillCatalog = async () => {
    if (!skills) {
      setSkillLoaded(true);
      return;
    }
    setSkillLoading(true);
    try {
      const binding = bindingRef.current ?? await ensureBinding();
      const sessionId = binding?.session?.sessionId;
      if (!sessionId) {
        setSkillAll([]);
        return;
      }
      if (skillSessionRef.current === String(sessionId) && skillAll.length > 0) return;
      const list = await skills.list(String(sessionId));
      skillSessionRef.current = String(sessionId);
      setSkillAll(list.map(item => ({
        name: item.name,
        description: item.description,
        userOnly: item.modelInvocable === false,
      })));
    } catch (error) {
      log('warn', 'skill', `catalog load failed: ${error instanceof Error ? error.message : String(error)}`);
      setSkillAll([]);
    } finally {
      setSkillLoading(false);
      setSkillLoaded(true);
    }
  };

  // 输入框以 / 开头时展示当前会话的技能候选；只在首次需要时建会话并拉取目录。
  useEffect(() => {
    const match = /^\/([^\s]*)$/.exec(input);
    if (!match) {
      if (skillOpen) {
        setSkillOpen(false);
        setSkillOptions([]);
      }
      setSkillIndex(0);
      return;
    }
    setSkillOpen(true);
    if (skillLoaded || skillLoading) {
      const query = match[1].toLowerCase();
      setSkillOptions(skillAll
        .filter(skill => skill.name.toLowerCase().includes(query))
        .slice(0, 20));
      setSkillIndex(0);
      return;
    }
    void loadSkillCatalog();
  }, [input, skillAll, skillLoaded, skillLoading, skillOpen]);

  const send = async () => {
    const text = input.trim();
    const pending = attachmentsRef.current;
    if (busy || voicePhaseRef.current !== 'idle') return;
    if (!text && pending.length === 0) return;
    if (!sessions?.create) {
      setNotice({ key: 'chat.unavailable', error: true });
      return;
    }
    if (pending.length > 0 && !fileUpload) {
      setNotice({ key: 'chat.attachUnavailable', error: true });
      return;
    }
    setBusy(true);
    setNotice(null);
    let snapshotSessionId: string | undefined;
    try {
      const binding = await ensureBinding();
      if (!binding) {
        setNotice({ key: 'chat.unavailable', error: true });
        return;
      }
      let receipts: string[] = [];
      if (pending.length > 0) {
        const sessionId = binding?.session?.sessionId;
        if (!sessionId) {
          setNotice({ key: 'chat.unavailable', error: true });
          return;
        }
        const uploaded = await uploadPending(String(sessionId));
        if (!uploaded) return;
        receipts = uploaded;
      }
      const derived = deriveAll(recordsRef.current, todayRef.current);
      snapshotSessionId = binding?.session?.sessionId ? String(binding.session.sessionId) : undefined;
      const teamMention = TEAM_MENTION_RE.test(text);
      const personalMention = PERSONAL_MENTION_RE.test(text);
      const personalSummaryOnly = teamMention && !personalMention;
      const teamSummaryOnly = personalMention && !teamMention;
      const snapshot = buildLedgerSnapshot(derived, {
        userText: text,
        sessionId: snapshotSessionId,
        today: todayRef.current,
        scope: 'personal',
        summaryOnly: personalSummaryOnly,
      });
      const currentIdentity = identityRef.current;
      let teamSnapshot: LedgerSnapshot | undefined;
      if (currentIdentity) {
        teamSnapshot = buildLedgerSnapshot(teamRowsRef.current, {
          userText: text,
          sessionId: snapshotSessionId,
          today: todayRef.current,
          scope: 'team',
          summaryOnly: teamSummaryOnly,
        });
      }
      const teamContext: TeamChatContext = {
        loggedIn: Boolean(currentIdentity),
        online: onlineRef.current,
        snapshot: teamSnapshot,
        taskTypes: currentIdentity
          ? teamTaskTypesRef.current.map(item => ({ code: item.code, name: item.name }))
          : [],
        assignableUsers: currentIdentity
          ? teamUsersRef.current
              .filter(user => user.status === 'active' && user.role !== 'system_admin')
              .map(user => user.name)
              .slice(0, 30)
          : [],
      };
      const prompt = buildChatPrompt(text || t('chat.attachmentOnly'), snapshot, todayRef.current, teamContext);
      // 宿主只识别提示词开头的 /skill；台账提示词需要包在后面。
      const skillMatch = /^\/([^\s/]+)/.exec(text);
      const finalPrompt = skillMatch ? `/${skillMatch[1]} ${prompt}` : prompt;
      const parts = [
        ...receipts.map(receiptId => ({ type: 'file' as const, receiptId })),
        { type: 'text' as const, text: finalPrompt },
      ];
      // 记录发送前已存在的轮次结束位置，只解析本次发送后结束的轮次，避免把历史对话的动作块当成本次结果弹出。
      let baselineTurnSeq = 0;
      for (const entry of entriesRef.current) {
        if (entry?.type === 'event' && entry.event?.type === 'turn/end') {
          baselineTurnSeq = Number(entry.event.seq) || 0;
        }
      }
      handledTurnRef.current = baselineTurnSeq;
      const result = await binding.session.prompt(parts, 'queue');
      if (result && result.ok === false) {
        if (snapshotSessionId) clearSnapshotCache(snapshotSessionId);
        setNotice({ key: 'chat.sendFailed', error: true });
        return;
      }
      sentRef.current = true;
      setInput('');
      setAttachments([]);
      setSkillOpen(false);
      setSkillOptions([]);
    } catch {
      if (snapshotSessionId) clearSnapshotCache(snapshotSessionId);
      setNotice({ key: 'chat.sendFailed', error: true });
    } finally {
      setBusy(false);
    }
  };

  const stop = () => {
    const binding = bindingRef.current;
    if (binding?.session?.cancel) void binding.session.cancel();
  };

  const newSession = async () => {
    try {
      await sessionHome?.(t('chat.workspaceTitle'), { pick: true });
    } catch {
      // 工作区不可用时继续使用默认 cwd。
    }
    cancelRecording();
    let currentSessionId: string | null = bindingRef.current?.session?.sessionId
      ? String(bindingRef.current.session.sessionId)
      : null;
    if (!currentSessionId) {
      try {
        currentSessionId = scopedGetItem(SESSION_KEY);
      } catch {
        currentSessionId = null;
      }
    }
    if (currentSessionId) clearSnapshotCache(currentSessionId);
    detach();
    scopedRemoveItem(SESSION_KEY);
    setSystemMessages([]);
    setPlan(null);
    setNotice(null);
    setInput('');
    setAttachments([]);
    setSkillOpen(false);
    setSkillOptions([]);
    setSkillAll([]);
    setSkillLoaded(false);
    setSkillIndex(0);
    skillSessionRef.current = null;
    handledTurnRef.current = 0;
    sentRef.current = false;
  };

  const toggleCollapsed = () => {
    setCollapsed(prev => {
      const next = !prev;
      writeFlag(COLLAPSED_KEY, next);
      return next;
    });
  };

  const beginChatResize = (event: React.PointerEvent<HTMLDivElement>) => {
    if (collapsed || (event.pointerType === 'mouse' && event.button !== 0)) return;
    event.preventDefault();
    const handle = event.currentTarget;
    const chat = handle.closest('.tl-chat') as HTMLElement | null;
    const startHeight = chat?.getBoundingClientRect().height ?? chatHeight ?? CHAT_MIN_HEIGHT;
    chatResizeRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startHeight,
      rootHeight: chatRootHeight(handle),
      pending: Math.round(startHeight),
      moved: false,
    };
    handle.setPointerCapture(event.pointerId);
    setResizingChat(true);
  };

  const moveChatResize = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = chatResizeRef.current;
    if (!state || state.pointerId !== event.pointerId) return;
    const next = clampChatHeight(state.startHeight + (state.startY - event.clientY), state.rootHeight);
    state.pending = next;
    state.moved = true;
    setChatHeight(next);
  };

  const endChatResize = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = chatResizeRef.current;
    if (!state || state.pointerId !== event.pointerId) return;
    chatResizeRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setResizingChat(false);
    if (state.moved) scopedSetItem(HEIGHT_KEY, String(state.pending));
  };

  const onChatResizeKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const handle = event.currentTarget;
    const chat = handle.closest('.tl-chat') as HTMLElement | null;
    const current = chat?.getBoundingClientRect().height ?? chatHeight ?? CHAT_MIN_HEIGHT;
    const next = clampChatHeight(
      current + (event.key === 'ArrowUp' ? 24 : -24),
      chatRootHeight(handle),
    );
    setChatHeight(next);
    scopedSetItem(HEIGHT_KEY, String(next));
  };

  const dismissHint = () => {
    setHintOpen(false);
    writeFlag(HINT_KEY, true);
  };

  const confirmPlan = async () => {
    if (!plan || planBusy) return;
    setPlanBusy(true);
    try {
      if (plan.ledger === 'personal') {
        const result = await executePlan(plan.plan);
        setPlan(null);
        if (result.ok) {
          appendSystem(t('chat.applied', { count: result.applied }));
        } else {
          appendSystem(t(result.messageKey ?? 'chat.rejected'), true);
        }
        return;
      }
      const currentIdentity = identityRef.current;
      if (!currentIdentity) {
        setPlan(null);
        appendSystem(t('chat.teamLoginRequired'), true);
        return;
      }
      if (!onlineRef.current) {
        setPlan(null);
        appendSystem(t('team.offlineWrite'), true);
        return;
      }
      const ctx: TeamActionContext = {
        identity: currentIdentity,
        online: onlineRef.current,
        tasks: teamRecordsRef.current,
        users: teamUsersRef.current,
        taskTypes: teamTaskTypesRef.current,
        today: todayRef.current,
      };
      const result = await executeTeamPlan(plan.plan, ctx);
      setPlan(null);
      if (result.ok) {
        appendSystem(t('chat.applied', { count: result.applied }));
      } else if (result.applied > 0) {
        const message = result.messageKey
          ? t(result.messageKey)
          : t('chat.teamExecuteFailed', { message: result.detail ?? '' });
        appendSystem(t('chat.teamPartial', { count: result.applied, message }), true);
      } else if (result.messageKey) {
        appendSystem(t(result.messageKey), true);
      } else {
        appendSystem(t('chat.teamExecuteFailed', { message: result.detail ?? '' }), true);
      }
    } catch (error) {
      setPlan(null);
      if (plan.ledger === 'team') {
        appendSystem(t('chat.teamExecuteFailed', {
          message: error instanceof Error ? error.message : String(error),
        }), true);
      } else {
        appendSystem(t('chat.executeFailed'), true);
      }
    } finally {
      setPlanBusy(false);
    }
  };

  const answerApproval = async (decision: 'allowed-once' | 'rejected') => {
    const pending = pendingApproval;
    if (!pending) return;
    try {
      await pending.answer(decision);
      setPendingApproval(prev => (prev === pending ? null : prev));
    } catch (error) {
      setNotice({ key: 'chat.approval.failed', error: true, detail: error instanceof Error ? error.message : undefined });
    }
  };

  let activeToolName: string | null = null;
  let turnStart = 0;
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (entry?.type === 'event' && entry.event?.type === 'turn/start') {
      turnStart = i + 1;
      break;
    }
  }
  const pendingTools = new Map<string, string>();
  for (let i = turnStart; i < entries.length; i++) {
    const entry = entries[i];
    if (entry?.type !== 'event') continue;
    const event = entry.event;
    if (event?.type === 'tool/call') {
      const callId = String(event.data?.callId ?? event.seq);
      pendingTools.set(callId, String(event.data?.name ?? 'tool'));
    } else if (event?.type === 'tool/result') {
      const callId = String(event.data?.message?.toolCallId ?? event.data?.toolCallId ?? event.data?.callId ?? '');
      if (callId) pendingTools.delete(callId);
    }
  }
  const toolNames = [...pendingTools.values()];
  activeToolName = toolNames.length > 0 ? toolNames[toolNames.length - 1] : null;

  const approvalReason = pendingApproval
    ? pendingApproval.displayReason?.['zh'] ?? pendingApproval.displayReason?.en ?? pendingApproval.reason ?? ''
    : '';
  const approvalBar = pendingApproval && React.createElement('div', { className: 'tl-approval' },
    React.createElement('div', { className: 'tl-approval-strip' },
      React.createElement('span', { className: 'tl-approval-dot', 'aria-hidden': true }),
      React.createElement('span', null, t('chat.approval.waiting')),
    ),
    React.createElement('div', { className: 'tl-approval-body' },
      React.createElement('div', { className: 'tl-approval-title' },
        t('chat.approval.title', { tool: pendingApproval.toolName ?? '' })),
      Boolean(approvalReason) && React.createElement('div', { className: 'tl-approval-reason' }, String(approvalReason)),
      React.createElement('div', { className: 'tl-approval-actions' },
        React.createElement('button', {
          type: 'button',
          className: 'tl-btn',
          disabled: pendingApproval.answerable === false,
          onClick: () => void answerApproval('rejected'),
        }, t('chat.approval.reject')),
        React.createElement('button', {
          type: 'button',
          className: 'tl-btn tl-btn--primary',
          disabled: pendingApproval.answerable === false,
          onClick: () => void answerApproval('allowed-once'),
        }, t('chat.approval.allow')),
      ),
    ),
  );

  const planRows: Array<PlanRow | TeamPlanRow> = plan
    ? (plan.ledger === 'personal' ? plan.plan.rows : plan.plan.rows)
    : [];
  const issueCount = planRows.reduce((sum, row) => sum + row.issues.length, 0);
  const showVoice = voicePhase !== 'idle' || Boolean(speechApi);
  const voiceLabel = voicePhase === 'recording'
    ? t('chat.voice.stop')
    : voicePhase === 'transcribing'
      ? t('chat.voice.transcribing')
      : t('chat.voice.start');

  const resizeHandle = !collapsed && React.createElement('div', {
    className: 'tl-chat-resizer' + (resizingChat ? ' tl-chat-resizer--active' : ''),
    role: 'separator',
    'aria-orientation': 'horizontal',
    'aria-label': t('chat.resize'),
    title: t('chat.resize'),
    tabIndex: 0,
    onPointerDown: beginChatResize,
    onPointerMove: moveChatResize,
    onPointerUp: endChatResize,
    onPointerCancel: endChatResize,
    onLostPointerCapture: endChatResize,
    onKeyDown: onChatResizeKeyDown,
  });

  const head = React.createElement('div', { className: 'tl-chat-head' },
    React.createElement('span', { className: 'tl-chat-title' }, t('chat.title')),
    running && React.createElement('span', { className: 'tl-chat-badge' }, t('chat.thinking')),
    React.createElement('span', { className: 'tl-grow' }),
    !collapsed && React.createElement('button', {
      className: 'tl-btn',
      onClick: () => void newSession(),
      disabled: busy || running || planBusy || voicePhase !== 'idle',
    }, t('chat.newSession')),
    React.createElement('button', {
      className: 'tl-btn',
      onClick: toggleCollapsed,
    }, collapsed ? t('chat.expand') : t('chat.collapse')),
  );

  const body = collapsed ? null : React.createElement('div', { className: 'tl-chat-body', ref: bodyRef },
    hintOpen && React.createElement('div', { className: 'tl-chat-hint' },
      React.createElement('span', null, t('chat.privacyHint')),
      React.createElement('button', { type: 'button', className: 'tl-btn', onClick: dismissHint }, t('common.close')),
    ),
    notice && React.createElement('div', {
      className: 'tl-notice' + (notice.error ? ' tl-notice--error' : ''),
      onClick: () => setNotice(null),
    }, t(notice.key) + (notice.detail ? `: ${notice.detail}` : '')),
    !sessions && React.createElement('div', { className: 'tl-notice tl-notice--error' }, t('chat.unavailable')),
    messages.length === 0 && !running && React.createElement('div', { className: 'tl-chat-empty' }, t('chat.empty')),
    messages.map(message => {
      const className = `tl-msg tl-msg--${message.role}` + (message.error ? ' tl-msg--error' : '');
      if (message.role === 'assistant') {
        return React.createElement('div', { key: message.id, className },
          React.createElement(MarkdownText, { text: message.text }));
      }
      if (message.role === 'user') {
        return React.createElement('div', { key: message.id, className: 'tl-chat-user-turn' },
          (message.attachments?.length ?? 0) > 0 && React.createElement('div', { className: 'tl-msg-files' },
            message.attachments!.map((file, index) => React.createElement('span', {
              key: index,
              className: 'tl-msg-file',
              title: file.name,
            }, file.name || t('chat.attachmentFallback'))),
          ),
          (message.text || (message.attachments?.length ?? 0) === 0)
            && React.createElement('div', { className }, message.text),
        );
      }
      return React.createElement('div', { key: message.id, className }, message.text);
    }),
    running && React.createElement('div', { className: 'tl-chat-running' },
      React.createElement('span', { className: 'tl-chat-spinner', 'aria-hidden': true }),
      React.createElement('span', null,
        activeToolName ? t('chat.thinkingTool', { name: activeToolName }) : t('chat.thinking')),
    ),
  );

  const attachmentBar = attachments.length > 0 && React.createElement('div', { className: 'tl-chat-files' },
    attachments.map(item => React.createElement('div', {
      key: item.id,
      className: 'tl-file-chip' + (item.status === 'error' ? ' tl-file-chip--error' : ''),
      title: item.file.name,
    },
      React.createElement('span', { className: 'tl-file-name' }, item.file.name),
      React.createElement('span', { className: 'tl-file-meta' },
        item.status === 'uploading'
          ? `${t('chat.uploading')}${item.total ? ` ${Math.round(((item.loaded ?? 0) / item.total) * 100)}%` : ''}`
          : item.status === 'error'
            ? t('chat.uploadFailed')
            : formatBytes(item.file.size)),
      item.status === 'error' && React.createElement('button', {
        className: 'tl-btn tl-file-action',
        onClick: () => retryAttachment(item.id),
        disabled: busy,
      }, t('chat.retryUpload')),
      React.createElement('button', {
        className: 'tl-btn tl-file-action',
        onClick: () => removeAttachment(item.id),
        disabled: busy || item.status === 'uploading',
        title: t('chat.removeAttachment'),
      }, '×'),
    )),
  );

  const modelSelect = !modelServiceReady ? null : React.createElement(ModelMenu, {
    t,
    state: modelState,
    disabled: !sessions,
    onOpen: openModelMenu,
    onReload: reloadModels,
    onSelect: selectModel,
  });

  const skillMenu = skillOpen && React.createElement('div', { className: 'tl-skill-menu' },
    skillLoading && React.createElement('div', { className: 'tl-skill-empty' }, t('chat.skill.loading')),
    !skillLoading && skillOptions.length === 0 &&
      React.createElement('div', { className: 'tl-skill-empty' }, t('chat.skill.empty')),
    skillOptions.map((skill, index) => React.createElement('button', {
      key: skill.name,
      type: 'button',
      className: 'tl-skill-item' + (index === skillIndex ? ' tl-skill-item--active' : ''),
      onMouseDown: (event: React.MouseEvent) => {
        event.preventDefault();
        selectSkill(skill);
      },
    },
      React.createElement('span', { className: 'tl-skill-name' }, `/${skill.name}`),
      skill.description && React.createElement('span', { className: 'tl-skill-desc' }, skill.description),
      skill.userOnly && React.createElement('span', { className: 'tl-skill-badge' }, t('chat.skill.userOnly')),
    )),
  );

  const inputBar = collapsed ? null : React.createElement('div', { className: 'tl-composer' },
    approvalBar,
    React.createElement('div', { className: 'tl-composer-card' },
      attachmentBar,
      React.createElement('textarea', {
        ref: textareaRef,
        className: 'tl-composer-input',
        value: input,
        placeholder: t('chat.placeholder'),
        disabled: !sessions,
        rows: 1,
        onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setInput(event.target.value),
        onKeyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
          if (skillOpen) {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setSkillIndex(prev => (skillOptions.length > 0 ? (prev + 1) % skillOptions.length : 0));
              return;
            }
            if (event.key === 'ArrowUp') {
              event.preventDefault();
              setSkillIndex(prev => (skillOptions.length > 0 ? (prev - 1 + skillOptions.length) % skillOptions.length : 0));
              return;
            }
            if ((event.key === 'Enter' || event.key === 'Tab') && skillOptions.length > 0) {
              event.preventDefault();
              selectSkill(skillOptions[skillIndex] ?? skillOptions[0]);
              return;
            }
            if (event.key === 'Escape') {
              event.preventDefault();
              setSkillOpen(false);
              return;
            }
          }
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            void send();
          }
        },
      }),
      React.createElement('div', { className: 'tl-composer-row' },
        React.createElement('input', {
          ref: fileInputRef,
          type: 'file',
          multiple: true,
          style: { display: 'none' },
          onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
            addFiles(event.target.files);
            event.target.value = '';
          },
        }),
        React.createElement('div', { className: 'tl-composer-tools' },
          React.createElement('button', {
            type: 'button',
            className: 'tl-composer-icon-btn',
            onClick: () => fileInputRef.current?.click(),
            disabled: !sessions || busy || !fileUpload,
            title: t('chat.attach'),
            'aria-label': t('chat.attach'),
          }, React.createElement(PlusIcon)),
          showVoice && React.createElement('button', {
            type: 'button',
            className: 'tl-composer-chip' + (voicePhase === 'recording' ? ' tl-composer-chip--recording' : ''),
            onClick: () => {
              if (voicePhase === 'recording') void stopRecording();
              else void startRecording();
            },
            disabled: voicePhase === 'transcribing' || voicePhase === 'requesting' || !sessions,
            title: voiceLabel,
            'aria-label': voiceLabel,
          }, React.createElement(MicIcon), React.createElement('span', null, voiceLabel)),
        ),
        React.createElement('div', { className: 'tl-composer-trailing' },
          modelSelect,
          running
            ? React.createElement('button', {
              type: 'button',
              className: 'tl-composer-send tl-composer-send--stop',
              onClick: stop,
              title: t('chat.stop'),
              'aria-label': t('chat.stop'),
            }, React.createElement(StopIcon))
            : React.createElement('button', {
              type: 'button',
              className: 'tl-composer-send',
              onClick: () => void send(),
              disabled: busy || voicePhase !== 'idle' || !sessions || (!input.trim() && attachments.length === 0),
              title: t('chat.send'),
              'aria-label': t('chat.send'),
            }, React.createElement(ArrowUpIcon)),
        ),
      ),
    ),
    skillMenu,
  );

  const planDialog = plan ? React.createElement('div', { className: 'tl-modal-overlay' },
    React.createElement('div', { className: 'tl-modal', style: { width: 'min(720px, 100%)' } },
      React.createElement('div', { className: 'tl-modal-head' },
        React.createElement('b', null, t('chat.confirmTitle')),
        React.createElement('span', { className: 'tl-plan-badge' }, t(`chat.ledger.${plan.ledger}`)),
        React.createElement('span', { className: 'tl-grow' }),
        React.createElement('span', { className: 'tl-hint', style: { padding: 0 } },
          t('chat.actionCount', { count: planRows.length })),
      ),
      React.createElement('div', { className: 'tl-modal-body' },
        planRows.map(row => {
          const changes = plan.ledger === 'team'
            ? describeTeamChanges(row as TeamPlanRow, t)
            : describeChanges(row as PlanRow, t);
          const actionLabel = plan.ledger === 'team' && row.op === 'delete'
            ? t('chat.action.archive')
            : t(`chat.action.${row.op}`);
          const descendants = row.op === 'delete' && row.deleteIds.length > row.ids.length
            ? t(plan.ledger === 'team' ? 'chat.archiveDescendants' : 'chat.descendants', {
                count: row.deleteIds.length - row.ids.length,
              })
            : null;
          return React.createElement('div', { key: row.index, className: 'tl-plan-row' },
            React.createElement('div', { className: 'tl-plan-head' },
              React.createElement('span', { className: 'tl-plan-badge' }, actionLabel),
              React.createElement('span', { className: 'tl-plan-target' }, row.labels.join(' / ') || '—'),
              descendants && React.createElement('span', { className: 'tl-cell--warn' }, descendants),
            ),
            changes.map((change, index) => React.createElement('div', {
              key: index,
              className: 'tl-plan-change',
            }, `${change.label}: ${change.from} → ${change.to}`)),
            row.issues.map((issue, index) => React.createElement('div', {
              key: `i-${index}`,
              className: 'tl-plan-issue',
            }, `${issue.field ? `[${t(`columns.${issue.field}`)}] ` : ''}${t(issue.messageKey, issue.params)}`)),
          );
        }),
      ),
      React.createElement('div', { className: 'tl-modal-foot' },
        issueCount > 0 && React.createElement('span', { className: 'tl-cell--error' },
          t('chat.issueCount', { count: issueCount })),
        React.createElement('button', {
          className: 'tl-btn',
          disabled: planBusy,
          onClick: () => {
            if (!planBusy) setPlan(null);
          },
        }, t('common.cancel')),
        React.createElement('button', {
          className: 'tl-btn tl-btn--primary',
          disabled: issueCount > 0 || planBusy,
          onClick: () => void confirmPlan(),
        }, t('chat.confirmApply')),
      ),
    ),
  ) : null;

  const hasFiles = (event: React.DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes('Files');
  const onDragEnter = (event: React.DragEvent) => {
    if (collapsed || !hasFiles(event)) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setDragging(true);
  };
  const onDragOver = (event: React.DragEvent) => {
    if (collapsed || !hasFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };
  const onDragLeave = (event: React.DragEvent) => {
    if (collapsed || !hasFiles(event)) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragging(false);
  };
  const onDrop = (event: React.DragEvent) => {
    if (collapsed || !hasFiles(event)) return;
    event.preventDefault();
    dragDepthRef.current = 0;
    setDragging(false);
    if (!fileUpload) {
      setNotice({ key: 'chat.attachUnavailable', error: true });
      return;
    }
    addFiles(event.dataTransfer.files);
  };

  const chatStyle = chatHeight === null
    ? undefined
    : ({ '--tl-chat-height': `${chatHeight}px` } as React.CSSProperties);

  return React.createElement(React.Fragment, null,
    React.createElement('div', {
      className: 'tl-chat' + (collapsed ? ' tl-chat--collapsed' : '') + (dragging ? ' tl-chat--dragging' : ''),
      style: chatStyle,
      onDragEnter,
      onDragOver,
      onDragLeave,
      onDrop,
    },
      resizeHandle,
      head,
      body,
      inputBar,
    ),
    planDialog,
  );
}
