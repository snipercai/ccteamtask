import zh from './locales/zh.json';
import en from './locales/en.json';

export const I18N_NS = 'task-ledger';

type Translate = (key: string, params?: Record<string, string | number>) => string;

const zhDict: Record<string, string> = zh;
const enDict: Record<string, string> = en;

/** 模块级 t，初始为中文兜底；语言切换后在 installI18n 中重绑定。 */
let t: Translate = (key, params) => interpolate(zhDict[key] ?? key, params);

function interpolate(template: string, params?: Record<string, string | number>): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (_, k: string) => (k in params ? String(params[k]) : `{${k}}`));
}

/** 调用当前语言绑定；键缺失回落中文兜底，不显示键名。 */
export function tr(key: string, params?: Record<string, string | number>): string {
  const resolved = t(key) as string;
  if (resolved === key && zhDict[key] !== undefined) return interpolate(zhDict[key], params);
  return interpolate(resolved, params);
}

/**
 * 注册 zh/en 词典并绑定模块级 t。locale 走动态 inject，老宿主无 locale 服务时
 * 面板仍能挂载，文案保持中文兜底。
 */
export function installI18n(ctx: any): void {
  ctx.inject(['locale'], (i18nCtx: any) => {
    const disposeZh = i18nCtx.locale.register(I18N_NS, 'zh', zhDict);
    const disposeEn = i18nCtx.locale.register(I18N_NS, 'en', enDict);
    const bound = i18nCtx.locale.bind(I18N_NS);
    t = (key, params) => {
      const value = bound(key) as string;
      const base = value === key && zhDict[key] !== undefined ? zhDict[key] : value;
      return interpolate(base, params);
    };
    return () => {
      disposeEn();
      disposeZh();
      t = (key, params) => interpolate(zhDict[key] ?? key, params);
    };
  });
}

export type { Translate };
