import React, { useState } from 'react';
import { ApiRequestError, verifyLogin } from '../../api';
import { clearSession, getAuth } from '../../auth/tokenStore';

interface Props {
  onLogin: (baseUrl: string, token: string, me: { id: number; name: string; role: string }) => Promise<void> | void;
}

export function LoginView({ onLogin }: Props) {
  const stored = getAuth();
  const [baseUrl, setBaseUrl] = useState(stored?.baseUrl ?? 'http://localhost:8000');
  const [token, setToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = baseUrl.trim().replace(/\/+$/, '');
    const value = token.trim();
    if (!url) {
      setError('请填写服务地址');
      return;
    }
    if (!value) {
      setError('请填写 Access Token');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const me = await verifyLogin(url, value);
      await onLogin(url, value, me);
    } catch (err) {
      if (err instanceof ApiRequestError) setError(err.message);
      else setError('登录失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="tl-root">
      <div className="tm-login-wrap">
        <form className="tm-login-card" onSubmit={submit}>
          <div className="tm-login-title">团队任务台账 · 登录</div>
          <div className="tm-muted">使用个人 Access Token 接入团队服务；个人台账数据仅保存在本机。</div>
          <div className="tm-form">
            <div className="tm-form-row">
              <label htmlFor="tm-base-url">服务地址</label>
              <input
                id="tm-base-url"
                className="tl-input"
                value={baseUrl}
                onChange={e => setBaseUrl(e.target.value)}
                placeholder="https://ccteamtask.example.com"
                autoComplete="off"
              />
            </div>
            <div className="tm-form-row">
              <label htmlFor="tm-token">Access Token</label>
              <div className="tm-inline">
                <input
                  id="tm-token"
                  className="tl-input"
                  style={{ flex: 1 }}
                  type={showToken ? 'text' : 'password'}
                  value={token}
                  onChange={e => setToken(e.target.value)}
                  placeholder="cct_..."
                  autoComplete="off"
                  spellCheck={false}
                />
                <button type="button" className="tl-btn" onClick={() => setShowToken(v => !v)}>
                  {showToken ? '隐藏' : '显示'}
                </button>
                <button
                  type="button"
                  className="tl-btn"
                  onClick={() => {
                    setToken('');
                    clearSession();
                  }}
                >
                  清除
                </button>
              </div>
            </div>
          </div>
          {error && <div className="tl-notice tl-notice--error">{error}</div>}
          <div className="tm-inline">
            <button type="submit" className="tl-btn tl-btn--primary" disabled={busy}>
              {busy ? '登录中…' : '登录'}
            </button>
            <span className="tm-muted">Token 仅保存在本机 localStorage；生产环境请使用 HTTPS 访问。</span>
          </div>
        </form>
      </div>
    </div>
  );
}
