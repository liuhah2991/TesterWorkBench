/**
 * HTTP 请求测试：唯一需要服务端代理的工具能力。
 * 对齐参考项目 supplement_views.py 的 SSRF 规则，并增加逐跳重定向校验、
 * 超时、响应体大小限制与请求头白名单。
 */
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

const MAX_BYTES_LIMIT = 8 * 1024 * 1024;
const ALLOWED_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
const BLOCKED_HEADERS = new Set([
  'host', 'content-length', 'connection', 'transfer-encoding', 'upgrade',
  'proxy-authorization', 'proxy-connection', 'accept-encoding', 'cookie',
]);

function blockedIPv4(ip) {
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b, c] = p;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;      // 本机 / 私有 / 组播 / 保留
  if (a === 100 && b >= 64 && b <= 127) return true;                   // CGNAT
  if (a === 169 && b === 254) return true;                             // 链路本地
  if (a === 172 && b >= 16 && b <= 31) return true;                    // 私有
  if (a === 192 && b === 168) return true;                             // 私有
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;       // IETF 保留
  if (a === 198 && (b === 18 || b === 19)) return true;                 // 基准测试保留
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a === 169 && b === 254) return true;
  return false;
}

function blockedIP(ip) {
  const version = isIP(ip);
  if (version === 4) return blockedIPv4(ip);
  if (version !== 6) return true;
  const s = ip.toLowerCase().split('%')[0];
  if (s === '::' || s === '::1') return true;
  if (/^f[cd]/.test(s)) return true;                                    // fc00::/7 唯一本地
  if (/^fe[89ab]/.test(s)) return true;                                 // fe80::/10 链路本地
  if (/^ff/.test(s)) return true;                                       // 组播
  const mapped = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return blockedIPv4(mapped[1]);
  return false;
}

async function assertPublicHost(hostname) {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.internal') || h.endsWith('.local')) {
    throw new Error('禁止访问本机/内网主机名');
  }
  const addresses = isIP(h)
    ? [{ address: h }]
    : await lookup(h, { all: true, verbatim: true }).catch(() => { throw new Error('域名解析失败'); });
  if (!addresses.length) throw new Error('域名解析失败');
  for (const { address } of addresses) {
    if (blockedIP(address)) throw new Error(`禁止访问内网/本机/保留地址（${address}）`);
  }
}

function safeHeaders(input) {
  const out = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  for (const [k, v] of Object.entries(input)) {
    if (BLOCKED_HEADERS.has(k.toLowerCase())) continue;
    if (typeof v !== 'string' && typeof v !== 'number') continue;
    out[k] = String(v);
  }
  return out;
}

async function readLimited(response, maxBytes) {
  const reader = response.body?.getReader();
  const chunks = [];
  let size = 0;
  let truncated = false;
  if (!reader) return { text: '', truncated };
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.length > maxBytes) {
      chunks.push(value.subarray(0, maxBytes - size));
      truncated = true;
      break;
    }
    chunks.push(value);
    size += value.length;
  }
  return { text: Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8'), truncated };
}

export async function proxyRequest(payload = {}) {
  const rawUrl = String(payload.url || '').trim();
  const method = String(payload.method || 'GET').toUpperCase();
  if (!/^https?:\/\//i.test(rawUrl)) throw new Error('仅允许 http/https URL');
  if (!ALLOWED_METHODS.has(method)) throw new Error(`不支持的请求方法：${method}`);
  const timeoutMs = Math.min(Math.max(Number(payload.timeout) || 15000, 1000), 60000);
  const maxBytes = Math.min(Math.max(Number(payload.maxBytes) || 2 * 1024 * 1024, 1024), MAX_BYTES_LIMIT);
  const headers = safeHeaders(payload.headers);

  let body;
  if (payload.body != null && payload.body !== '' && !['GET', 'HEAD'].includes(method)) {
    body = typeof payload.body === 'string' ? payload.body : JSON.stringify(payload.body);
  }

  let target = new URL(rawUrl);
  const started = Date.now();
  let response;
  for (let hop = 0; hop < 4; hop += 1) {
    await assertPublicHost(target.hostname);
    response = await fetch(target.toString(), {
      method,
      headers,
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    }).catch((err) => { throw new Error(`请求失败：${err.message}`); });
    if (response.status >= 300 && response.status < 400 && response.headers.get('location')) {
      if (hop === 3) throw new Error('重定向次数超过上限（3）');
      target = new URL(response.headers.get('location'), target);
      if (!/^https?:$/.test(target.protocol)) throw new Error('重定向协议不合法');
      continue;
    }
    break;
  }

  const { text, truncated } = await readLimited(response, maxBytes);
  return {
    status: response.status,
    statusText: response.statusText,
    headers: Object.fromEntries(response.headers.entries()),
    body: text,
    elapsedMs: Date.now() - started,
    truncated,
    finalUrl: target.toString(),
  };
}
