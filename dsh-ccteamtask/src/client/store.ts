import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

interface TablePrefsState {
  columnSizing: Record<string, number>;
  columnVisibility: Record<string, boolean>;
  /** 台账 / 待办提醒各自从左侧可见列开始冻结的列数（台账不含复选框列）。 */
  frozenCount: number;
  reminderFrozenCount: number;
  /** 台账表格字号（px）。 */
  fontSize: number;
  /** 台账表格行高（px）。 */
  rowHeight: number;
  /** 台账页面缩放比例，1 表示 100%。 */
  pageZoom: number;
  setColumnSizing: (sizing: Record<string, number> | ((prev: Record<string, number>) => Record<string, number>)) => void;
  setColumnVisibility: (visibility: Record<string, boolean> | ((prev: Record<string, boolean>) => Record<string, boolean>)) => void;
  setFrozenCount: (count: number) => void;
  setReminderFrozenCount: (count: number) => void;
  setFontSize: (size: number) => void;
  setRowHeight: (height: number) => void;
  setPageZoom: (zoom: number) => void;
  reset: () => void;
}

/** 兼容 TanStack 的函数式 Updater。 */
function asUpdater<T>(value: T | ((prev: T) => T), prev: T): T {
  return typeof value === 'function' ? (value as (p: T) => T)(prev) : value;
}

/**
 * 列宽 / 显隐偏好，persist 到 localStorage，不进 Dexie、不影响导出。
 */
export const useTablePrefs = create<TablePrefsState>()(
  persist(
    set => ({
      columnSizing: {},
      columnVisibility: {},
      frozenCount: 3,
      reminderFrozenCount: 3,
      fontSize: 12,
      rowHeight: 40,
      pageZoom: 1,
      setColumnSizing: columnSizing => set(s => ({ columnSizing: asUpdater(columnSizing, s.columnSizing) })),
      setColumnVisibility: columnVisibility => set(s => ({ columnVisibility: asUpdater(columnVisibility, s.columnVisibility) })),
      setFrozenCount: count => set({ frozenCount: count }),
      setReminderFrozenCount: count => set({ reminderFrozenCount: count }),
      setFontSize: size => set({ fontSize: size }),
      setRowHeight: height => set({ rowHeight: height }),
      setPageZoom: zoom => set({ pageZoom: zoom }),
      reset: () => set({ columnSizing: {}, columnVisibility: {}, fontSize: 12, rowHeight: 40, pageZoom: 1 }),
    }),
    {
      name: 'dsh-task-ledger:table-prefs',
      storage: createJSONStorage(() => localStorage),
      partialize: s => ({
        columnSizing: s.columnSizing,
        columnVisibility: s.columnVisibility,
        frozenCount: s.frozenCount,
        reminderFrozenCount: s.reminderFrozenCount,
        fontSize: s.fontSize,
        rowHeight: s.rowHeight,
        pageZoom: s.pageZoom,
      }),
    },
  ),
);
