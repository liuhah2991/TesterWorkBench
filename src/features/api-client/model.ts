/** API 调试模块的数据模型与纯函数：请求、变量、cURL、查询串拼装。 */

export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const;
export const BODY_MODES = [
  { key: 'none', label: '无请求体' },
  { key: 'json', label: 'JSON' },
  { key: 'text', label: '纯文本' },
  { key: 'form', label: 'Form 表单' },
] as const;

export type BodyMode = (typeof BODY_MODES)[number]['key'];
export type AuthMode = 'none' | 'bearer' | 'basic';

export interface KeyValue {
  id: string;
  key: string;
  value: string;
  enabled: boolean;
}

export interface ApiAuth {
  mode: AuthMode;
  token: string;
  username: string;
  password: string;
}

export interface ApiRequestSpec {
  id: string;
  collectionId: string | null;
  name: string;
  method: string;
  url: string;
  params: KeyValue[];
  headers: KeyValue[];
  bodyMode: BodyMode;
  body: string;
  bodyPairs: KeyValue[];
  auth: ApiAuth;
  timeoutSec: number;
  updatedAt: number;
}

export interface ApiCollection {
  id: string;
  name: string;
  createdAt: number;
}

export interface ApiVariable extends KeyValue {}

export interface ApiHistoryItem {
  id: string;
  at: number;
  status: number | null;
  elapsedMs: number | null;
  request: ApiRequestSpec;
}

export interface ApiState {
  version: number;
  collections: ApiCollection[];
  requests: ApiRequestSpec[];
  variables: ApiVariable[];
  history: ApiHistoryItem[];
}

export interface BuiltRequest {
  url: string;
  headers: Record<string, string>;
  body?: string;
}

type UnknownRecord = Record<string, unknown>;

const isRecord = (v: unknown): v is UnknownRecord => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, fallback = '') => (typeof v === 'string' ? v : fallback);
const bool = (v: unknown, fallback = true) => (typeof v === 'boolean' ? v : fallback);
const now = () => Date.now();

export function makeId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function newPair(key = '', value = ''): KeyValue {
  return { id: makeId(), key, value, enabled: true };
}

export function newRequest(partial: Partial<ApiRequestSpec> = {}): ApiRequestSpec {
  return {
    id: makeId(),
    collectionId: null,
    name: '',
    method: 'GET',
    url: '',
    params: [],
    headers: [],
    bodyMode: 'none',
    body: '',
    bodyPairs: [],
    auth: { mode: 'none', token: '', username: '', password: '' },
    timeoutSec: 15,
    updatedAt: now(),
    ...partial,
  };
}

export function defaultState(): ApiState {
  return { version: 1, collections: [], requests: [], variables: [], history: [] };
}

export function cloneRequest(request: ApiRequestSpec): ApiRequestSpec {
  return {
    ...request,
    params: request.params.map((p) => ({ ...p })),
    headers: request.headers.map((p) => ({ ...p })),
    bodyPairs: request.bodyPairs.map((p) => ({ ...p })),
    auth: { ...request.auth },
  };
}

function normalizePair(raw: unknown): KeyValue {
  const r = isRecord(raw) ? raw : {};
  return {
    id: str(r.id) || makeId(),
    key: str(r.key),
    value: str(r.value),
    enabled: bool(r.enabled),
  };
}

function normalizeRequest(raw: unknown): ApiRequestSpec {
  const r = isRecord(raw) ? raw : {};
  const authRaw = isRecord(r.auth) ? r.auth : {};
  const authMode = str(authRaw.mode);
  const bodyMode = str(r.bodyMode);
  const method = str(r.method, 'GET').toUpperCase();
  const timeout = Number(r.timeoutSec);
  return {
    id: str(r.id) || makeId(),
    collectionId: r.collectionId == null ? null : str(r.collectionId) || null,
    name: str(r.name),
    method: HTTP_METHODS.includes(method as (typeof HTTP_METHODS)[number]) ? method : 'GET',
    url: str(r.url),
    params: Array.isArray(r.params) ? r.params.map(normalizePair) : [],
    headers: Array.isArray(r.headers) ? r.headers.map(normalizePair) : [],
    bodyMode: BODY_MODES.some((m) => m.key === bodyMode) ? bodyMode as BodyMode : 'none',
    body: str(r.body),
    bodyPairs: Array.isArray(r.bodyPairs) ? r.bodyPairs.map(normalizePair) : [],
    auth: {
      mode: authMode === 'bearer' || authMode === 'basic' ? authMode : 'none',
      token: str(authRaw.token),
      username: str(authRaw.username),
      password: str(authRaw.password),
    },
    timeoutSec: Number.isFinite(timeout) ? Math.min(Math.max(Math.round(timeout), 1), 60) : 15,
    updatedAt: Number(r.updatedAt) || now(),
  };
}

