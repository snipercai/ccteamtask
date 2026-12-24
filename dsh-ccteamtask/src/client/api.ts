import { getAuth, handleUnauthorized, normalizeBaseUrl } from './auth/tokenStore';
import type { components } from './api-types';

/** 共享请求类型来自 openapi-typescript 生成的 api-types.ts（不手写共享 TS 类型）。 */
export type ApiSchemas = components['schemas'];

export class ApiRequestError extends Error {
  status: number;
  code: string;
  payload: any;

  constructor(status: number, code: string, message: string, payload?: any) {
    super(message);
    this.status = status;
    this.code = code;
    this.payload = payload;
  }
}

interface RequestOptions {
  body?: unknown;
  formData?: FormData;
  query?: Record<string, string | number | boolean | undefined>;
}

function buildUrl(baseUrl: string, path: string, query?: RequestOptions['query']): string {
  let url = normalizeBaseUrl(baseUrl) + path;
  if (query) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) params.set(key, String(value));
    }
    const qs = params.toString();
    if (qs) url += `?${qs}`;
  }
  return url;
}

async function parseBody(resp: Response): Promise<any> {
  const text = await resp.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** 登录校验：用显式 baseUrl + token 调用 GET /me（不读取持久化存储中的旧 Token）。 */
export async function verifyLogin(
  baseUrl: string,
  token: string,
): Promise<{ id: number; name: string; role: string }> {
  let resp: Response;
  try {
    resp = await fetch(buildUrl(baseUrl, '/api/v1/me'), {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      credentials: 'omit',
    });
  } catch {
    throw new ApiRequestError(
      0,
      'network_error',
      '无法连接服务：请确认后端已启动、服务地址正确，且后端 CORS_ORIGINS 已包含当前页面来源（可在浏览器控制台执行 location.origin 查看）',
    );
  }
  const data = await parseBody(resp);
  if (!resp.ok) {
    const code = data?.error?.code ?? 'http_error';
    const message = resp.status === 401 ? 'Token 无效或已失效' : (data?.error?.message ?? '登录失败');
    throw new ApiRequestError(resp.status, code, message, data);
  }
  return data;
}

async function request<T = any>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
  const auth = getAuth();
  if (!auth) throw new ApiRequestError(401, 'unauthorized', '未登录');
  const headers: Record<string, string> = { Authorization: `Bearer ${auth.token}` };
  if (options.formData === undefined && options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  let resp: Response;
  try {
    resp = await fetch(buildUrl(auth.baseUrl, path, options.query), {
      method,
      headers,
      body:
        options.formData !== undefined
          ? options.formData
          : options.body !== undefined
            ? JSON.stringify(options.body)
            : undefined,
      credentials: 'omit',
    });
  } catch {
    throw new ApiRequestError(
      0,
      'network_error',
      '服务不可用：请确认后端已启动，且后端 CORS_ORIGINS 已包含当前页面来源',
    );
  }
  const data = await parseBody(resp);
  if (resp.status === 401) {
    handleUnauthorized();
    throw new ApiRequestError(401, 'unauthorized', '登录已失效，请重新登录', data);
  }
  if (!resp.ok) {
    const code = data?.error?.code ?? 'http_error';
    const message = data?.error?.message ?? '请求失败';
    throw new ApiRequestError(resp.status, code, message, data);
  }
  return data as T;
}

export const api = {
  get: <T = any>(path: string, query?: RequestOptions['query']) => request<T>('GET', path, { query }),
  post: <T = any>(path: string, body?: unknown) => request<T>('POST', path, { body }),
  upload: <T = any>(path: string, file: File) => {
    const form = new FormData();
    form.append('file', file, file.name);
    return request<T>('POST', path, { formData: form });
  },
  patch: <T = any>(path: string, body?: unknown) => request<T>('PATCH', path, { body }),
  delete: <T = any>(path: string, body?: unknown) => request<T>('DELETE', path, { body }),
};
