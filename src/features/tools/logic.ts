/**
 * 26 个在线工具的计算逻辑（25 个纯浏览器端，零网络请求）。
 * 例外：http-tester 走 /api/http-proxy，serial 走浏览器 Web Serial，二者表单在 SpecialTools.tsx。
 * 次要决策：MD5 用内置轻量纯 JS 实现；SHA 系列用 Web Crypto；
 * AES 对齐参考项目 views.py 的 AES-256-CBC（IV 前置 + Base64 + PKCS#7）。
 */
export type ToolOptions = Record<string, string | number | boolean>;
export interface ToolResult { text: string; meta?: Record<string, string> }

const S = (v: unknown, fallback = '') => (v === undefined || v === null ? fallback : String(v));
const N = (v: unknown, fallback = 0) => { const n = Number(v); return Number.isFinite(n) ? n : fallback; };
const B = (v: unknown) => v === true || v === 'true' || v === 1;
const clamp = (n: number, min: number, max: number) => Math.min(Math.max(Math.floor(n), min), max);
const encoder = new TextEncoder();

// ── Base64（UTF-8 安全） ───────────────────────────────────
export function bytesToBase64(bytes: Uint8Array, urlSafe = false): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  let out = btoa(binary);
  if (urlSafe) out = out.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return out;
}
export function base64ToBytes(input: string, urlSafe = false): Uint8Array {
  let s = input.trim().replace(/\s/g, '');
  if (urlSafe) s = s.replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s)) throw new Error('输入不是合法 Base64 字符串');
  s = s.padEnd(Math.ceil(s.length / 4) * 4, '=');
  const binary = atob(s);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}
function decodeUtf8(bytes: Uint8Array): string {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { throw new Error('解码结果不是合法 UTF-8 文本（可能是二进制内容）'); }
}

// ── JSON ───────────────────────────────────────────────────
function parseJsonLoose(input: string): unknown {
  const text = input.trim();
  try { return JSON.parse(text); }
  catch {
    // 兼容被引号包裹的 JSON 字符串：先反转义一次再解析
    try {
      const inner = JSON.parse(text);
      if (typeof inner === 'string') return JSON.parse(inner);
    } catch { /* 继续抛出原始错误 */ }
    throw new Error('JSON 格式不合法，请检查引号、逗号与尾随逗号');
  }
}
function describeJson(value: unknown, indent = 0): string {
  const pad = '  '.repeat(indent);
  if (Array.isArray(value)) return `数组（${value.length} 项）\n${value.slice(0, 5).map((v, i) => `${pad}  [${i}] ${describeJson(v, indent + 1).split('\n')[0]}`).join('\n')}`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    return `对象（${entries.length} 个键）\n${entries.slice(0, 12).map(([k, v]) => `${pad}  ${k}: ${describeJson(v, indent + 1).split('\n')[0]}`).join('\n')}`;
  }
  if (value === null) return 'null';
  return `${typeof value}（${String(value)}）`;
}

// ── XML ────────────────────────────────────────────────────
function xmlTokens(xml: string): string[] {
  return xml.match(/<!--[\s\S]*?-->|<\?[^>]*\?>|<![^>]*>|<[^>]*>|[^<]+/g)?.map((t) => t.trim()).filter(Boolean) || [];
}
function formatXml(xml: string, indentSize: number): string {
  const out: string[] = [];
  let level = 0;
  for (const token of xmlTokens(xml)) {
    if (/^<\//.test(token)) level = Math.max(0, level - 1);
    out.push(`${' '.repeat(level * indentSize)}${token}`);
    const isOpen = /^<[A-Za-z_][^>]*>$/.test(token) && !/^<\//.test(token) && !/\/>$/.test(token);
    if (isOpen) level += 1;
  }
  if (!out.length) throw new Error('未识别到 XML 内容');
  return out.join('\n');
}

// ── CSV ────────────────────────────────────────────────────
export function parseCsv(text: string, delimiter = ','): string[][] {
  const d = delimiter === '\\t' || delimiter === '\t' ? '\t' : (delimiter || ',')[0];
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 1; } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === d) { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.length > 1 || r[0] !== '');
}
function csvTable(rows: string[][], hasHeader: boolean): string {
  if (!rows.length) return '（无数据）';
  const cols = Math.max(...rows.map((r) => r.length));
  const widths = Array.from({ length: cols }, (_, i) => Math.max(1, ...rows.map((r) => Array.from(r[i] || '').length)));
  const line = (r: string[]) => widths.map((w, i) => (r[i] || '').padEnd(w, ' ')).join(' | ');
  const divider = widths.map((w) => '-'.repeat(w)).join('-+-');
  const body = rows.map(line);
  return hasHeader ? [body[0], divider, ...body.slice(1)].join('\n') : body.join('\n');
}

// ── Unicode ────────────────────────────────────────────────
function unicodeEncode(input: string, asciiOnly: boolean): string {
  return Array.from(input).map((ch) => {
    const cp = ch.codePointAt(0) || 0;
    if (asciiOnly && cp < 128) return ch;
    if (cp > 0xFFFF) {
      const v = cp - 0x10000;
      const hi = 0xD800 + (v >> 10), lo = 0xDC00 + (v & 0x3FF);
      return `\\u${hi.toString(16).padStart(4, '0')}\\u${lo.toString(16).padStart(4, '0')}`;
    }
    return `\\u${cp.toString(16).padStart(4, '0')}`;
  }).join('');
}
function unicodeDecode(input: string): string {
  return input.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}

// ── 时间戳 ────────────────────────────────────────────────
const pad2 = (n: number) => String(n).padStart(2, '0');
function localDateTime(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

// ── 时间格式化（二期继续实现的 4 个工具之一） ─────────────
function parseTimeInput(raw: string): Date {
  const text = raw.trim();
  if (!text || /^now$/i.test(text)) return new Date();
  if (/^\d{10,16}$/.test(text)) {
    const n = Number(text);
    const ms = text.length <= 10 ? n * 1000 : n;
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) throw new Error('时间戳超出有效范围');
    return d;
  }
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(text)
    ? `${text}T00:00:00`
    : text.replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}(?::\d{2})?)/, '$1T$2');
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) throw new Error('无法解析时间，请使用 10/13 位时间戳、YYYY-MM-DD HH:mm:ss 或 ISO 格式');
  return d;
}

