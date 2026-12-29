import React, { useState } from 'react';
import { CSS } from '../styles';
import type { Translate } from '../i18n';
import type { Identity } from '../auth/tokenStore';
import { TEAM_CSS } from '../team/teamStyles';
import { TeamLedgerView } from '../team/views/TeamLedgerView';
import { LoginView } from '../team/views/LoginView';
import { ArchiveView } from '../team/views/ArchiveView';
import { UsersAdminView } from '../team/views/UsersAdminView';
import { BackupAdminView } from '../team/views/BackupAdminView';
import { HelpFeedbackView } from '../team/views/HelpFeedbackView';
import { displayUserName } from '../userDisplay';
import { TaskLedgerView } from './TaskLedgerView';
import { ReminderView, type OwnerScope } from './ReminderView';
import { DashboardView } from './DashboardView';
import { SyncView } from './SyncView';
import { ErrorBoundary } from './ErrorBoundary';
import { LedgerChatPanel } from './LedgerChatPanel';
import { ReminderBar } from './ReminderBar';

interface AiServices {
  sessions?: any;
  speech?: {
    get: () => any;
    getReadiness: () => { catalog: any; connected: boolean; error: string | null };
    transcribe: (
      payload: { audioBase64: string; providerId?: string; language?: string },
      signal: AbortSignal,
    ) => Promise<string>;
    subscribe: (listener: () => void) => () => void;
  };
  skills?: {
    list: (sessionId: string, signal?: AbortSignal) => Promise<Array<{
      name: string;
      description?: string;
      modelInvocable?: boolean;
    }>>;
  };
  sessionHome?: (
    title: string,
    options?: { pick?: boolean },
  ) => Promise<{ workspaceId?: string; cwd?: string } | null>;
  fileUpload?: any;
  modelDirectories?: any;
  uiSession?: any;
}

interface Props {
  t: Translate;
  aiServices?: AiServices;
  identity: Identity | null;
  online: boolean;
  onLogin: (baseUrl: string, token: string, me: { id: number; name: string; role: string }) => Promise<void> | void;
  onLogout: () => void;
}

type TabKey = 'team' | 'ledger' | 'reminder' | 'sync' | 'dashboard' | 'archive' | 'users' | 'backup' | 'help';

const ROLE_LABELS: Record<string, string> = {
  system_admin: '系统管理员',
  task_admin: '任务管理员',
  task_owner: '任务负责人',
};

export function WorkbenchRoot(props: Props) {
  const { t, aiServices, identity, online, onLogin, onLogout } = props;
  const [tab, setTab] = useState<TabKey>('reminder');
  const [ownerScope, setOwnerScope] = useState<OwnerScope>('team');
  const [loginOpen, setLoginOpen] = useState(false);
  const isAdmin = identity?.role === 'system_admin';

  const tabs: Array<[TabKey, string, boolean?]> = [
    ['reminder', 'tabs.reminder', true],
    ['team', '团队台账', false],
    ['ledger', 'tabs.ledger', true],
    ['sync', 'tabs.sync', true],
    ['dashboard', 'tabs.dashboard', true],
  ];
  if (identity) {
    tabs.push(['archive', '归档', false]);
    if (isAdmin) tabs.push(['users', '用户管理', false]);
    if (isAdmin) tabs.push(['backup', '备份恢复', false]);
  }
  tabs.push(['help', '帮助与反馈', false]);

  const label = (text: string, translate: boolean) => (translate ? t(text) : text);

  const view =
    tab === 'team'
      ? (identity
          ? React.createElement(TeamLedgerView, { t, identity, online })
          : React.createElement('div', { className: 'tl-empty' },
              React.createElement('div', null, '登录后可查看与编辑团队任务'),
              React.createElement('button', {
                className: 'tl-btn tl-btn--primary',
                onClick: () => setLoginOpen(true),
              }, '登录'),
            ))
    : tab === 'ledger' ? React.createElement(TaskLedgerView, { t })
    : tab === 'reminder' ? React.createElement(ReminderView, { t, identity, online, ownerScope, onOwnerScopeChange: setOwnerScope })
    : tab === 'sync' ? React.createElement(SyncView, { t, identity })
    : tab === 'dashboard' ? React.createElement(DashboardView, { t })
    : identity && tab === 'archive' ? React.createElement(ArchiveView, { identity, online })
    : identity && tab === 'users' ? React.createElement(UsersAdminView, { identity, online })
    : identity && tab === 'backup'
      ? React.createElement(BackupAdminView, { identity, online, onLogout })
    : tab === 'help'
      ? (identity
          ? React.createElement(HelpFeedbackView, { identity, online })
          : React.createElement('div', { className: 'tl-empty' },
              React.createElement('div', null, '登录后可查看帮助与反馈'),
              React.createElement('button', {
                className: 'tl-btn tl-btn--primary',
                onClick: () => setLoginOpen(true),
              }, '登录'),
            ))
    : React.createElement(TaskLedgerView, { t });

  const authNode = identity
    ? React.createElement(React.Fragment, null,
        React.createElement('span', { className: 'tl-reminder-auth-user' },
          React.createElement('span', { className: 'tl-reminder-auth-name' }, displayUserName(identity.name, identity.role)),
          React.createElement('span', { className: 'tl-reminder-auth-role' }, ROLE_LABELS[identity.role] ?? identity.role)),
        React.createElement('span', {
          className: online ? 'tm-muted' : 'tm-banner--warn',
          title: online ? '服务在线' : '服务不可用 · 团队数据只读（可能过期）',
        }, online ? '在线' : '离线只读'),
        React.createElement('button', { className: 'tl-btn', onClick: onLogout }, '退出登录'),
      )
    : React.createElement(React.Fragment, null,
        React.createElement('span', { className: 'tm-muted' }, '未登录'),
        React.createElement('button', {
          className: 'tl-btn tl-btn--primary',
          onClick: () => setLoginOpen(true),
        }, '登录'),
      );

  return React.createElement('div', { className: 'tl-root' },
    React.createElement('style', null, CSS + '\n' + TEAM_CSS),
    React.createElement(ReminderBar, { t, auth: authNode, identity, ownerScope }),
    React.createElement('div', { className: 'tl-tabs' },
      tabs.map(([key, text, translate]) => React.createElement('button', {
        key,
        className: 'tl-tab' + (tab === key ? ' tl-tab--active' : ''),
        onClick: () => setTab(key),
      }, label(text, Boolean(translate))))),
    React.createElement('div', { className: 'tl-viewport' },
      // 渲染崩溃时用边界兜底，避免整块白屏；标签栏保持可用。
      React.createElement(ErrorBoundary, null, view),
    ),
    React.createElement(ErrorBoundary, null,
      React.createElement(LedgerChatPanel, {
        t,
        identity,
        online,
        sessions: aiServices?.sessions,
        fileUpload: aiServices?.fileUpload,
        modelDirectories: aiServices?.modelDirectories,
        uiSession: aiServices?.uiSession,
        speech: aiServices?.speech,
        skills: aiServices?.skills,
        sessionHome: aiServices?.sessionHome,
      }),
    ),
    !identity && loginOpen
      ? React.createElement('div', { className: 'tm-modal-mask' },
          React.createElement(LoginView, { onLogin, onCancel: () => setLoginOpen(false) }),
        )
      : null,
  );
}
