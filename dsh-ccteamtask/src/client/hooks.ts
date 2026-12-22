import { liveQuery } from 'dexie';
import { useEffect, useState } from 'react';
import { localToday } from './compute';

/** 订阅 Dexie liveQuery，表数据变化时自动重算。 */
export function useLiveQuery<T>(querier: () => T | Promise<T>, deps: readonly unknown[] = []): T | undefined {
  const [value, setValue] = useState<T | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    const sub = liveQuery(querier).subscribe({
      next: (v: T) => {
        if (alive) setValue(v);
      },
      error: (e: unknown) => console.error('[task-ledger] liveQuery error', e),
    });
    return () => {
      alive = false;
      sub.unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return value;
}

/**
 * 今日日期，随可见性变化、窗口焦点与 60 秒兜底定时器更新；所有视图共用。
 */
export function useToday(): string {
  const [today, setToday] = useState<string>(() => localToday());
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const check = () => {
      const now = localToday();
      setToday(prev => (prev === now ? prev : now));
    };
    const onVisible = () => {
      if (!document.hidden) check();
    };
    const onFocus = () => check();
    check();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    timer = setInterval(check, 60000);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
      if (timer) clearInterval(timer);
    };
  }, []);
  return today;
}