function zonedParts(d: Date, tz: string) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: tz === 'local' ? undefined : tz,
    hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const part = (type: string) => Number(fmt.formatToParts(d).find((p) => p.type === type)?.value || 0);
  return {
    year: part('year'), month: part('month'), day: part('day'),
    hour: part('hour'), minute: part('minute'), second: part('second'),
  };
}

function zoneOffset(d: Date, tz: string): number {
  if (tz === 'UTC') return 0;
  if (tz === 'local') return -d.getTimezoneOffset();
  const p = zonedParts(d, tz);
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - d.getTime()) / 60000);
}
function offsetLabel(minutes: number): string {
  const sign = minutes >= 0 ? '+' : '-';
  const abs = Math.abs(minutes);
  return `${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;
}

function formatTimePattern(d: Date, pattern: string, tz: string): string {
  const p = zonedParts(d, tz);
  const weekday = new Intl.DateTimeFormat('zh-CN', {
    timeZone: tz === 'local' ? undefined : tz, weekday: 'long',
  }).format(d);
  const map: Record<string, string> = {
    yyyy: String(p.year), yy: pad2(p.year % 100),
    MM: pad2(p.month), M: String(p.month),
    dd: pad2(p.day), d: String(p.day),
    HH: pad2(p.hour), H: String(p.hour),
    mm: pad2(p.minute), m: String(p.minute),
    ss: pad2(p.second), s: String(p.second),
    SSS: String(d.getMilliseconds()).padStart(3, '0'),
    E: weekday,
    a: p.hour < 12 ? 'AM' : 'PM',
    Z: offsetLabel(zoneOffset(d, tz)),
  };
  return pattern.replace(/yyyy|yy|MM|M|dd|d|HH|H|mm|m|ss|s|SSS|E|a|Z/g, (token) => map[token] ?? token);
}

// ── JSONPath 查询（支持常用子集，不执行脚本） ───────────────
type JsonPathStep =
  | { type: 'prop'; key: string }
  | { type: 'index'; index: number }
  | { type: 'wildcard' }
  | { type: 'recursiveProp'; key: string }
  | { type: 'recursiveAll' }
  | { type: 'slice'; start?: number; end?: number; step: number }
  | { type: 'union'; selectors: ({ kind: 'key'; key: string } | { kind: 'index'; index: number })[] };

const JP_KEY = /^[A-Za-z_$][\w$]*$/;
function jpChildPath(base: string, key: string): string {
  return JP_KEY.test(key) ? `${base}.${key}` : `${base}[${JSON.stringify(key)}]`;
}
function jpUnquote(content: string): string {
  const quote = content[0];
  if ((quote !== '"' && quote !== "'") || content[content.length - 1] !== quote) throw new Error('JSONPath 中的键名引号未闭合');
  if (quote === '"') return JSON.parse(content) as string;
  return content.slice(1, -1).replace(/\\'/g, "'").replace(/\\\\/g, '\\');
}
function jpNumber(content: string): number {
  if (!/^-?\d+$/.test(content)) throw new Error(`JSONPath 下标不合法：${content}`);
  return Number(content);
}
function parseJsonPath(path: string): JsonPathStep[] {
  const src = path.trim();
  if (!src) throw new Error('请输入 JSONPath 表达式');
  if (src[0] !== '$') throw new Error('JSONPath 应以 $ 开头，如 $.data.items[0].name');
  const steps: JsonPathStep[] = [];
  let i = 1;
  while (i < src.length) {
    if (src[i] === '.') {
      if (src[i + 1] === '.') {
        i += 2;
        if (src[i] === '*') { steps.push({ type: 'recursiveAll' }); i += 1; continue; }
        let j = i;
        while (j < src.length && src[j] !== '.' && src[j] !== '[') j += 1;
        const key = src.slice(i, j).trim();
        if (!key) throw new Error('递归下沉 .. 后缺少属性名');
        steps.push({ type: 'recursiveProp', key }); i = j;
        continue;
      }
      i += 1;
      if (src[i] === '*') { steps.push({ type: 'wildcard' }); i += 1; continue; }
      let j = i;
      while (j < src.length && src[j] !== '.' && src[j] !== '[') j += 1;
      const key = src.slice(i, j).trim();
      if (!key) throw new Error('属性访问 . 后缺少属性名');
      steps.push({ type: 'prop', key }); i = j;
      continue;
    }
    if (src[i] === '[') {
      let j = i + 1;
      let quote = '';
      while (j < src.length) {
        const c = src[j];
        if (quote) {
          if (c === '\\') j += 1;
          else if (c === quote) quote = '';
        } else if (c === '"' || c === "'") quote = c;
        else if (c === ']') break;
        j += 1;
      }
      if (j >= src.length) throw new Error('JSONPath 中的 [ 未闭合');
      const content = src.slice(i + 1, j).trim();
      if (!content) throw new Error('JSONPath 中的 [] 不能为空');
      if (content.startsWith('?')) throw new Error('当前版本暂不支持过滤表达式 [?(...)]，请先用数组工具过滤或使用属性 / 下标查询');
      if (content === '*') { steps.push({ type: 'wildcard' }); i = j + 1; continue; }
      if (content.startsWith('"') || content.startsWith("'")) { steps.push({ type: 'prop', key: jpUnquote(content) }); i = j + 1; continue; }
      if (content.includes(':')) {
        const [a, b, c] = content.split(':').map((s) => s.trim());
        if (a && !/^-?\d+$/.test(a)) throw new Error(`切片起点不合法：${a}`);
        if (b && !/^-?\d+$/.test(b)) throw new Error(`切片终点不合法：${b}`);
        const step = c ? jpNumber(c) : 1;
        if (step <= 0) throw new Error('切片步长需为正整数');
        steps.push({ type: 'slice', start: a ? Number(a) : undefined, end: b ? Number(b) : undefined, step });
        i = j + 1; continue;
      }
      if (content.includes(',')) {
        const selectors = content.split(',').map((s) => s.trim()).filter(Boolean).map((s) => (
          s.startsWith('"') || s.startsWith("'") ? { kind: 'key' as const, key: jpUnquote(s) } : { kind: 'index' as const, index: jpNumber(s) }
        ));
        steps.push({ type: 'union', selectors }); i = j + 1; continue;
      }
      steps.push({ type: 'index', index: jpNumber(content) });
      i = j + 1;
      continue;
    }
    throw new Error(`JSONPath 在第 ${i + 1} 个字符处无法解析：${src[i]}`);
  }
  return steps;
}

interface JpNode { value: unknown; path: string }
function jpWalk(node: JpNode, key: string | undefined, out: JpNode[]): void {
  if (Array.isArray(node.value)) {
    node.value.forEach((v, i) => {
      const child = { value: v, path: `${node.path}[${i}]` };
      if (key === undefined) out.push(child);
      if (v && typeof v === 'object') jpWalk(child, key, out);
    });
  } else if (node.value && typeof node.value === 'object') {
    for (const [k, v] of Object.entries(node.value as Record<string, unknown>)) {
      const child = { value: v, path: jpChildPath(node.path, k) };
      if (key === undefined || key === k) out.push(child);
      if (v && typeof v === 'object') jpWalk(child, key, out);
    }
  }
}
function jsonPathEvaluate(root: unknown, steps: JsonPathStep[]): JpNode[] {
  let nodes: JpNode[] = [{ value: root, path: '$' }];
  const guard = (list: JpNode[]) => { if (list.length > 5000) throw new Error('匹配结果超过 5000 项，请缩小查询范围'); return list; };
  for (const step of steps) {
    const next: JpNode[] = [];
    for (const node of nodes) {
      const v = node.value;
      if (step.type === 'prop') {
        if (v && typeof v === 'object' && !Array.isArray(v) && Object.prototype.hasOwnProperty.call(v, step.key)) {
          next.push({ value: (v as Record<string, unknown>)[step.key], path: jpChildPath(node.path, step.key) });
        }
      } else if (step.type === 'index') {
        if (Array.isArray(v)) {
          const idx = step.index < 0 ? v.length + step.index : step.index;
          if (idx >= 0 && idx < v.length) next.push({ value: v[idx], path: `${node.path}[${idx}]` });
        }
      } else if (step.type === 'wildcard') {
        if (Array.isArray(v)) v.forEach((child, idx) => next.push({ value: child, path: `${node.path}[${idx}]` }));
        else if (v && typeof v === 'object') {
          for (const [k, child] of Object.entries(v as Record<string, unknown>)) next.push({ value: child, path: jpChildPath(node.path, k) });
        }
      } else if (step.type === 'recursiveProp') {
        jpWalk(node, step.key, next);
      } else if (step.type === 'recursiveAll') {
        jpWalk(node, undefined, next);
      } else if (step.type === 'slice') {
        if (Array.isArray(v)) {
          const len = v.length;
          let start = step.start === undefined ? 0 : (step.start < 0 ? len + step.start : step.start);
          let end = step.end === undefined ? len : (step.end < 0 ? len + step.end : step.end);
          start = Math.max(0, Math.min(len, start));
          end = Math.max(0, Math.min(len, end));
          for (let idx = start; idx < end; idx += step.step) next.push({ value: v[idx], path: `${node.path}[${idx}]` });
        }
      } else if (step.type === 'union') {
        for (const sel of step.selectors) {
          if (sel.kind === 'key') {
            if (v && typeof v === 'object' && !Array.isArray(v) && Object.prototype.hasOwnProperty.call(v, sel.key)) {
              next.push({ value: (v as Record<string, unknown>)[sel.key], path: jpChildPath(node.path, sel.key) });
            }
          } else if (Array.isArray(v)) {
            const idx = sel.index < 0 ? v.length + sel.index : sel.index;
            if (idx >= 0 && idx < v.length) next.push({ value: v[idx], path: `${node.path}[${idx}]` });
          }
        }
      }
      guard(next);
    }
    nodes = next;
    if (!nodes.length) break;
  }
  return nodes;
}

// ── JSON 数组处理 ──────────────────────────────────────────
function fieldValue(item: unknown, field: string): unknown {
  if (!field) return item;
  let cur: unknown = item;
  for (const part of field.split('.')) {
    if (!cur || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}
function stableKey(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableKey).join(',')}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj).sort().map((k) => `${JSON.stringify(k)}:${stableKey(obj[k])}`).join(',')}}`;
}
function compareJsonValues(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  if (typeof a === 'number' && typeof b === 'string' && b.trim() !== '' && Number.isFinite(Number(b))) return a - Number(b);
  if (typeof b === 'number' && typeof a === 'string' && a.trim() !== '' && Number.isFinite(Number(a))) return Number(a) - b;
  return String(a).localeCompare(String(b), 'zh-CN');
}
function primitiveValue(raw: string): unknown {
  const s = raw.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) return s.slice(1, -1);
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (s === 'null') return null;
  return s;
}

