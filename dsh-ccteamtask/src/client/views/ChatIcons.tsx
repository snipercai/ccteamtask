import React from 'react';

const base = {
  viewBox: '0 0 16 16',
  width: 16,
  height: 16,
  'aria-hidden': true,
  focusable: 'false',
} as const;

export function PlusIcon() {
  return (
    <svg {...base}>
      <path d="M8 3.25v9.5M3.25 8h9.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export function ArrowUpIcon() {
  return (
    <svg {...base}>
      <path
        d="M8 12.5V3.75M4.25 7.5L8 3.75l3.75 3.75"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function StopIcon() {
  return (
    <svg {...base}>
      <rect x="4.25" y="4.25" width="7.5" height="7.5" rx="1.4" fill="currentColor" />
    </svg>
  );
}

export function MicIcon() {
  return (
    <svg {...base}>
      <rect x="6" y="2.25" width="4" height="7.25" rx="2" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path
        d="M3.75 7.5a4.25 4.25 0 0 0 8.5 0M8 11.9v1.85"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}
