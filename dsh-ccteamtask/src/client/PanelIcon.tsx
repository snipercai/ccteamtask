import React from 'react';

interface PanelIconProps {
  size?: number;
  active?: boolean;
  t?: (key: string) => string;
}

/** 侧栏面板图标：表格轮廓。 */
export function PanelIcon({ size = 18, active }: PanelIconProps) {
  const color = 'currentColor';
  return React.createElement(
    'svg',
    {
      viewBox: '0 0 24 24',
      width: size,
      height: size,
      'aria-hidden': true,
      style: { display: 'block', opacity: active === false ? 0.75 : 1 },
      fill: 'none',
      stroke: color,
      strokeWidth: 1.6,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    },
    React.createElement('rect', { x: 3, y: 4, width: 18, height: 16, rx: 2 }),
    React.createElement('path', { d: 'M3 10h18' }),
    React.createElement('path', { d: 'M9 4v16' }),
  );
}
