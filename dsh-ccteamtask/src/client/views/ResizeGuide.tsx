import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface ResizeGuideState { x: number; top: number; bottom: number }

/** 列宽拖拽提示线：按下列宽手柄后跟随鼠标显示在表格区域内的垂直参考线。 */
export function useResizeGuide() {
  const [guide, setGuide] = useState<ResizeGuideState | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => () => cleanupRef.current?.(), []);

  const begin = useCallback((e: React.MouseEvent) => {
    cleanupRef.current?.();
    const wrap = (e.currentTarget as HTMLElement).closest('.tl-table-wrap');
    const measure = () => {
      const rect = wrap?.getBoundingClientRect();
      return {
        top: rect ? Math.max(0, rect.top) : 0,
        bottom: rect ? Math.max(0, window.innerHeight - rect.bottom) : 0,
      };
    };
    setGuide({ x: e.clientX, ...measure() });
    const onMove = (ev: MouseEvent) => setGuide({ x: ev.clientX, ...measure() });
    const onUp = () => {
      setGuide(null);
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      cleanupRef.current = null;
    };
    cleanupRef.current = onUp;
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }, []);

  return { guide, begin };
}

export function ResizeGuide(props: { guide: ResizeGuideState | null }) {
  const { guide } = props;
  if (!guide || typeof document === 'undefined') return null;
  return createPortal(React.createElement('div', {
    className: 'tl-resize-guide',
    style: { left: guide.x, top: guide.top, bottom: guide.bottom },
  }), document.body);
}
