export const SYSTEM_ADMIN_DISPLAY_NAME = '系统管理员';

/** 界面展示用户名：系统管理员统一显示为“系统管理员”。 */
export function displayUserName(name: string | null | undefined, role?: string | null): string {
  if (role === 'system_admin') return SYSTEM_ADMIN_DISPLAY_NAME;
  return name || '—';
}
