import React, { useEffect, useState } from 'react';
import { ApiRequestError, api } from '../../api';
import type { Identity } from '../../auth/tokenStore';

interface Props {
  identity: Identity;
  online: boolean;
}

interface FeedbackItem {
  id: number;
  title: string;
  content: string;
  status: 'open' | 'closed';
  authorId: number;
  authorName: string;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  closedBy: number | null;
  deletedAt: string | null;
}

interface FeedbackPage {
  items: FeedbackItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

interface Filters {
  keyword: string;
  author: string;
  dateFrom: string;
  dateTo: string;
  status: '' | 'open' | 'closed';
}

const EMPTY_FILTERS: Filters = { keyword: '', author: '', dateFrom: '', dateTo: '', status: '' };
const PAGE_SIZES = [10, 20, 50];

function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
}

export function FeedbackPanel({ identity, online }: Props) {
  const isAdmin = identity.role === 'system_admin';
  const [items, setItems] = useState<FeedbackItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [draftFilters, setDraftFilters] = useState<Filters>(EMPTY_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState<Filters>(EMPTY_FILTERS);
  const [reloadKey, setReloadKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [newTitle, setNewTitle] = useState('');
  const [newContent, setNewContent] = useState('');
  const [editId, setEditId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    api
      .get<FeedbackPage>('/api/v1/feedback', {
        page,
        page_size: pageSize,
        keyword: appliedFilters.keyword.trim() || undefined,
        author: appliedFilters.author.trim() || undefined,
        date_from: appliedFilters.dateFrom || undefined,
        date_to: appliedFilters.dateTo || undefined,
        status: appliedFilters.status || undefined,
      })
      .then(data => {
        if (!alive) return;
        if (data.totalPages === 0 && page !== 1) {
          setPage(1);
          return;
        }
        if (data.totalPages > 0 && page > data.totalPages) {
          setPage(data.totalPages);
          return;
        }
        setItems(data.items);
        setTotal(data.total);
        setTotalPages(data.totalPages);
      })
      .catch(err => {
        if (!alive) return;
        if (err instanceof ApiRequestError && err.status !== 401) setError(err.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [page, pageSize, appliedFilters, reloadKey]);

  const reload = () => setReloadKey(v => v + 1);

  const reportError = (err: unknown) => {
    if (err instanceof ApiRequestError && err.status !== 401) setNotice({ text: err.message, error: true });
  };

  const submit = async () => {
    const title = newTitle.trim();
    const content = newContent.trim();
    if (!title || !content) {
      setNotice({ text: '请填写反馈标题和内容', error: true });
      return;
    }
    if (!online || busyKey) return;
    setBusyKey('create');
    setNotice(null);
    try {
      await api.post('/api/v1/feedback', { title, content });
      setNewTitle('');
      setNewContent('');
      setNotice({ text: '反馈已提交' });
      if (page !== 1) setPage(1);
      else reload();
    } catch (err) {
      reportError(err);
    } finally {
      setBusyKey(null);
    }
  };

  const startEdit = (item: FeedbackItem) => {
    setEditId(item.id);
    setEditTitle(item.title);
    setEditContent(item.content);
    setNotice(null);
  };

  const cancelEdit = () => {
    setEditId(null);
    setNotice(null);
  };

  const saveEdit = async (item: FeedbackItem) => {
    const title = editTitle.trim();
    const content = editContent.trim();
    if (!title || !content) {
      setNotice({ text: '请填写反馈标题和内容', error: true });
      return;
    }
    if (!online || busyKey) return;
    setBusyKey(`edit-${item.id}`);
    setNotice(null);
    try {
      await api.patch(`/api/v1/feedback/${item.id}`, { title, content });
      setEditId(null);
      setNotice({ text: '反馈已更新' });
      reload();
    } catch (err) {
      reportError(err);
    } finally {
      setBusyKey(null);
    }
  };

  const setStatus = async (item: FeedbackItem, closed: boolean) => {
    if (!online || busyKey) return;
    const key = `status-${item.id}`;
    setBusyKey(key);
    setNotice(null);
    try {
      await api.post(`/api/v1/feedback/${item.id}/${closed ? 'close' : 'reopen'}`);
      setNotice({ text: closed ? '反馈已关闭' : '反馈已重新打开' });
      reload();
    } catch (err) {
      reportError(err);
    } finally {
      setBusyKey(null);
    }
  };

  const remove = async (item: FeedbackItem) => {
    if (!online || busyKey) return;
    if (!window.confirm(`确认删除反馈「${item.title}」？删除后不可恢复。`)) return;
    const key = `delete-${item.id}`;
    setBusyKey(key);
    setNotice(null);
    try {
      await api.delete(`/api/v1/feedback/${item.id}`);
      setNotice({ text: '反馈已删除' });
      if (items.length === 1 && page > 1) setPage(p => p - 1);
      reload();
    } catch (err) {
      reportError(err);
    } finally {
      setBusyKey(null);
    }
  };

  const applySearch = () => {
    setAppliedFilters({ ...draftFilters });
    setPage(1);
    reload();
  };

  const resetSearch = () => {
    setDraftFilters(EMPTY_FILTERS);
    setAppliedFilters(EMPTY_FILTERS);
    setPage(1);
    reload();
  };

  const patchFilter = (key: keyof Filters, value: string) => {
    setDraftFilters(prev => ({ ...prev, [key]: value }));
  };

  return (
    <div className="tm-scroll" style={{ paddingTop: 8 }}>
      {!online && <div className="tm-banner tm-banner--warn">服务不可用，反馈留言需要在线访问。</div>}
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

      <div className="tm-card">
        <div className="tm-card-head">
          <span className="tm-card-title">提交问题或建议</span>
          <span className="tm-muted">用于收集使用问题与功能建议，作为后续迭代参考</span>
        </div>
        <div className="tm-card-body tm-form">
          <div className="tm-form-row">
            <label>标题</label>
            <input
              className="tl-input"
              maxLength={200}
              value={newTitle}
              placeholder="简要描述问题或建议"
              onChange={e => setNewTitle(e.target.value)}
            />
          </div>
          <div className="tm-form-row tm-form-row--top">
            <label>内容</label>
            <textarea
              className="tl-input tm-textarea"
              rows={4}
              maxLength={5000}
              value={newContent}
              placeholder="请描述具体场景、问题或建议"
              onChange={e => setNewContent(e.target.value)}
            />
          </div>
          <div className="tm-inline">
            <button
              className="tl-btn tl-btn--primary"
              disabled={!online || busyKey === 'create'}
              onClick={() => void submit()}
            >
              {busyKey === 'create' ? '提交中…' : '提交反馈'}
            </button>
            <span className="tm-muted">{newContent.length} / 5000</span>
          </div>
        </div>
      </div>

      <div className="tm-card">
        <div className="tm-card-head">
          <span className="tm-card-title">反馈留言</span>
          <span className="tm-pill">{total}</span>
          <span className="tl-grow" />
          <button className="tl-btn" disabled={loading} onClick={reload}>
            刷新
          </button>
        </div>
        <div className="tm-card-body">
          <div className="tm-feedback-filters">
            <input
              className="tl-input"
              placeholder="关键字（标题/内容）"
              value={draftFilters.keyword}
              onChange={e => patchFilter('keyword', e.target.value)}
            />
            <input
              className="tl-input"
              placeholder="提出人"
              value={draftFilters.author}
              onChange={e => patchFilter('author', e.target.value)}
            />
            <label className="tm-muted">
              从
              <input
                className="tl-input"
                type="date"
                value={draftFilters.dateFrom}
                onChange={e => patchFilter('dateFrom', e.target.value)}
              />
            </label>
            <label className="tm-muted">
              至
              <input
                className="tl-input"
                type="date"
                value={draftFilters.dateTo}
                onChange={e => patchFilter('dateTo', e.target.value)}
              />
            </label>
            <select
              className="tl-select"
              value={draftFilters.status}
              onChange={e => patchFilter('status', e.target.value)}
            >
              <option value="">全部状态</option>
              <option value="open">未关闭</option>
              <option value="closed">已关闭</option>
            </select>
            <button className="tl-btn tl-btn--primary" onClick={applySearch}>
              查询
            </button>
            <button className="tl-btn" onClick={resetSearch}>
              重置
            </button>
          </div>
        </div>
        {loading ? (
          <div className="tl-empty">正在加载反馈留言…</div>
        ) : items.length === 0 ? (
          <div className="tl-empty">暂无反馈留言</div>
        ) : (
          <div className="tm-card-body tm-feedback-list">
            {items.map(item => {
              const editing = editId === item.id;
              const own = item.authorId === identity.id;
              const busy = Boolean(busyKey);
              return (
                <div className="tm-feedback-card" key={item.id}>
                  <div className="tm-feedback-head">
                    <span className={`tl-chip tl-tone--${item.status === 'open' ? 'brand' : 'neutral'}`}>
                      {item.status === 'open' ? '未关闭' : '已关闭'}
                    </span>
                    <span className="tm-feedback-title">{item.title}</span>
                    <span className="tl-grow" />
                    <span className="tm-muted">{item.authorName} · {formatTime(item.createdAt)}</span>
                  </div>
                  {editing ? (
                    <div className="tm-form">
                      <input
                        className="tl-input"
                        maxLength={200}
                        value={editTitle}
                        onChange={e => setEditTitle(e.target.value)}
                      />
                      <textarea
                        className="tl-input tm-textarea"
                        rows={4}
                        maxLength={5000}
                        value={editContent}
                        onChange={e => setEditContent(e.target.value)}
                      />
                      <div className="tm-inline">
                        <button
                          className="tl-btn tl-btn--primary"
                          disabled={!online || busyKey === `edit-${item.id}`}
                          onClick={() => void saveEdit(item)}
                        >
                          {busyKey === `edit-${item.id}` ? '保存中…' : '保存'}
                        </button>
                        <button className="tl-btn" onClick={cancelEdit}>
                          取消
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="tm-feedback-content">{item.content}</div>
                  )}
                  <div className="tm-feedback-meta">
                    {item.updatedAt !== item.createdAt && <span>更新于 {formatTime(item.updatedAt)}</span>}
                    {item.closedAt && <span>关闭于 {formatTime(item.closedAt)}</span>}
                    <span className="tl-grow" />
                    {!editing && (
                      <div className="tm-row-actions">
                        {own && (
                          <button className="tl-btn" disabled={!online || busy} onClick={() => startEdit(item)}>
                            编辑
                          </button>
                        )}
                        {isAdmin && (
                          <>
                            <button
                              className="tl-btn"
                              disabled={!online || busyKey === `status-${item.id}`}
                              onClick={() => void setStatus(item, item.status === 'open')}
                            >
                              {item.status === 'open' ? '关闭' : '重新打开'}
                            </button>
                            <button
                              className="tl-btn tl-btn--danger"
                              disabled={!online || busyKey === `delete-${item.id}`}
                              onClick={() => void remove(item)}
                            >
                              删除
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <div className="tm-pager">
          <span className="tm-muted">共 {total} 条</span>
          <span className="tl-grow" />
          <select
            className="tl-select"
            value={pageSize}
            onChange={e => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
          >
            {PAGE_SIZES.map(size => (
              <option key={size} value={size}>
                每页 {size} 条
              </option>
            ))}
          </select>
          <button className="tl-btn" disabled={loading || page <= 1} onClick={() => setPage(p => p - 1)}>
            上一页
          </button>
          <span className="tm-muted">第 {totalPages === 0 ? 0 : page} / {totalPages} 页</span>
          <button
            className="tl-btn"
            disabled={loading || page >= totalPages}
            onClick={() => setPage(p => p + 1)}
          >
            下一页
          </button>
        </div>
      </div>
    </div>
  );
}
