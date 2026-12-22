import React, { useEffect, useMemo, useState } from 'react';
import { downloadLog, getLogEntries, type LogEntry } from '../logger';
import type { Translate } from '../i18n';

interface Props {
  t: Translate;
  onClose: () => void;
}

function searchText(entry: LogEntry): string {
  return `${entry.ts} ${entry.level} ${entry.tag} ${entry.msg} ${entry.meta ?? ''}`.toLowerCase();
}

function lineClass(entry: LogEntry): string {
  if (entry.level === 'error') return 'tl-log-line tl-log-line--error';
  if (entry.level === 'warn') return 'tl-log-line tl-log-line--warn';
  return 'tl-log-line';
}

/** 日志在线查看：关键字过滤、每秒增量刷新、导出 .log 文件。 */
export function LogViewer(props: Props) {
  const { t, onClose } = props;
  const [keyword, setKeyword] = useState('');
  const [entries, setEntries] = useState<readonly LogEntry[]>(() => getLogEntries().slice());

  useEffect(() => {
    const timer = window.setInterval(() => {
      const next = getLogEntries();
      // 无新增日志时保持同一引用，避免每秒无谓重渲染。
      setEntries(prev => (next.length === prev.length && next[next.length - 1] === prev[prev.length - 1] ? prev : next.slice()));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const filtered = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    const hits = q ? entries.filter(entry => searchText(entry).includes(q)) : entries;
    // 最新日志排在最前，打开即可看到刚发生的事件。
    return [...hits].reverse();
  }, [entries, keyword]);

  return (
    <div className="tl-modal-overlay">
      <div className="tl-modal" style={{ width: 'min(880px, 100%)' }}>
        <div className="tl-modal-head">
          <strong>{t('log.title')}</strong>
          <input
            className="tl-input"
            style={{ flex: 1, marginLeft: 8 }}
            placeholder={t('log.searchPlaceholder')}
            value={keyword}
            onChange={e => setKeyword(e.target.value)}
          />
          <span className="tl-hint" style={{ padding: 0, whiteSpace: 'nowrap' }}>
            {t('log.count', { hit: filtered.length, total: entries.length })}
          </span>
        </div>
        <div className="tl-modal-body">
          {filtered.length === 0 ? (
            <div className="tl-hint" style={{ padding: 0 }}>
              {keyword.trim() ? t('log.noMatch') : t('log.empty')}
            </div>
          ) : (
            <div className="tl-log-list">
              {filtered.map((entry, index) => (
                <div key={`${entry.ts}-${index}`} className={lineClass(entry)}>
                  <span className="tl-log-meta">[{entry.ts}] [{entry.level.toUpperCase()}] [{entry.tag}]</span>
                  <span> {entry.msg}</span>
                  {entry.meta && <pre className="tl-log-meta-block">{entry.meta}</pre>}
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="tl-modal-foot">
          <button className="tl-btn" onClick={onClose}>{t('common.close')}</button>
          <button className="tl-btn" onClick={downloadLog}>{t('log.export')}</button>
        </div>
      </div>
    </div>
  );
}
