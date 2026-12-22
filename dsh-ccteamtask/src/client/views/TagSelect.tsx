import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { tr } from '../i18n';
import { joinTaskTags, splitTaskTags } from '../types';

export interface TagSelectProps {
  value: string;
  options: readonly string[];
  onChange: (next: string) => void;
  placeholder?: string;
  className?: string;
  style?: React.CSSProperties;
  title?: string;
}

/** 任务标签多选：点击展开现有标签，勾选立即回传（英文逗号拼接）。 */
export function TagSelect(props: TagSelectProps) {
  const { value, options, onChange, placeholder, className, style, title } = props;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string[] | null>(null);
  const [rect, setRect] = useState<{ left: number; top: number; width: number } | null>(null);
  const anchorRef = useRef<HTMLSpanElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const tags = draft ?? splitTaskTags(value);

  useEffect(() => {
    if (!open) return;
    const close = () => {
      setOpen(false);
      setDraft(null);
    };
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      close();
    };
    document.addEventListener('mousedown', onDown, true);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [open]);

  const toggleOpen = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (open) {
      setOpen(false);
      setDraft(null);
      return;
    }
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const width = Math.max(160, Math.min(r.width, window.innerWidth - 16));
    setRect({
      left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)),
      top: r.bottom + 2,
      width,
    });
    setDraft(splitTaskTags(value));
    setOpen(true);
  };

  const toggleTag = (tag: string) => {
    const set = new Set(tags);
    if (set.has(tag)) set.delete(tag);
    else set.add(tag);
    const next = [...set];
    setDraft(next);
    onChange(joinTaskTags(next));
  };

  return React.createElement(React.Fragment, null,
    React.createElement('span', {
      ref: anchorRef,
      className: 'tl-tag-select' + (className ? ` ${className}` : ''),
      style,
      title: title ?? (tags.join('，') || placeholder),
      onClick: toggleOpen,
    }, tags.length
      ? tags.map(tag => React.createElement('span', { key: tag, className: 'tl-chip' }, tag))
      : (placeholder ?? '\u00A0')),
    // 菜单挂载到 body，避免被表格滚动容器裁剪，也不受页面缩放影响。
    open && rect && createPortal(React.createElement('div', {
      ref: menuRef,
      className: 'tl-tag-menu',
      style: { left: rect.left, top: rect.top, width: rect.width },
    },
      options.length === 0
        ? React.createElement('div', { className: 'tl-tag-menu-empty' }, tr('filter.tagsEmpty'))
        : options.map(tag => React.createElement('label', { key: tag, className: 'tl-tag-menu-item' },
            React.createElement('input', {
              type: 'checkbox', className: 'tl-checkbox', checked: tags.includes(tag),
              onChange: () => toggleTag(tag),
            }),
            React.createElement('span', null, tag)))),
    document.body),
  );
}
