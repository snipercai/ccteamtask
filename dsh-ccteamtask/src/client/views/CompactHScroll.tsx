import React, { useEffect, useRef, useState } from 'react';

interface Props {
  children: React.ReactNode;
  contentWidth?: number;
  scrollRef?: React.RefObject<HTMLDivElement | null>;
  /** 撑满父容器高度（台账虚拟表格），保留纵向滚动条；否则只处理横向滚动。 */
  fill?: boolean;
}

/** 隐藏原生横向滚动条，仅在右下角保留可拖动的短滚动条。 */
export function CompactHScroll({ children, contentWidth, scrollRef, fill }: Props) {
  const innerRef = useRef<HTMLDivElement | null>(null);
  const ref = scrollRef ?? innerRef;
  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ startX: number; startScroll: number; trackWidth: number; thumbWidth: number } | null>(null);
  const [view, setView] = useState({ scrollLeft: 0, clientWidth: 0, scrollWidth: 0 });

  const update = () => {
    const el = ref.current;
    if (!el) return;
    setView(prev => (
      prev.scrollLeft === el.scrollLeft && prev.clientWidth === el.clientWidth && prev.scrollWidth === el.scrollWidth
        ? prev
        : { scrollLeft: el.scrollLeft, clientWidth: el.clientWidth, scrollWidth: el.scrollWidth }
    ));
  };

  useEffect(() => {
    update();
  }, [contentWidth]);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    update();
    return () => observer.disconnect();
  }, []);

  const overflow = view.scrollWidth > view.clientWidth + 1;
  const ratio = overflow && view.scrollWidth > 0 ? Math.max(view.clientWidth / view.scrollWidth, 0.12) : 1;
  const maxScroll = Math.max(0, view.scrollWidth - view.clientWidth);
  const leftPct = overflow && maxScroll > 0 ? (view.scrollLeft / maxScroll) * (100 - ratio * 100) : 0;

  const onThumbDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    const track = trackRef.current;
    if (!el || !track) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 忽略指针捕获失败。
    }
    dragRef.current = {
      startX: e.clientX,
      startScroll: el.scrollLeft,
      trackWidth: track.clientWidth,
      thumbWidth: track.clientWidth * ratio,
    };
  };
  const onThumbMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const el = ref.current;
    if (!drag || !el) return;
    const usable = Math.max(1, drag.trackWidth - drag.thumbWidth);
    const max = Math.max(0, el.scrollWidth - el.clientWidth);
    el.scrollLeft = drag.startScroll + ((e.clientX - drag.startX) * max) / usable;
  };
  const onThumbUp = (e: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // 忽略指针释放失败。
    }
  };
  const onTrackDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    const el = ref.current;
    const track = trackRef.current;
    if (!el || !track) return;
    const rect = track.getBoundingClientRect();
    const thumbWidth = rect.width * ratio;
    const usable = Math.max(1, rect.width - thumbWidth);
    const pct = Math.min(1, Math.max(0, (e.clientX - rect.left - thumbWidth / 2) / usable));
    el.scrollLeft = pct * Math.max(0, el.scrollWidth - el.clientWidth);
  };

  return (
    <div className={'tl-xwrap' + (fill ? ' tl-xwrap--fill' : '')}>
      <div ref={ref} className={'tl-table-wrap ' + (fill ? 'tl-xscroll-v' : 'tl-xscroll-h')} onScroll={update}>
        {children}
      </div>
      {overflow && (
        <div className="tl-xbar" ref={trackRef} onPointerDown={onTrackDown}>
          <div
            className="tl-xthumb"
            style={{ width: `${ratio * 100}%`, left: `${leftPct}%` }}
            onPointerDown={onThumbDown}
            onPointerMove={onThumbMove}
            onPointerUp={onThumbUp}
            onPointerCancel={onThumbUp}
          />
        </div>
      )}
    </div>
  );
}
