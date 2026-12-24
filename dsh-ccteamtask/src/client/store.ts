import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { createDefaultReminderCategories, type ReminderCategory } from './reminderCategories';
import type { TopBarConfig } from './reminderBarConfig';
import { onStorageUserChange, scopedGetItem, scopedRemoveItem, scopedSetItem } from './userStorage';

const TABLE_PREFS_KEY = 'dsh-ccteamtask:table-prefs';

let hydrating = false;
const scopedStateStorage = {
  getItem: (name: string) => scopedGetItem(name),
  setItem: (name: string, value: string) => {
    if (!hydrating) scopedSetItem(name, value);
  },
  removeItem: (name: string) => scopedRemoveItem(name),
};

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
  /** 待办提醒分类配置（内置改名/显隐/排序与自定义筛选分类）。 */
  reminderCategories: ReminderCategory[];
  /** 顶部栏统计与提醒配置；null 表示使用当前语言默认配置。 */
  topBarConfig: TopBarConfig | null;
  setColumnSizing: (sizing: Record<string, number> | ((prev: Record<string, number>) => Record<string, number>)) => void;
  setColumnVisibility: (visibility: Record<string, boolean> | ((prev: Record<string, boolean>) => Record<string, boolean>)) => void;
  setFrozenCount: (count: number) => void;
  setReminderFrozenCount: (count: number) => void;
  setFontSize: (size: number) => void;
  setRowHeight: (height: number) => void;
  setPageZoom: (zoom: number) => void;
  setReminderCategories: (categories: ReminderCategory[]) => void;
  setTopBarConfig: (config: TopBarConfig) => void;
  reset: () => void;
}

type TablePrefsValues = Pick<
  TablePrefsState,
  'columnSizing' | 'columnVisibility' | 'frozenCount' | 'reminderFrozenCount' | 'fontSize' | 'rowHeight' | 'pageZoom' | 'reminderCategories' | 'topBarConfig'
>;

const DEFAULT_PREFS: TablePrefsValues = {
  columnSizing: {},
  columnVisibility: {},
  frozenCount: 3,
  reminderFrozenCount: 3,
  fontSize: 12,
  rowHeight: 40,
  pageZoom: 1,
  reminderCategories: createDefaultReminderCategories(),
  topBarConfig: null,
};

/** 兼容 TanStack 的函数式 Updater。 */
function asUpdater<T>(value: T | ((prev: T) => T), prev: T): T {
  return typeof value === 'function' ? (value as (p: T) => T)(prev) : value;
}

/**
 * 列宽 / 显隐偏好，persist 到宿主 kv（按 userId 隔离），不进两库、不影响导出。
 */
export const useTablePrefs = create<TablePrefsState>()(
  persist(
    set => ({
      ...DEFAULT_PREFS,
      setColumnSizing: columnSizing => set(s => ({ columnSizing: asUpdater(columnSizing, s.columnSizing) })),
      setColumnVisibility: columnVisibility => set(s => ({ columnVisibility: asUpdater(columnVisibility, s.columnVisibility) })),
      setFrozenCount: count => set({ frozenCount: count }),
      setReminderFrozenCount: count => set({ reminderFrozenCount: count }),
      setFontSize: size => set({ fontSize: size }),
      setRowHeight: height => set({ rowHeight: height }),
      setPageZoom: zoom => set({ pageZoom: zoom }),
      setReminderCategories: reminderCategories => set({ reminderCategories }),
      setTopBarConfig: topBarConfig => set({ topBarConfig }),
      reset: () => set({ columnSizing: {}, columnVisibility: {}, fontSize: 12, rowHeight: 40, pageZoom: 1 }),
    }),
    {
      name: TABLE_PREFS_KEY,
      storage: createJSONStorage(() => scopedStateStorage),
      partialize: s => ({
        columnSizing: s.columnSizing,
        columnVisibility: s.columnVisibility,
        frozenCount: s.frozenCount,
        reminderFrozenCount: s.reminderFrozenCount,
        fontSize: s.fontSize,
        rowHeight: s.rowHeight,
        pageZoom: s.pageZoom,
        reminderCategories: s.reminderCategories,
        topBarConfig: s.topBarConfig,
      }),
    },
  ),
);

/** 切换用户时重置为默认偏好，再加载该用户命名空间下保存的偏好。 */
onStorageUserChange(async userId => {
  hydrating = true;
  try {
    useTablePrefs.setState({ ...DEFAULT_PREFS });
    if (userId !== null) await useTablePrefs.persist.rehydrate();
  } finally {
    hydrating = false;
  }
});