// ── CSV / JSON 双向转换 ───────────────────────────────────
function csvDelimiter(value: unknown): string {
  const raw = S(value, ',');
  if (raw === '\\t' || raw === '\t' || raw.toLowerCase() === 'tab') return '\t';
  return raw[0] || ',';
}
function csvEscape(value: unknown, delimiter: string): string {
  const text = value === null || value === undefined ? '' : (typeof value === 'object' ? JSON.stringify(value) : String(value));
  return text.includes('"') || text.includes('\n') || text.includes('\r') || text.includes(delimiter)
    ? `"${text.replace(/"/g, '""')}"` : text;
}

// ── MD5（轻量纯 JS 实现，仅用于测试数据校验） ──────────────
const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];
const MD5_K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0);
export function md5(input: string): string {
  const bytes = encoder.encode(input);
  const bitLen = bytes.length * 8;
  const buffer = new Uint8Array((((bytes.length + 8) >> 6) + 1) * 64);
  buffer.set(bytes);
  buffer[bytes.length] = 0x80;
  const view = new DataView(buffer.buffer);
  view.setUint32(buffer.length - 8, bitLen >>> 0, true);
  view.setUint32(buffer.length - 4, Math.floor(bitLen / 4294967296), true);
  let a0 = 0x67452301, b0 = 0xEFCDAB89, c0 = 0x98BADCFE, d0 = 0x10325476;
  for (let off = 0; off < buffer.length; off += 64) {
    const m = new Uint32Array(16);
    for (let i = 0; i < 16; i += 1) m[i] = view.getUint32(off + i * 4, true);
    let a = a0, b = b0, c = c0, d = d0;
    for (let i = 0; i < 64; i += 1) {
      let f: number, g: number;
      if (i < 16) { f = (b & c) | (~b & d); g = i; }
      else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; }
      else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) % 16; }
      else { f = c ^ (b | ~d); g = (7 * i) % 16; }
      const sum = (a + f + MD5_K[i] + m[g]) >>> 0;
      const rotated = ((sum << MD5_S[i]) | (sum >>> (32 - MD5_S[i]))) >>> 0;
      const tmp = d;
      d = c;
      c = b;
      b = (b + rotated) >>> 0;
      a = tmp;
    }
    a0 = (a0 + a) >>> 0; b0 = (b0 + b) >>> 0; c0 = (c0 + c) >>> 0; d0 = (d0 + d) >>> 0;
  }
  const hex = (n: number) => Array.from({ length: 4 }, (_, i) => ((n >>> (i * 8)) & 0xFF).toString(16).padStart(2, '0')).join('');
  return hex(a0) + hex(b0) + hex(c0) + hex(d0);
}
async function shaHex(input: string, algo: string): Promise<string> {
  const digest = await crypto.subtle.digest(algo, encoder.encode(input));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

// ── AES-256-CBC（IV 前置 + Base64，PKCS#7） ────────────────
async function aesKey(key: string): Promise<CryptoKey> {
  // 参考项目：key.encode('utf-8')[:32].ljust(32, b'\0')，key 为空时用 '0'*32
  const raw = new Uint8Array(32);
  raw.set(encoder.encode(key || '0'.repeat(32)).slice(0, 32));
  return crypto.subtle.importKey('raw', raw, { name: 'AES-CBC' }, false, ['encrypt', 'decrypt']);
}

// ── JWT ────────────────────────────────────────────────────
function b64urlDecode(part: string): string {
  const s = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
  return decodeUtf8(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));
}

