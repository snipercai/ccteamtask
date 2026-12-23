import { useEffect, useState } from 'react';
import { localToday } from './compute';
import { subscribeDbChange } from './db';
import { subscribeOptionsChange } from './options';

/** 订阅内存库变更，表数据变化时自动重算。 */
export function useLiveQuery<T>(querier: () => T | Promise<T>, deps: readonly unknown[] = []): T | undefined {
  const [value, setValue] = useState<T | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    let seq = 0;
    const run = () => {
      const current = ++seq;
      void Promise.resolve()
        .then(querier)
        .then(result => {
          if (alive && current === seq) setValue(result);
        })
        .catch((error: unknown) => {
          if (alive) console.error('[ccteamtask] liveQuery error', error);
        });
    };
    run();
    const unsubscribe = subscribeDbChange(run);
    return () => {
      alive = false;
      unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return value;
}

/** 订阅选项变更（任务类型新增/修改/远端合并）并返回版本号，用于驱动视图重算。 */
export function useOptionsVersion(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => subscribeOptionsChange(() => setVersion(v => v + 1)), []);
  return version;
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