export function normalizeState(raw: unknown): ApiState {
  if (!isRecord(raw)) return defaultState();
  const collections = Array.isArray(raw.collections) ? raw.collections.filter(isRecord).map((c) => ({
    id: str(c.id) || makeId(),
    name: str(c.name, '未命名集合'),
    createdAt: Number(c.createdAt) || now(),
  })) : [];
  const requests = Array.isArray(raw.requests) ? raw.requests.map(normalizeRequest) : [];
  const variables = Array.isArray(raw.variables) ? raw.variables.map(normalizePair) : [];
  const history = Array.isArray(raw.history) ? raw.history.filter(isRecord).slice(0, 40).map((h) => ({
    id: str(h.id) || makeId(),
    at: Number(h.at) || now(),
    status: typeof h.status === 'number' ? h.status : null,
    elapsedMs: typeof h.elapsedMs === 'number' ? h.elapsedMs : null,
    request: normalizeRequest(h.request),
  })) : [];
  return { version: 1, collections, requests, variables, history };
}

/** 环境变量替换：只替换启用的变量，未匹配的 {{name}} 保留便于排查。 */
export function interpolate(text: string, variables: ApiVariable[]): string {
  if (!text) return '';
  const values = new Map(variables.filter((v) => v.enabled && v.key.trim()).map((v) => [v.key.trim(), v.value]));
  return text.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (match, key: string) => {
    const value = values.get(key.trim());
    return value == null ? match : value;
  });
}

export function resolveUrl(request: ApiRequestSpec, variables: ApiVariable[]): string {
  const base = interpolate(request.url.trim(), variables);
  if (!base) return '';
  const params = request.params.filter((p) => p.enabled && p.key.trim());
  if (!params.length) return base;
  try {
    const url = new URL(base);
    for (const p of params) {
      url.searchParams.append(interpolate(p.key.trim(), variables), interpolate(p.value, variables));
    }
    return url.toString();
  } catch {
    const query = params
      .map((p) => `${encodeURIComponent(interpolate(p.key.trim(), variables))}=${encodeURIComponent(interpolate(p.value, variables))}`)
      .join('&');
    return `${base}${base.includes('?') ? '&' : '?'}${query}`;
  }
}

function setHeader(headers: Record<string, string>, key: string, value: string) {
  const existing = Object.keys(headers).find((k) => k.toLowerCase() === key.toLowerCase());
  if (existing) headers[existing] = value;
  else headers[key] = value;
}

function hasHeader(headers: Record<string, string>, key: string): boolean {
  return Object.keys(headers).some((k) => k.toLowerCase() === key.toLowerCase());
}

function utf8Base64(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  bytes.forEach((b) => { binary += String.fromCharCode(b); });
  return btoa(binary);
}

function buildBody(request: ApiRequestSpec, variables: ApiVariable[]): { body?: string; contentType?: string } {
  if (request.bodyMode === 'none' || ['GET', 'HEAD'].includes(request.method)) return {};
  if (request.bodyMode === 'json') {
    return request.body.trim() ? { body: interpolate(request.body, variables), contentType: 'application/json' } : {};
  }
  if (request.bodyMode === 'text') {
    return request.body ? { body: interpolate(request.body, variables) } : {};
  }
  const params = request.bodyPairs.filter((p) => p.enabled && p.key.trim());
  if (!params.length) return {};
  const query = new URLSearchParams();
  for (const p of params) query.append(interpolate(p.key.trim(), variables), interpolate(p.value, variables));
  return { body: query.toString(), contentType: 'application/x-www-form-urlencoded' };
}

export function buildRequest(request: ApiRequestSpec, variables: ApiVariable[]): BuiltRequest {
  const headers: Record<string, string> = {};
  for (const h of request.headers) {
    if (h.enabled && h.key.trim()) setHeader(headers, h.key.trim(), interpolate(h.value, variables));
  }
  if (request.auth.mode === 'bearer') {
    const token = interpolate(request.auth.token, variables).trim();
    if (token) setHeader(headers, 'Authorization', `Bearer ${token}`);
  } else if (request.auth.mode === 'basic') {
    const username = interpolate(request.auth.username, variables);
    const password = interpolate(request.auth.password, variables);
    setHeader(headers, 'Authorization', `Basic ${utf8Base64(`${username}:${password}`)}`);
  }
  const builtBody = buildBody(request, variables);
  if (builtBody.contentType && !hasHeader(headers, 'content-type')) setHeader(headers, 'Content-Type', builtBody.contentType);
  return { url: resolveUrl(request, variables), headers, body: builtBody.body };
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function buildCurl(request: ApiRequestSpec, variables: ApiVariable[]): string {
  const built = buildRequest(request, variables);
  const parts = [`curl -X ${request.method}`, shellQuote(built.url || request.url)];
  for (const [key, value] of Object.entries(built.headers)) parts.push(`-H ${shellQuote(`${key}: ${value}`)}`);
  if (built.body) parts.push(`--data-raw ${shellQuote(built.body)}`);
  return parts.join(' \\\n  ');
}

function tokenizeCurl(input: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote = '';
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (quote) {
      if (char === quote) quote = '';
      else if (char === '\\' && quote === '"' && i + 1 < input.length) current += input[++i];
      else current += char;
      continue;
    }
    if (char === '"' || char === "'") { quote = char; continue; }
    if (char === '\\' && i + 1 < input.length) { current += input[++i]; continue; }
    if (/\s/.test(char)) {
      if (current) { tokens.push(current); current = ''; }
      continue;
    }
    current += char;
  }
  if (current) tokens.push(current);
  return tokens;
}