// ── 随机数据 ──────────────────────────────────────────────
const SURNAMES = '赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许何吕施张孔曹严华金魏陶姜戚谢邹喻柏水窦章云苏潘葛奚范彭郎鲁韦昌马苗凤花方俞任袁柳';
const GIVEN = '伟芳娜秀英敏静丽强磊军洋勇艳杰娟涛明超秀霞平刚桂英文辉力俊峰建华建国志强晓东春雨文博思远嘉怡子涵梓萱浩然';
const DOMAINS = ['example.com', 'test.local', 'qa.example.org', 'mail.test.cn'];
const CITY_PREFIX = ['深圳', '成都', '北京', '上海', '广州', '杭州', '武汉', '西安'];
const INDUSTRY = ['云智', '锐测', '数联', '恒通', '星辰', '知行', '万象', '启明'];
const COMPANY_SUFFIX = ['科技有限公司', '信息技术有限公司', '软件有限公司', '测试服务有限公司'];
function rand(max: number): number {
  if (max <= 0) return 0;
  const limit = Math.floor(4294967296 / max) * max;
  const buf = new Uint32Array(1);
  let v = 0;
  do { crypto.getRandomValues(buf); v = buf[0]; } while (v >= limit);
  return v % max;
}
const pick = <T,>(arr: T[] | string): T | string => arr[rand(arr.length)] as T;
const digits = (n: number) => Array.from({ length: n }, () => String(rand(10))).join('');
function randomName(): string {
  return (pick(SURNAMES) as string) + Array.from({ length: 1 + rand(2) }, () => pick(GIVEN) as string).join('');
}
function randomPhone(): string { return `1${'3456789'[rand(7)]}${digits(9)}`; }
function randomEmail(): string { return `qa_${Array.from({ length: 6 }, () => 'abcdefghijklmnopqrstuvwxyz'[rand(26)]).join('')}@${pick(DOMAINS)}`; }
function randomDateTime(): string {
  const d = new Date(Date.now() - rand(365 * 86400000));
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}
function randomIdCard(): string {
  const area = ['110101', '310101', '440305', '510107', '420106', '610113'][rand(6)];
  const birth = `${1970 + rand(35)}-${pad2(1 + rand(12))}-${pad2(1 + rand(28))}`.replace(/-/g, '');
  const body = `${area}${birth}${digits(3)}`;
  const weights = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
  const sum = Array.from(body).reduce((acc, ch, i) => acc + Number(ch) * weights[i], 0);
  return body + '10X98765432'[sum % 11];
}
function randomCompany(): string { return `${pick(CITY_PREFIX)}${pick(INDUSTRY)}${pick(COMPANY_SUFFIX)}`; }

// ── SQL 格式化 ─────────────────────────────────────────────
const SQL_KEYWORDS = [
  'SELECT', 'FROM', 'WHERE', 'AND', 'OR', 'NOT', 'IN', 'IS', 'NULL', 'LIKE', 'BETWEEN', 'AS',
  'JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'INNER JOIN', 'FULL JOIN', 'OUTER JOIN', 'ON', 'UNION', 'UNION ALL',
  'GROUP BY', 'ORDER BY', 'HAVING', 'LIMIT', 'OFFSET', 'INSERT INTO', 'VALUES', 'UPDATE', 'SET',
  'DELETE FROM', 'CREATE TABLE', 'ALTER TABLE', 'DROP TABLE', 'DISTINCT', 'COUNT', 'SUM', 'AVG',
  'MIN', 'MAX', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'ASC', 'DESC', 'WITH', 'EXISTS',
];
function formatSql(input: string, keywordCase: string, indentSize: number, minify: boolean): string {
  let s = input.replace(/\s+/g, ' ').trim();
  const sorted = [...SQL_KEYWORDS].sort((a, b) => b.length - a.length);
  for (const kw of sorted) {
    const target = keywordCase === 'lower' ? kw.toLowerCase() : kw;
    s = s.replace(new RegExp(`\\b${kw.replace(/ /g, '\\s+')}\\b`, 'gi'), target);
  }
  if (minify) return s.replace(/\s*([;,()])\s*/g, '$1').trim();
  const breaks = ['SELECT', 'FROM', 'WHERE', 'GROUP BY', 'ORDER BY', 'HAVING', 'LIMIT', 'OFFSET', 'UNION ALL', 'UNION', 'LEFT JOIN', 'RIGHT JOIN', 'INNER JOIN', 'FULL JOIN', 'JOIN', 'INSERT INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE FROM', 'AND', 'OR', 'ON'];
  for (const kw of breaks) {
    const target = keywordCase === 'lower' ? kw.toLowerCase() : kw;
    s = s.replace(new RegExp(`\\s+(${target})\\b`, 'g'), `\n${target}`);
  }
  return s.split('\n').map((line) => line.trim()).filter(Boolean)
    .map((line) => /^(AND|OR|ON|JOIN|LEFT JOIN|RIGHT JOIN|INNER JOIN)/i.test(line) ? `${' '.repeat(indentSize * 2)}${line}` : line)
    .join('\n');
}

