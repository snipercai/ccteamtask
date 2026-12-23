import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export type EditableKind = 'text' | 'number' | 'date' | 'select' | 'longtext';

export interface SelectOption { label: string; value: string }

export interface EditableProps {
  value: string | number | null;
  kind: EditableKind;
  options?: readonly SelectOption[];
  cellClass?: string;
  title?: string;
  /** 与展开箭头、行内操作按钮同行时使用，避免占满整行。 */
  flex?: boolean;
  /** 纯文本展示，不加常显控件描边。 */
  plain?: boolean;
  /** 下拉框附加 class，按当前值计算。 */
  selectClass?: (value: string) => string;
  onCommit: (raw: string) => void;
}

interface LongTextPopover {
  left: number;
  top: number;
  width: number;
  maxHeight: number;
  fontSize: string;
  above: boolean;
}

const LONG_TEXT_BOX_GAP = 4;
const LONG_TEXT_MIN_HEIGHT = 44;
const LONG_TEXT_MAX_HEIGHT = 240;

export function EditableCell(props: EditableProps) {
  const { value, kind, options, cellClass, title, flex, plain, selectClass, onCommit } = props;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [popover, setPopover] = useState<LongTextPopover | null>(null);
  const finishedRef = useRef(false);
  const draftRef = useRef('');
  const areaRef = useRef<HTMLTextAreaElement | null>(null);
  const initial = value === null || value === undefined ? '' : String(value);
  const isLongText = kind === 'longtext';

  const commit = () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setEditing(false);
    setPopover(null);
    if (draftRef.current !== initial) onCommit(draftRef.current);
  };
  const cancel = () => {
    finishedRef.current = true;
    setEditing(false);
    setPopover(null);
  };

  // 长文本浮层打开后聚焦并把光标放到末尾。
  useEffect(() => {
    if (!editing || !isLongText) return;
    const el = areaRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [editing, isLongText]);

  // 长文本浮层随内容自动增高（到 maxHeight 后改为内部滚动），保留原滚动位置避免光标跳动。
  useEffect(() => {
    if (!editing || !isLongText || !popover) return;
    const el = areaRef.current;
    if (!el) return;
    const prevScrollTop = el.scrollTop;
    el.style.height = 'auto';
    const next = Math.min(Math.max(LONG_TEXT_MIN_HEIGHT, el.scrollHeight + 2), popover.maxHeight);
    el.style.height = `${next}px`;
    el.scrollTop = prevScrollTop;
  }, [editing, isLongText, draft, popover]);

  // 表格滚动或窗口尺寸变化时浮层与单元格脱离，直接提交关闭。
  useEffect(() => {
    if (!editing || !isLongText) return;
    const onScroll = (e: Event) => {
      if (e.target === areaRef.current) return;
      commit();
    };
    const onResize = () => commit();
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [editing, isLongText, initial, onCommit]);

  // 下拉字段常驻 select，单击即可展开选项，省去先进入编辑态的一次点击。
  if (kind === 'select') {
    return React.createElement('select', {
      className: 'tl-select tl-cell-select' + (selectClass ? ' ' + selectClass(initial) : ''),
      value: initial,
      title: title,
      onChange: (e: React.ChangeEvent<HTMLSelectElement>) => onCommit(e.target.value),
    }, (options ?? []).map(o => React.createElement('option', { key: o.value, value: o.value }, o.label)));
  }

  const openLongText = (e: React.MouseEvent<HTMLElement>) => {
    const el = e.currentTarget;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.max(320, Math.min(480, vw - 16));
    const left = Math.max(8, Math.min(rect.left, vw - width - 8));
    const below = vh - rect.bottom - 12;
    const above = rect.top - 12;
    const placeAbove = below < 120 && above > below;
    const space = Math.max(LONG_TEXT_MIN_HEIGHT, placeAbove ? above : below);
    // 浮层挂在 body，不继承缩放容器里的字号变量，按当前单元格字号与页面缩放换算。
    const pageEl = el.closest('.tl-page') as HTMLElement | null;
    const zoom = pageEl ? parseFloat(pageEl.style.zoom) || 1 : 1;
    const fontSize = parseFloat(window.getComputedStyle(el).fontSize) || 12;
    setPopover({
      left,
      top: placeAbove ? rect.top - LONG_TEXT_BOX_GAP : rect.bottom + LONG_TEXT_BOX_GAP,
      width,
      maxHeight: Math.min(LONG_TEXT_MAX_HEIGHT, space),
      fontSize: `${fontSize * zoom}px`,
      above: placeAbove,
    });
  };

  const start = (e: React.MouseEvent<HTMLElement>) => {
    finishedRef.current = false;
    draftRef.current = initial;
    setDraft(initial);
    if (isLongText) openLongText(e);
    else setPopover(null);
    setEditing(true);
  };

  if (editing) {
    if (isLongText) {
      const className = 'tl-cell-edit tl-cell-edit--active'
        + (flex ? ' tl-cell-edit--flex' : '')
        + (plain ? ' tl-cell-edit--plain' : '')
        + (cellClass ? ` ${cellClass}` : '');
      return React.createElement(React.Fragment, null,
        React.createElement('span', { className, title: title }, draft || '\u00A0'),
        popover && createPortal(React.createElement('textarea', {
          ref: areaRef,
          className: 'tl-cell-popover',
          value: draft,
          rows: 1,
          style: {
            left: popover.left,
            top: popover.top,
            width: popover.width,
            maxHeight: popover.maxHeight,
            fontSize: popover.fontSize,
            ...(popover.above ? { transform: 'translateY(-100%)' } : {}),
          },
          onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => {
            draftRef.current = e.target.value;
            setDraft(e.target.value);
          },
          onBlur: commit,
          onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              cancel();
            } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              commit();
            }
          },
        }), document.body));
    }
    return React.createElement('input', {
      className: 'tl-cell-input',
      autoFocus: true,
      type: kind === 'number' ? 'number' : kind === 'date' ? 'date' : 'text',
      value: draft,
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
        draftRef.current = e.target.value;
        setDraft(e.target.value);
      },
      onBlur: commit,
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key === 'Enter') commit();
        else if (e.key === 'Escape') cancel();
      },
    });
  }
  const className = 'tl-cell-edit'
    + (flex ? ' tl-cell-edit--flex' : '')
    + (plain ? ' tl-cell-edit--plain' : '')
    + (cellClass ? ` ${cellClass}` : '');
  return React.createElement('span', { className, title: title, onClick: start }, initial || '\u00A0');
}
