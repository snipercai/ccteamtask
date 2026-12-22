import React from 'react';
import { downloadLog, exportLogText, log } from '../logger';
import { tr } from '../i18n';

interface Props {
  children?: React.ReactNode;
}

interface State {
  error: Error | null;
  info: string;
}

/**
 * 渲染级错误边界：捕获子组件渲染崩溃，避免整块白屏；
 * 显示错误信息与堆栈，并提供导出 / 复制日志、重试按钮。
 */
export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { error: null, info: '' };
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    log('error', 'react.boundary', `render crashed: ${error.message}`, {
      name: error.name,
      message: error.message,
      stack: error.stack,
      componentStack: info.componentStack,
    });
    this.setState({ info: info.componentStack ?? '' });
  }

  reset = (): void => {
    this.setState({ error: null, info: '' });
  };

  copyLog = (): void => {
    try {
      const text = exportLogText();
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text).catch(() => { /* 忽略 */ });
      }
    } catch {
      // 忽略复制失败。
    }
  };

  render(): React.ReactNode {
    if (this.state.error) {
      const err = this.state.error;
      return React.createElement('div', { className: 'tl-error' },
        React.createElement('div', { className: 'tl-error-title' }, tr('log.crashTitle')),
        React.createElement('p', null, String(err.message)),
        React.createElement('pre', { className: 'tl-pre' }, `${err.stack ?? ''}\n${this.state.info}`),
        React.createElement('div', { className: 'tl-error-actions' },
          React.createElement('button', { className: 'tl-btn tl-btn--primary', onClick: downloadLog }, tr('log.export')),
          React.createElement('button', { className: 'tl-btn', onClick: this.copyLog }, tr('log.copy')),
          React.createElement('button', { className: 'tl-btn', onClick: this.reset }, tr('log.reset')),
        ),
        React.createElement('div', { className: 'tl-hint', style: { padding: '8px 0 0' } }, tr('log.hint')),
      );
    }
    return this.props.children ?? null;
  }
}