// ── 颜色转换 ──────────────────────────────────────────────
interface RGB { r: number; g: number; b: number }
function parseColor(input: string): RGB {
  const s = input.trim().toLowerCase();
  const hex = s.match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (hex) {
    let h = hex[1];
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
  }
  const rgb = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/);
  if (rgb) return { r: Math.round(Number(rgb[1])), g: Math.round(Number(rgb[2])), b: Math.round(Number(rgb[3])) };
  const hsl = s.match(/^hsla?\(\s*([\d.]+)\s*,\s*([\d.]+)%\s*,\s*([\d.]+)%/);
  if (hsl) {
    const h = Number(hsl[1]) / 360, sat = Number(hsl[2]) / 100, l = Number(hsl[3]) / 100;
    const hue2rgb = (p: number, q: number, t: number) => {
      let x = t;
      if (x < 0) x += 1;
      if (x > 1) x -= 1;
      if (x < 1 / 6) return p + (q - p) * 6 * x;
      if (x < 1 / 2) return q;
      if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
      return p;
    };
    if (sat === 0) return { r: Math.round(l * 255), g: Math.round(l * 255), b: Math.round(l * 255) };
    const q = l < 0.5 ? l * (1 + sat) : l + sat - l * sat;
    const p = 2 * l - q;
    return { r: Math.round(hue2rgb(p, q, h + 1 / 3) * 255), g: Math.round(hue2rgb(p, q, h) * 255), b: Math.round(hue2rgb(p, q, h - 1 / 3) * 255) };
  }
  throw new Error('无法识别颜色值，请使用 #RRGGBB / rgb(r,g,b) / hsl(h,s%,l%)');
}
const toHex2 = (n: number) => Math.min(255, Math.max(0, Math.round(n))).toString(16).padStart(2, '0');
function colorFormats({ r, g, b }: RGB) {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn), d = max - min;
  const l = (max + min) / 2;
  let h = 0, sat = 0;
  if (d !== 0) {
    sat = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0));
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
  }
  return {
    hex: `#${toHex2(r)}${toHex2(g)}${toHex2(b)}`.toUpperCase(),
    rgb: `rgb(${r}, ${g}, ${b})`,
    hsl: `hsl(${Math.round(h)}, ${Math.round(sat * 100)}%, ${Math.round(l * 100)}%)`,
    hsv: `hsv(${Math.round(h)}, ${Math.round((max === 0 ? 0 : d / max) * 100)}%, ${Math.round(max * 100)}%)`,
  };
}

// ── 文本差异（供数据对比工具使用） ─────────────────────────
export interface DiffLine { type: 'same' | 'add' | 'del'; text: string; aLine?: number; bLine?: number }
export function diffLines(a: string, b: string): DiffLine[] {
  const A = a.replace(/\r\n/g, '\n').split('\n');
  const B = b.replace(/\r\n/g, '\n').split('\n');
  if (A.length * B.length > 360000) throw new Error('对比内容过大，请控制在约 600 行以内');
  const dp: number[][] = Array.from({ length: A.length + 1 }, () => new Array(B.length + 1).fill(0));
  for (let i = A.length - 1; i >= 0; i -= 1) {
    for (let j = B.length - 1; j >= 0; j -= 1) {
      dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out: DiffLine[] = [];
  let i = 0, j = 0;
  while (i < A.length || j < B.length) {
    if (i < A.length && j < B.length && A[i] === B[j]) {
      out.push({ type: 'same', text: A[i], aLine: i + 1, bLine: j + 1 }); i += 1; j += 1;
    } else if (j < B.length && (i === A.length || dp[i][j + 1] >= dp[i + 1][j])) {
      out.push({ type: 'add', text: B[j], bLine: j + 1 }); j += 1;
    } else {
      out.push({ type: 'del', text: A[i], aLine: i + 1 }); i += 1;
    }
  }
  return out;
}

/** 正则匹配分段（供正则测试器使用）。 */
export function matchRegex(pattern: string, flags: string, text: string): { segments: { text: string; match: boolean }[]; count: number; groups: string[][] } {
  if (!pattern) throw new Error('请输入正则表达式');
  let re: RegExp;
  try { re = new RegExp(pattern, flags); }
  catch (err) { throw new Error(`正则不合法：${(err as Error).message}`); }
  const segments: { text: string; match: boolean }[] = [];
  const groups: string[][] = [];
  const global = flags.includes('g');
  let cursor = 0, count = 0, guard = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null && guard < 5000) {
    guard += 1;
    if (m.index > cursor) segments.push({ text: text.slice(cursor, m.index), match: false });
    segments.push({ text: m[0], match: true });
    groups.push(m.slice(1));
    cursor = m.index + m[0].length;
    count += 1;
    if (!global) break;
    if (m[0] === '') re.lastIndex += 1;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), match: false });
  if (!segments.length) segments.push({ text, match: false });
  return { segments, count, groups };
}

