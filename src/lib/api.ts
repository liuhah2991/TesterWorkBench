/** 轻量 fetch 封装：统一响应 { success, data?, error? }。 */
export class ApiError extends Error {}

export function qs(params: Record<string, string | number | boolean | null | undefined> = {}): string {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') s.set(k, String(v));
  }
  const str = s.toString();
  return str ? `?${str}` : '';
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    });
  } catch (err) {
    throw new ApiError(`无法连接本地服务：${err instanceof Error ? err.message : String(err)}`);
  }
  let json: { success?: boolean; data?: T; error?: string };
  try {
    json = await response.json();
  } catch {
    throw new ApiError(`服务返回了非 JSON 内容（HTTP ${response.status}）`);
  }
  if (!response.ok || json.success === false) {
    throw new ApiError(json.error || `请求失败（HTTP ${response.status}）`);
  }
  return json.data as T;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, data?: unknown) => request<T>(path, { method: 'POST', body: JSON.stringify(data ?? {}) }),
  put: <T>(path: string, data?: unknown) => request<T>(path, { method: 'PUT', body: JSON.stringify(data ?? {}) }),
  del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
};
