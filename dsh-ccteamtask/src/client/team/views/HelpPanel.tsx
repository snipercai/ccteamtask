import React, { useEffect, useRef, useState } from 'react';
import { ApiRequestError, api } from '../../api';
import type { Identity } from '../../auth/tokenStore';
import { MarkdownText } from '../../views/MarkdownText';
import { isHelpChanged, readCachedHelp, writeCachedHelp, type HelpDoc } from '../helpCache';

interface Props {
  identity: Identity;
  online: boolean;
}

const MAX_UPLOAD_BYTES = 512 * 1024;
const MAX_CONTENT_CHARS = 200000;

function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
}

export function HelpPanel({ identity, online }: Props) {
  const isAdmin = identity.role === 'system_admin';
  const [help, setHelp] = useState<HelpDoc | null>(() => readCachedHelp());
  const [loading, setLoading] = useState(() => help === null && online);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [editing, setEditing] = useState(false);
  const [preview, setPreview] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [busy, setBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // 每次进入/切回帮助子页先展示本地缓存；在线时再读取服务端，有变化才更新展示与缓存。
  useEffect(() => {
    let alive = true;
    const cached = readCachedHelp();
    setHelp(cached);
    setError('');
    if (!online) {
      setLoading(false);
      return () => {
        alive = false;
      };
    }
    setLoading(cached === null);
    void (async () => {
      try {
        const data = await api.get<{ help: HelpDoc | null }>('/api/v1/help');
        if (!alive) return;
        const fresh = data.help ?? null;
        if (isHelpChanged(cached, fresh)) {
          setHelp(fresh);
          writeCachedHelp(fresh);
        }
      } catch (err) {
        if (!alive) return;
        if (err instanceof ApiRequestError && err.status !== 401) {
          setError(cached ? '无法连接服务，当前展示上次缓存的帮助文档。' : err.message);
        }
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [online]);

  const startEdit = () => {
    setDraftTitle(help?.title ?? '');
    setDraftContent(help?.content ?? '');
    setPreview(false);
    setEditing(true);
    setNotice(null);
  };

  const cancelEdit = () => {
    setEditing(false);
    setPreview(false);
    setNotice(null);
  };

  const onPickFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setNotice(null);
    if (!/\.(md|markdown)$/i.test(file.name)) {
      setNotice({ text: '仅支持上传 .md 或 .markdown 格式的 Markdown 文件', error: true });
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setNotice({ text: 'Markdown 文件不能超过 512 KB', error: true });
      return;
    }
    let text = '';
    try {
      text = await file.text();
    } catch {
      setNotice({ text: '读取文件失败，请重试', error: true });
      return;
    }
    if (!text.trim()) {
      setNotice({ text: 'Markdown 文件内容为空', error: true });
      return;
    }
    if (text.length > MAX_CONTENT_CHARS) {
      setNotice({ text: `帮助文档内容不能超过 ${MAX_CONTENT_CHARS} 个字符`, error: true });
      return;
    }
    setDraftTitle(file.name.replace(/\.(md|markdown)$/i, '').trim().slice(0, 200) || '使用帮助');
    setDraftContent(text);
    setPreview(true);
    setEditing(true);
    setNotice({ text: '已读取 Markdown 文件，请预览并点击保存后生效' });
  };

  const save = async () => {
    if (!online || busy) return;
    const title = draftTitle.trim();
    if (!title) {
      setNotice({ text: '请输入帮助文档标题', error: true });
      return;
    }
    if (!draftContent.trim()) {
      setNotice({ text: '帮助文档内容不能为空', error: true });
      return;
    }
    if (draftContent.length > MAX_CONTENT_CHARS) {
      setNotice({ text: `帮助文档内容不能超过 ${MAX_CONTENT_CHARS} 个字符`, error: true });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const saved = await api.patch<HelpDoc>('/api/v1/admin/help', { title, content: draftContent });
      setHelp(saved);
      writeCachedHelp(saved);
      setEditing(false);
      setPreview(false);
      setNotice({ text: '帮助文档已保存' });
    } catch (err) {
      if (err instanceof ApiRequestError && err.status !== 401) setNotice({ text: err.message, error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="tm-scroll" style={{ paddingTop: 8 }}>
      {!online && (
        <div className="tm-banner tm-banner--warn">
          {help ? '服务不可用，当前展示上次缓存的帮助文档。' : '服务不可用，暂无本地缓存的帮助文档。'}
        </div>
      )}
      {(error || notice) && (
        <div className="tm-feedback">
          {error && <div className="tm-alert tm-alert--error">{error}</div>}
          {notice && (
            <div className={'tm-alert' + (notice.error ? ' tm-alert--error' : '')}>
              <span className="tm-alert-text">{notice.text}</span>
            </div>
          )}
        </div>
      )}
      {loading ? (
        <div className="tl-empty">正在加载帮助文档…</div>
      ) : editing ? (
        <div className="tm-card">
          <div className="tm-card-head">
            <span className="tm-card-title">编辑帮助文档</span>
            <span className="tm-muted">支持 Markdown 语法</span>
            <span className="tl-grow" />
            <button className="tl-btn" onClick={() => setPreview(v => !v)}>
              {preview ? '继续编辑' : '预览'}
            </button>
          </div>
          <div className="tm-card-body tm-form">
            <div className="tm-form-row">
              <label>文档标题</label>
              <input
                className="tl-input"
                maxLength={200}
                value={draftTitle}
                placeholder="请输入帮助文档标题"
                onChange={e => setDraftTitle(e.target.value)}
              />
            </div>
            <div className="tm-form-row tm-form-row--top">
              <label>文档内容</label>
              {preview ? (
                <div className="tm-help-doc">
                  {draftContent.trim() ? <MarkdownText text={draftContent} /> : <span className="tm-muted">暂无内容</span>}
                </div>
              ) : (
                <textarea
                  className="tl-input tm-textarea"
                  rows={18}
                  maxLength={MAX_CONTENT_CHARS}
                  value={draftContent}
                  placeholder="请输入 Markdown 内容"
                  onChange={e => setDraftContent(e.target.value)}
                />
              )}
            </div>
            <div className="tm-inline">
              <button className="tl-btn tl-btn--primary" disabled={!online || busy} onClick={() => void save()}>
                {busy ? '保存中…' : '保存'}
              </button>
              <button className="tl-btn" disabled={busy} onClick={cancelEdit}>
                取消
              </button>
              <span className="tm-muted">{draftContent.length} / {MAX_CONTENT_CHARS}</span>
            </div>
          </div>
        </div>
      ) : help ? (
        <div className="tm-card">
          <div className="tm-card-head">
            <span className="tm-card-title">{help.title}</span>
            <span className="tm-muted">
              最后更新：{formatTime(help.updatedAt)}
              {help.updatedByName ? ` · ${help.updatedByName}` : ''}
            </span>
            <span className="tl-grow" />
            {isAdmin && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".md,.markdown,text/markdown"
                  style={{ display: 'none' }}
                  onChange={e => void onPickFile(e)}
                />
                <button className="tl-btn" disabled={!online} onClick={() => fileInputRef.current?.click()}>
                  上传 Markdown
                </button>
                <button className="tl-btn" disabled={!online} onClick={startEdit}>
                  编辑
                </button>
              </>
            )}
          </div>
          <div className="tm-card-body tm-help-doc">
            <MarkdownText text={help.content} />
          </div>
        </div>
      ) : (
        <div className="tm-card">
          <div className="tm-card-head">
            <span className="tm-card-title">使用帮助</span>
            <span className="tl-grow" />
            {isAdmin && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".md,.markdown,text/markdown"
                  style={{ display: 'none' }}
                  onChange={e => void onPickFile(e)}
                />
                <button className="tl-btn" disabled={!online} onClick={() => fileInputRef.current?.click()}>
                  上传 Markdown
                </button>
                <button className="tl-btn" disabled={!online} onClick={startEdit}>
                  编辑
                </button>
              </>
            )}
          </div>
          <div className="tm-card-body">
            <div className="tl-empty">
              {isAdmin ? '暂无帮助文档，可上传 Markdown 文件或手工编辑。' : '暂无帮助文档'}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