// ── 主入口 ────────────────────────────────────────────────
export async function runTransform(slug: string, input: string, opts: ToolOptions = {}): Promise<ToolResult> {
  const op = S(opts.op);
  switch (slug) {
    case 'json-format': {
      const value = parseJsonLoose(input);
      const indent = clamp(N(opts.indent, 2), 1, 8);
      if (op === 'minify') return { text: JSON.stringify(value) };
      if (op === 'validate') return { text: `✓ 合法 JSON\n\n结构：\n${describeJson(value)}`, meta: { 字节数: `${encoder.encode(input).length} B` } };
      if (op === 'unescape') {
        const inner = JSON.parse(input.trim());
        return { text: typeof inner === 'string' ? inner : JSON.stringify(inner, null, indent) };
      }
      return { text: JSON.stringify(value, null, indent), meta: { 顶层类型: Array.isArray(value) ? 'array' : typeof value } };
    }
    case 'xml-format': {
      const indent = clamp(N(opts.indent, 2), 1, 8);
      if (op === 'minify') return { text: xmlTokens(input).join('') };
      return { text: formatXml(input, indent) };
    }
    case 'csv-format': {
      const rows = parseCsv(input, S(opts.delimiter, ','));
      if (!rows.length) throw new Error('未解析出 CSV 数据');
      if (op === 'json') {
        const hasHeader = B(opts.hasHeader);
        const header = hasHeader ? rows[0] : Array.from({ length: Math.max(...rows.map((r) => r.length)) }, (_, i) => `col_${i + 1}`);
        const body = hasHeader ? rows.slice(1) : rows;
        return { text: JSON.stringify(body.map((r) => Object.fromEntries(header.map((h, i) => [h || `col_${i + 1}`, r[i] ?? '']))), null, 2) };
      }
      if (op === 'stats') {
        const cols = Math.max(...rows.map((r) => r.length));
        const hasHeader = B(opts.hasHeader);
        const lines = [
          `总行数：${rows.length}`,
          `数据行数：${hasHeader ? Math.max(0, rows.length - 1) : rows.length}`,
          `列数：${cols}`,
          hasHeader ? `表头：${rows[0].join(' | ')}` : '表头：无',
        ];
        for (let i = 0; i < cols; i += 1) {
          const values = rows.map((r) => r[i] ?? '');
          lines.push(`第 ${i + 1} 列：空值 ${values.filter((v) => !v).length}，唯一值 ${new Set(values).size}，示例 ${values.find((v) => v) || '—'}`);
        }
        return { text: lines.join('\n') };
      }
      return { text: csvTable(rows, B(opts.hasHeader)), meta: { 行数: `${rows.length}`, 列数: `${Math.max(...rows.map((r) => r.length))}` } };
    }
    case 'base64': {
      const urlSafe = B(opts.urlSafe);
      if (op === 'decode') {
        const text = decodeUtf8(base64ToBytes(input, urlSafe));
        return { text, meta: { 解码字节数: `${encoder.encode(text).length} B` } };
      }
      return { text: bytesToBase64(encoder.encode(input), urlSafe), meta: { 输入字节数: `${encoder.encode(input).length} B` } };
    }
    case 'url-encode': {
      const full = S(opts.mode, 'component') === 'full';
      if (op === 'decode') return { text: full ? decodeURI(input.trim()) : decodeURIComponent(input.trim()) };
      return { text: full ? encodeURI(input) : encodeURIComponent(input) };
    }
    case 'unicode': {
      return { text: op === 'decode' ? unicodeDecode(input) : unicodeEncode(input, B(opts.asciiOnly)) };
    }
    case 'timestamp': {
      const now = new Date();
      if (op === 'now') {
        return { text: [
          `秒级时间戳：${Math.floor(now.getTime() / 1000)}`,
          `毫秒时间戳：${now.getTime()}`,
          `本地时间：${localDateTime(now)}`,
          `ISO 8601：${now.toISOString()}`,
          `UTC 时间：${now.toUTCString()}`,
        ].join('\n') };
      }
      if (op === 'toTimestamp') {
        const d = new Date(input.trim());
        if (Number.isNaN(d.getTime())) throw new Error('无法解析日期，请使用 YYYY-MM-DD HH:mm:ss 或 ISO 格式');
        return { text: `秒级时间戳：${Math.floor(d.getTime() / 1000)}\n毫秒时间戳：${d.getTime()}\n本地时间：${localDateTime(d)}\nISO 8601：${d.toISOString()}` };
      }
      const raw = input.trim() || String(Date.now());
      const n = Number(raw);
      if (!/^\d{10,16}$/.test(raw) || !Number.isFinite(n)) throw new Error('请输入 10 位（秒）或 13 位（毫秒）时间戳');
      const ms = raw.length <= 10 ? n * 1000 : n;
      const d = new Date(ms);
      if (Number.isNaN(d.getTime())) throw new Error('时间戳超出有效范围');
      return { text: `本地时间：${localDateTime(d)}\nISO 8601：${d.toISOString()}\nUTC：${d.toUTCString()}\n秒级：${Math.floor(ms / 1000)}\n毫秒：${ms}` };
    }
    case 'time-format': {
      const d = parseTimeInput(input);
      const pattern = S(opts.pattern, 'yyyy-MM-dd HH:mm:ss') || 'yyyy-MM-dd HH:mm:ss';
      const tz = S(opts.tz, 'local');
      if (!['local', 'UTC', 'Asia/Shanghai'].includes(tz)) throw new Error(`不支持的时区：${tz}`);
      const formatted = formatTimePattern(d, pattern, tz);
      const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone || '本机时区';
      const tzLabel = tz === 'local' ? `本机时区（${localZone}）` : tz;
      return {
        text: [
          `格式化结果：${formatted}`,
          `本地时间：${formatTimePattern(d, 'yyyy-MM-dd HH:mm:ss', 'local')}`,
          `ISO 8601：${d.toISOString()}`,
          `UTC：${d.toUTCString()}`,
          `秒级时间戳：${Math.floor(d.getTime() / 1000)}`,
          `毫秒时间戳：${d.getTime()}`,
          `时区：${tzLabel}（UTC${offsetLabel(zoneOffset(d, tz))}）`,
        ].join('\n'),
        meta: { 模板: pattern, 时区: tzLabel, 秒级: String(Math.floor(d.getTime() / 1000)) },
      };
    }
    case 'json-path': {
      const value = parseJsonLoose(input);
      const steps = parseJsonPath(S(opts.path, '$'));
      const matches = jsonPathEvaluate(value, steps);
      const withPath = B(opts.withPath);
      let text: string;
      if (withPath) {
        text = JSON.stringify(matches.map((m) => ({ path: m.path, value: m.value })), null, 2);
      } else if (matches.length === 1) {
        text = JSON.stringify(matches[0].value, null, 2) ?? 'undefined';
      } else {
        text = JSON.stringify(matches.map((m) => m.value), null, 2);
      }
      return { text, meta: { 匹配项: String(matches.length), 根类型: Array.isArray(value) ? 'array' : typeof value } };
    }
    case 'json-array': {
      const parsed = parseJsonLoose(input);
      if (!Array.isArray(parsed)) throw new Error('请输入 JSON 数组（最外层为 [ ... ]）');
      const source = parsed as unknown[];
      const op = S(opts.op, 'sort');
      const field = S(opts.field).trim();
      const before = source.length;
      let output: unknown = source;
      if (op === 'sort') {
        const desc = S(opts.order, 'asc') === 'desc';
        output = source.map((item, index) => ({ item, index }))
          .sort((a, b) => {
            const cmp = compareJsonValues(field ? fieldValue(a.item, field) : a.item, field ? fieldValue(b.item, field) : b.item);
            return (desc ? -cmp : cmp) || a.index - b.index;
          })
          .map((x) => x.item);
      } else if (op === 'dedupe') {
        const seen = new Set<string>();
        output = source.filter((item) => {
          const key = stableKey(field ? fieldValue(item, field) : item);
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      } else if (op === 'filter') {
        const expr = S(opts.filter).trim();
        if (!expr) throw new Error('请填写过滤表达式，如 status=done / progress>=60 / name contains 设备');
        const m = expr.match(/^([^\s=!<>]+)\s*(>=|<=|!=|==|=|>|<|contains)\s*([\s\S]*)$/i);
        if (!m) throw new Error('过滤表达式格式不正确，支持 =、!=、>、>=、<、<=、contains');
        const target = primitiveValue(m[3]);
        const operator = m[2].toLowerCase();
        const expressionField = m[1].trim();
        output = source.filter((item) => {
          const actual = fieldValue(item, field || expressionField);
          if (operator === 'contains') return String(actual ?? '').includes(String(target));
          if (operator === '=' || operator === '==') return typeof actual === typeof target ? actual === target : String(actual) === String(target);
          if (operator === '!=') return !(typeof actual === typeof target ? actual === target : String(actual) === String(target));
          const an = Number(actual), bn = Number(target);
          if (Number.isFinite(an) && Number.isFinite(bn)) {
            if (operator === '>') return an > bn;
            if (operator === '>=') return an >= bn;
            if (operator === '<') return an < bn;
            return an <= bn;
          }
          const cmp = String(actual ?? '').localeCompare(String(target), 'zh-CN');
          if (operator === '>') return cmp > 0;
          if (operator === '>=') return cmp >= 0;
          if (operator === '<') return cmp < 0;
          return cmp <= 0;
        });
      } else if (op === 'pluck') {
        if (!field) throw new Error('提取字段需要填写字段路径，如 id 或 user.name');
        output = source.map((item) => fieldValue(item, field) ?? null);
      } else if (op === 'flatten') {
        const depth = clamp(N(opts.depth, 1), 1, 10);
        const base = field ? source.map((item) => fieldValue(item, field)) : source;
        output = base.flat(depth);
      } else if (op === 'group') {
        if (!field) throw new Error('分组统计需要填写字段路径，如 status');
        const counts: Record<string, number> = {};
        for (const item of source) {
          const raw = fieldValue(item, field);
          const key = raw === undefined ? 'undefined' : raw === null ? 'null' : typeof raw === 'object' ? stableKey(raw) : String(raw);
          counts[key] = (counts[key] || 0) + 1;
        }
        output = counts;
      } else {
        throw new Error(`不支持的数组操作：${op}`);
      }
      const after = Array.isArray(output) ? output.length : Object.keys(output as object).length;
      return { text: JSON.stringify(output, null, 2), meta: { 操作: op, 处理前: `${before} 项`, 处理后: `${after} 项` } };
    }
    case 'csv-convert': {
      const direction = S(opts.direction, 'csv2json');
      const delimiter = csvDelimiter(opts.delimiter);
      if (direction === 'json2csv') {
        const data = parseJsonLoose(input);
        if (!Array.isArray(data)) throw new Error('JSON → CSV 需要输入对象数组（最外层为 [ ... ]）');
        if (!data.length) return { text: '', meta: { 方向: 'JSON → CSV', 行数: '0' } };
        const objects = data.map((item) => (item && typeof item === 'object' && !Array.isArray(item) ? item as Record<string, unknown> : { value: item }));
        const explicit = S(opts.fields).split(',').map((s) => s.trim()).filter(Boolean);
        const fields = explicit.length ? explicit : Array.from(new Set(objects.flatMap((o) => Object.keys(o))));
        if (!fields.length) fields.push('value');
        const hasHeader = B(opts.hasHeader);
        const lines: string[] = [];
        if (hasHeader) lines.push(fields.map((f) => csvEscape(f, delimiter)).join(delimiter));
        for (const row of objects) lines.push(fields.map((f) => csvEscape(fieldValue(row, f), delimiter)).join(delimiter));
        return { text: lines.join('\n'), meta: { 方向: 'JSON → CSV', 行数: String(objects.length), 列数: String(fields.length) } };
      }
      const rows = parseCsv(input, delimiter);
      if (!rows.length) throw new Error('未解析出 CSV 数据');
      const hasHeader = B(opts.hasHeader);
      const width = Math.max(...rows.map((r) => r.length));
      const rawHeader = hasHeader ? rows[0] : Array.from({ length: width }, (_, i) => `col_${i + 1}`);
      const seen = new Map<string, number>();
      const header = rawHeader.map((h, i) => {
        const base = h.trim() || `col_${i + 1}`;
        const n = (seen.get(base) || 0) + 1;
        seen.set(base, n);
        return n > 1 ? `${base}_${n}` : base;
      });
      const body = hasHeader ? rows.slice(1) : rows;
      const objects = body.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
      return { text: JSON.stringify(objects, null, 2), meta: { 方向: 'CSV → JSON', 行数: String(objects.length), 列数: String(width) } };
    }
    case 'hash': {
      const algo = S(opts.algo, 'SHA-256').toUpperCase();
      let hex = '';
      if (algo === 'MD5') hex = md5(input);
      else if (['SHA-1', 'SHA-256', 'SHA-512'].includes(algo)) hex = await shaHex(input, algo);
      else throw new Error(`不支持的算法：${algo}`);
      if (B(opts.uppercase)) hex = hex.toUpperCase();
      return { text: hex, meta: { 算法: algo, 摘要长度: `${hex.length / 2} 字节`, 输入长度: `${encoder.encode(input).length} B` } };
    }
    case 'aes': {
      const keyObj = await aesKey(S(opts.key));
      if (op === 'decrypt') {
        const raw = base64ToBytes(input);
        if (raw.length < 32 || (raw.length - 16) % 16 !== 0) throw new Error('密文长度不合法（应为 16 字节 IV + 16 的整数倍密文，整体 Base64）');
        const iv = raw.slice(0, 16);
        const plain = await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, keyObj, raw.slice(16)).catch(() => { throw new Error('解密失败：密钥不正确或密文被修改'); });
        return { text: decodeUtf8(new Uint8Array(plain)), meta: { 'IV (hex)': Array.from(iv, (b) => b.toString(16).padStart(2, '0')).join('') } };
      }
      const iv = crypto.getRandomValues(new Uint8Array(16));
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, keyObj, encoder.encode(input)));
      const joined = new Uint8Array(iv.length + ct.length);
      joined.set(iv); joined.set(ct, iv.length);
      return { text: bytesToBase64(joined), meta: { 'IV (hex)': Array.from(iv, (b) => b.toString(16).padStart(2, '0')).join(''), 规则: 'AES-256-CBC · PKCS#7 · Base64(IV||CT)' } };
    }
    case 'jwt-parser': {
      const parts = input.trim().replace(/^Bearer\s+/i, '').split('.');
      if (parts.length < 2) throw new Error('JWT 应包含 header.payload.signature 三段');
      const header = JSON.parse(b64urlDecode(parts[0]));
      const payload = JSON.parse(b64urlDecode(parts[1]));
      const meta: Record<string, string> = { 算法: S(header.alg, '未知'), 签名: parts[2] ? '存在（未校验）' : '缺失' };
      if (typeof payload.exp === 'number') {
        const d = new Date(payload.exp * 1000);
        meta.过期时间 = localDateTime(d);
        meta.状态 = d.getTime() < Date.now() ? '已过期' : '未过期';
      }
      if (typeof payload.iat === 'number') meta.签发时间 = localDateTime(new Date(payload.iat * 1000));
      const text = op === 'header' ? JSON.stringify(header, null, 2)
        : op === 'payload' ? JSON.stringify(payload, null, 2)
          : `// Header\n${JSON.stringify(header, null, 2)}\n\n// Payload\n${JSON.stringify(payload, null, 2)}`;
      return { text, meta };
    }
    case 'uuid': {
      const count = clamp(N(opts.count, 5), 1, 200);
      const list = Array.from({ length: count }, () => {
        let v: string = crypto.randomUUID();
        if (B(opts.uppercase)) v = v.toUpperCase();
        if (B(opts.noHyphen)) v = v.replace(/-/g, '');
        return v;
      });
      return { text: list.join('\n'), meta: { 数量: String(count), 版本: 'UUID v4 (crypto.randomUUID)' } };
    }
    case 'password-gen': {
      const length = clamp(N(opts.length, 16), 4, 128);
      const count = clamp(N(opts.count, 5), 1, 50);
      let pool = '';
      if (B(opts.lower)) pool += 'abcdefghijkmnopqrstuvwxyz';
      if (B(opts.upper)) pool += 'ABCDEFGHJKLMNPQRSTUVWXYZ';
      if (B(opts.digits)) pool += '23456789';
      if (B(opts.symbols)) pool += '!@#$%^&*()-_=+[]{}';
      if (!pool) throw new Error('请至少勾选一种字符类型');
      const list = Array.from({ length: count }, () => Array.from({ length }, () => pick(pool) as string).join(''));
      const bits = length * Math.log2(pool.length);
      const strength = bits < 45 ? '弱' : bits < 65 ? '中' : bits < 90 ? '强' : '极强';
      return { text: list.join('\n'), meta: { 强度: strength, 估计熵: `${Math.round(bits)} bit`, 字符集: `${pool.length} 种字符` } };
    }
    case 'random-data': {
      const count = clamp(N(opts.count, 10), 1, 200);
      const kind = S(opts.kind, 'name');
      const gen = (): string => {
        switch (kind) {
          case 'phone': return randomPhone();
          case 'email': return randomEmail();
          case 'datetime': return randomDateTime();
          case 'idcard': return randomIdCard();
          case 'company': return randomCompany();
          default: return randomName();
        }
      };
      if (kind === 'mixed') {
        const records = Array.from({ length: count }, () => ({ name: randomName(), phone: randomPhone(), email: randomEmail(), company: randomCompany(), idCard: randomIdCard(), createdAt: randomDateTime() }));
        return { text: JSON.stringify(records, null, 2), meta: { 数量: String(count), 格式: 'JSON 数组' } };
      }
      return { text: Array.from({ length: count }, gen).join('\n'), meta: { 数量: String(count), 类型: kind } };
    }
    case 'sql-format': {
      return { text: formatSql(input, S(opts.keywordCase, 'upper'), clamp(N(opts.indent, 2), 1, 8), op === 'minify') };
    }
    case 'color-convert': {
      const c = colorFormats(parseColor(input));
      const to = S(opts.to, 'all');
      const text = to === 'all' ? `HEX : ${c.hex}\nRGB : ${c.rgb}\nHSL : ${c.hsl}\nHSV : ${c.hsv}`
        : c[to as keyof typeof c] || c.hex;
      return { text, meta: { 预览色: c.hex, HEX: c.hex } };
    }
    case 'radix': {
      const from = S(opts.from, 'auto');
      const to = S(opts.to, 'all');
      const upper = opts.uppercase !== false && opts.uppercase !== 'false';
      const width = clamp(N(opts.bitWidth, 0), 0, 64);
      const lines = input.split(/[\s,;]+/).filter(Boolean);
      if (!lines.length) throw new Error('请先输入要转换的数字');
      const convertOne = (raw: string): string => {
        let base = from === 'auto' ? 10 : Number(from);
        let body = raw.trim().replace(/_/g, '');
        if (from === 'auto') {
          if (/^0[xX]/.test(body)) base = 16;
          else if (/^0[bB]/.test(body)) base = 2;
          else if (/^0[oO]/.test(body)) base = 8;
          body = body.replace(/^0[xXbBoO]/, '');
        }
        const digits = body.toLowerCase();
        const generic = (b: number) => {
          let acc = 0n;
          for (const ch of digits) {
            const v = parseInt(ch, 36);
            if (Number.isNaN(v) || v >= b) throw new Error(`「${raw}」不是合法的 ${b} 进制数字`);
            acc = acc * BigInt(b) + BigInt(v);
          }
          return acc;
        };
        const value = base === 10
          ? (() => { if (!/^\d+$/.test(digits)) throw new Error(`「${raw}」不是合法的 10 进制数字`); return BigInt(digits); })()
          : generic(base);
        const render = (b: number) => {
          let out = value.toString(b);
          if (b === 16 && upper) out = out.toUpperCase();
          if (width > 0 && b === 2) out = out.padStart(width, '0');
          const prefix = b === 16 ? '0x' : b === 2 ? '0b' : b === 8 ? '0o' : '';
          return `${prefix}${out}`;
        };
        if (to !== 'all') return render(Number(to));
        return `2 进制 : ${render(2)}\n8 进制 : ${render(8)}\n10 进制: ${render(10)}\n16 进制: ${render(16)}\n36 进制: ${render(36)}`;
      };
      const text = lines.map((l) => (to === 'all' ? `【${l}】\n${convertOne(l)}` : convertOne(l))).join('\n\n');
      return { text, meta: { 输入进制: from === 'auto' ? '自动识别' : from, 数量: String(lines.length) } };
    }
    default:
      throw new Error(`工具 ${slug} 尚未实现或需要独立交互界面`);
  }
}