function deriveName(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname === '/' ? parsed.hostname : parsed.pathname}`.slice(0, 48) || 'cURL 导入';
  } catch {
    return 'cURL 导入';
  }
}

export type CurlParseResult = { ok: true; request: ApiRequestSpec } | { ok: false; error: string };

/** 解析常见的 curl 命令，支持 -X/-H/-d/--data-raw/--url/-u 与引号。 */
export function parseCurl(input: string): CurlParseResult {
  const tokens = tokenizeCurl(input.trim());
  if (!tokens.length || tokens[0].toLowerCase() !== 'curl') {
    return { ok: false, error: '请粘贴以 curl 开头的命令' };
  }
  let method = 'GET';
  let url = '';
  const headers: KeyValue[] = [];
  const dataParts: string[] = [];
  let bearer = '';

  const next = (i: number) => tokens[i + 1] || '';
  for (let i = 1; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token === '-X' || token === '--request') { method = next(i).toUpperCase(); i += 1; continue; }
    if (token.startsWith('-X') && token.length > 2) { method = token.slice(2).toUpperCase(); continue; }
    if (token === '-H' || token === '--header') {
      const raw = next(i);
      const idx = raw.indexOf(':');
      if (idx > 0) {
        const key = raw.slice(0, idx).trim();
        const value = raw.slice(idx + 1).trim();
        if (key.toLowerCase() === 'authorization' && /^bearer\s+/i.test(value)) bearer = value.replace(/^bearer\s+/i, '');
        else headers.push(newPair(key, value));
      }
      i += 1;
      continue;
    }
    if (token.startsWith('-H') && token.length > 2) {
      const raw = token.slice(2);
      const idx = raw.indexOf(':');
      if (idx > 0) headers.push(newPair(raw.slice(0, idx).trim(), raw.slice(idx + 1).trim()));
      continue;
    }
    if (['-d', '--data', '--data-raw', '--data-binary', '--data-urlencode'].includes(token)) {
      dataParts.push(next(i));
      i += 1;
      continue;
    }
    if (token === '-u' || token === '--user') {
      const raw = next(i);
      const idx = raw.indexOf(':');
      headers.push(newPair('Authorization', `Basic ${utf8Base64(idx >= 0 ? raw : `${raw}:`)}`));
      i += 1;
      continue;
    }
    if (token === '--url') { url = next(i); i += 1; continue; }
    if (token.startsWith('http://') || token.startsWith('https://')) { url = token; continue; }
    if (token.startsWith('-')) continue;
    if (!url) url = token;
  }

  if (!url) return { ok: false, error: '没有找到请求 URL' };
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  if (!HTTP_METHODS.includes(method as (typeof HTTP_METHODS)[number])) method = 'GET';
  if (dataParts.length && method === 'GET') method = 'POST';

  const request = newRequest({ url, method, name: deriveName(url), headers });
  if (bearer) request.auth = { mode: 'bearer', token: bearer, username: '', password: '' };
  const body = dataParts.join('&');
  if (body) {
    const contentType = headers.find((h) => h.key.toLowerCase() === 'content-type')?.value.toLowerCase() || '';
    if (contentType.includes('application/x-www-form-urlencoded')) {
      request.bodyMode = 'form';
      request.bodyPairs = [...new URLSearchParams(body).entries()].map(([key, value]) => newPair(key, value));
    } else {
      const looksJson = contentType.includes('json') || /^\s*[{\[]/.test(body);
      request.bodyMode = looksJson ? 'json' : 'text';
      request.body = body;
    }
  }
  return { ok: true, request };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function prettyBody(body: string, contentType = ''): string {
  const trimmed = body.trim();
  if (!trimmed || !(contentType.includes('json') || /^[{\[]/.test(trimmed))) return body;
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2);
  } catch {
    return body;
  }
}
