import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiRequestError } from '../api';
import { getAuth, getIdentity, saveAuth, saveIdentity, clearSession, setUnauthorizedHandler, type Identity } from '../auth/tokenStore';
import { closeUserDbs, openUserDbs } from '../db';
import { ensureHostStorage } from '../hostStorage';
import { log } from '../logger';
import { CSS } from '../styles';
import { markMe, startSyncLoop, syncNow } from '../teamStore';
import { WorkbenchRoot } from '../views/WorkbenchRoot';
import { TEAM_CSS } from './teamStyles';
import { LoginView } from './views/LoginView';

interface Props {
  t: any;
  aiServices?: any;
}

type Phase = 'boot' | 'login' | 'app';

export function TeamRoot(props: Props) {
  const [phase, setPhase] = useState<Phase>('boot');
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [online, setOnline] = useState(true);
  const stopLoopRef = useRef<(() => void) | null>(null);

  const stopSync = useCallback(() => {
    stopLoopRef.current?.();
    stopLoopRef.current = null;
  }, []);

  const toLogin = useCallback(() => {
    stopSync();
    closeUserDbs();
    clearSession();
    setIdentity(null);
    setOnline(true);
    setPhase('login');
  }, [stopSync]);

  useEffect(() => {
    setUnauthorizedHandler(() => toLogin());
    return () => setUnauthorizedHandler(null);
  }, [toLogin]);

  const beginApp = useCallback(
    async (ident: Identity, opts: { forceFull?: boolean } = {}) => {
      try {
        await openUserDbs(ident.userId);
      } catch (err) {
        log('error', 'team', `open user dbs failed: ${err instanceof Error ? err.message : String(err)}`);
        toLogin();
        return;
      }
      setIdentity(ident);
      saveIdentity(ident);
      setPhase('app');

      const startLoop = () => {
        stopSync();
        stopLoopRef.current = startSyncLoop(ok => setOnline(ok));
      };

      try {
        const me = await api.get<{ id: number; name: string; role: string }>('/api/v1/me');
        const fresh: Identity = { ...ident, userId: me.id, name: me.name, role: me.role };
        setIdentity(fresh);
        saveIdentity(fresh);
        await markMe(me);
        setOnline(true);
        await syncNow(Boolean(opts.forceFull));
        setOnline(true);
      } catch (err) {
        if (err instanceof ApiRequestError && err.status === 401) {
          // 401 已由 api.ts 清理并触发 toLogin
          return;
        }
        // 网络失败：保留个人台账与团队缓存只读可用
        setOnline(false);
      }
      startLoop();
    },
    [stopSync, toLogin],
  );

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        await ensureHostStorage();
      } catch (err) {
        log('error', 'storage', `host storage init failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      if (!alive) return;
      const auth = getAuth();
      const saved = getIdentity();
      if (auth && saved && saved.userId) {
        void beginApp({ ...saved, baseUrl: auth.baseUrl });
      } else {
        setPhase('login');
      }
    })();
    return () => {
      alive = false;
      stopSync();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleLogin = useCallback(
    async (baseUrl: string, token: string, me: { id: number; name: string; role: string }) => {
      saveAuth(baseUrl, token);
      const ident: Identity = {
        userId: me.id,
        name: me.name,
        role: me.role,
        baseUrl: baseUrl.replace(/\/+$/, ''),
      };
      await beginApp(ident, { forceFull: true });
    },
    [beginApp],
  );

  const style = <style>{CSS + '\n' + TEAM_CSS}</style>;
  if (phase === 'boot') {
    return (
      <>
        {style}
        <div className="tl-root">
          <div className="tl-empty">正在加载…</div>
        </div>
      </>
    );
  }
  if (phase === 'login' || !identity) {
    return (
      <>
        {style}
        <LoginView onLogin={handleLogin} />
      </>
    );
  }
  return (
    <WorkbenchRoot
      key={identity.userId}
      t={props.t}
      aiServices={props.aiServices}
      identity={identity}
      online={online}
      onLogout={toLogin}
    />
  );
}
