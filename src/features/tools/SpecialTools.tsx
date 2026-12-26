/**
 * 6 个需要独立交互的工具：正则测试、数据对比、图片 Base64、HTTP 请求测试、二维码、串口调试。
 * 重依赖（qrcode / jsQR）在用户实际点击时才动态加载。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Cable, Copy, Download, FileImage, Globe, Image as ImageIcon, Play, QrCode,
  Regex as RegexIcon, Send, Square, Upload,
} from 'lucide-react';
import { api } from '../../lib/api';
import { download } from '../../lib/utils';
import { Alert, Badge, Button, Card, Field, Input, Select, Tabs, Textarea } from '../../components/ui';
import { diffLines, matchRegex, type DiffLine } from './logic';
import type { ToolDef } from './registry';
import type { ProxyResult } from '../../types';

export default function SpecialTools({ tool }: { tool: ToolDef }) {
  switch (tool.slug) {
    case 'regex': return <RegexTool />;
    case 'data-compare': return <CompareTool />;
    case 'image-base64': return <ImageBase64Tool />;
    case 'http-tester': return <HttpTesterTool />;
    case 'qrcode': return <QrCodeTool />;
    case 'serial': return <SerialTool />;
    default: return <Alert tone="red">未找到该工具的交互组件</Alert>;
  }
}

// ── 正则测试器 ────────────────────────────────────────────
const REGEX_TEMPLATES: { label: string; pattern: string }[] = [
  { label: '邮箱', pattern: '[\\w.+-]+@[\\w-]+\\.[\\w.-]+' },
  { label: '手机号', pattern: '1[3-9]\\d{9}' },
  { label: 'IPv4', pattern: '\\b(?:\\d{1,3}\\.){3}\\d{1,3}\\b' },
  { label: 'URL', pattern: 'https?://[^\\s]+' },
  { label: '日期', pattern: '\\d{4}-\\d{2}-\\d{2}' },
  { label: '中文字符', pattern: '[\\u4e00-\\u9fa5]+' },
  { label: '键值对', pattern: '(\\w+)=(\\w+)' },
];
function RegexTool() {
  const [pattern, setPattern] = useState('(\\w+)=(\\w+)');
  const [flags, setFlags] = useState({ g: true, i: false, m: false, s: false });
  const [text, setText] = useState('name=tester\nstatus=pass\ncase_id=TC-001\nemail=qa@example.com');
  const flagStr = Object.entries(flags).filter(([, v]) => v).map(([k]) => k).join('');
  const result = useMemo(() => {
    try { return { data: matchRegex(pattern, flagStr, text), error: '' }; }
    catch (err) { return { data: null, error: (err as Error).message }; }
  }, [pattern, flagStr, text]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <Card title="表达式与文本" bodyClass="p-4 space-y-3">
        <Field label="正则表达式">
          <Input value={pattern} onChange={(e) => setPattern(e.target.value)} className="mono" placeholder="输入正则，如 (\w+)=(\w+)" />
        </Field>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-[var(--text-secondary)]">标志位</span>
          {(['g', 'i', 'm', 's'] as const).map((f) => (
            <label key={f} className="flex items-center gap-1.5 text-xs cursor-pointer">
              <input type="checkbox" checked={flags[f]} onChange={(e) => setFlags((prev) => ({ ...prev, [f]: e.target.checked }))}
                className="w-3.5 h-3.5 accent-[var(--accent)]" />{f}
            </label>
          ))}
          <Badge tone="teal">/{pattern}/{flagStr}</Badge>
        </div>
        <Field label="常用模板">
          <Select value="" onChange={(e) => { const tpl = REGEX_TEMPLATES.find((t) => t.label === e.target.value); if (tpl) setPattern(tpl.pattern); }}>
            <option value="">选择一个模板…</option>
            {REGEX_TEMPLATES.map((t) => <option key={t.label} value={t.label}>{t.label} · {t.pattern}</option>)}
          </Select>
        </Field>
        <Field label="测试文本">
          <Textarea rows={12} value={text} onChange={(e) => setText(e.target.value)} className="mono text-xs" spellCheck={false} />
        </Field>
      </Card>
      <Card title="匹配结果" bodyClass="p-4 space-y-3" extra={<Badge tone={result.data?.count ? 'teal' : 'gray'}>{result.data?.count || 0} 处匹配</Badge>}>
        {result.error && <div className="text-xs px-3 py-2 rounded-md bg-red-50 text-[var(--danger)]">{result.error}</div>}
        {result.data && (
          <>
            <pre className="mono text-xs leading-7 bg-[var(--bg-sidebar)] border border-[var(--border)] rounded-md p-3 min-h-[220px] max-h-[360px] overflow-auto whitespace-pre-wrap break-all">
              {result.data.segments.map((seg, i) => (
                <span key={i} className={seg.match ? 'hl-match' : ''}>{seg.text}</span>
              ))}
            </pre>
            {!!result.data.groups.length && (
              <div>
                <div className="text-xs font-medium text-[var(--text-secondary)] mb-2">捕获分组（前 8 条）</div>
                <div className="space-y-1 max-h-[160px] overflow-auto">
                  {result.data.groups.slice(0, 8).map((g, i) => (
                    <div key={i} className="mono text-[11px] px-2 py-1 rounded bg-[var(--bg-sidebar)]">
                      #{i + 1} {g.length ? g.map((v, j) => `[$${j + 1}] ${v ?? 'undefined'}`).join('   ') : '（无捕获组）'}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
        <p className="text-[11px] text-[var(--text-tertiary)] flex items-center gap-1"><RegexIcon size={12} />结果随输入实时更新，全部在浏览器内计算</p>
      </Card>
    </div>
  );
}

// ── 数据对比 ──────────────────────────────────────────────
function CompareTool() {
  const [a, setA] = useState('{\n  "id": 1,\n  "status": "online"\n}');
  const [b, setB] = useState('{\n  "id": 1,\n  "status": "offline",\n  "updated": true\n}');
  const [jsonMode, setJsonMode] = useState(true);
  const [ignoreSpace, setIgnoreSpace] = useState(false);
  const [lines, setLines] = useState<DiffLine[] | null>(null);
  const [error, setError] = useState('');
  const [stats, setStats] = useState({ add: 0, del: 0 });

  const compare = () => {
    try {
      let left = a, right = b;
      if (jsonMode) {
        left = JSON.stringify(JSON.parse(left), null, 2);
        right = JSON.stringify(JSON.parse(right), null, 2);
      }
      if (ignoreSpace) {
        const norm = (s: string) => s.split('\n').map((l) => l.trim().replace(/\s+/g, ' ')).join('\n');
        left = norm(left); right = norm(right);
      }
      const diff = diffLines(left, right);
      setLines(diff);
      setStats({ add: diff.filter((d) => d.type === 'add').length, del: diff.filter((d) => d.type === 'del').length });
      setError('');
    } catch (err) { setError((err as Error).message); setLines(null); }
  };

  return (
    <div className="flex h-[calc(100vh-180px)] min-h-[520px] flex-col">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-3 flex-1 !min-h-0">
        <Card title="文本 A（原始）" className="flex flex-col !min-h-0" bodyClass="p-3 flex-1 !min-h-0">
          <Textarea rows={9} value={a} onChange={(e) => setA(e.target.value)} className="mono text-xs h-full !min-h-0 resize-none" spellCheck={false} />
        </Card>
        <Card title="文本 B（对比）" className="flex flex-col !min-h-0" bodyClass="p-3 flex-1 !min-h-0">
          <Textarea rows={9} value={b} onChange={(e) => setB(e.target.value)} className="mono text-xs h-full !min-h-0 resize-none" spellCheck={false} />
        </Card>
      </div>
      <div className="flex flex-wrap items-center gap-3 mb-3 shrink-0">
        <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">
          <input type="checkbox" checked={jsonMode} onChange={(e) => setJsonMode(e.target.checked)} className="w-3.5 h-3.5 accent-[var(--accent)]" />先格式化 JSON
        </label>
        <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">
          <input type="checkbox" checked={ignoreSpace} onChange={(e) => setIgnoreSpace(e.target.checked)} className="w-3.5 h-3.5 accent-[var(--accent)]" />忽略行首尾空白
        </label>
        <Button variant="primary" onClick={compare}><Play size={14} />开始对比</Button>
      </div>
      {error && <Alert tone="red">{error}</Alert>}
      {lines && (
        <Card title="差异结果" className="flex flex-1 flex-col !min-h-0" extra={<div className="flex gap-2"><Badge tone="green">+{stats.add} 新增</Badge><Badge tone="red">-{stats.del} 删除</Badge></div>} bodyClass="p-0 flex-1 !min-h-0">
          <div className="h-full overflow-auto mono text-xs">
            {lines.map((line, i) => (
              <div key={i} className={`flex px-2 py-0.5 ${line.type === 'add' ? 'diff-add' : line.type === 'del' ? 'diff-del' : 'diff-same'}`}>
                <span className="w-10 shrink-0 text-right pr-2 opacity-60">{line.aLine ?? ''}</span>
                <span className="w-10 shrink-0 text-right pr-2 opacity-60">{line.bLine ?? ''}</span>
                <span className="w-4 shrink-0">{line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' '}</span>
                <span className="whitespace-pre-wrap break-all">{line.text || ' '}</span>
              </div>
            ))}
          </div>
        </Card>
      )}
      {!lines && !error && <div className="text-xs text-[var(--text-tertiary)] text-center py-4 border border-dashed border-[var(--border)] rounded-md shrink-0">点击「开始对比」查看逐行差异（基于 LCS）</div>}
    </div>
  );
}

// ── 图片 Base64 互转 ──────────────────────────────────────
function ImageBase64Tool() {
  const [tab, setTab] = useState('encode');
  const [dataUrl, setDataUrl] = useState('');
  const [fileName, setFileName] = useState('');
  const [fileSize, setFileSize] = useState(0);
  const [encoded, setEncoded] = useState('');
  const [error, setError] = useState('');

  const onFile = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) { setError('请选择图片文件'); return; }
    const reader = new FileReader();
    reader.onload = () => { setDataUrl(String(reader.result)); setFileName(file.name); setFileSize(file.size); setError(''); };
    reader.onerror = () => setError('文件读取失败');
    reader.readAsDataURL(file);
  };
  const src = encoded.trim().startsWith('data:') ? encoded.trim() : encoded.trim() ? `data:image/png;base64,${encoded.trim().replace(/\s/g, '')}` : '';

  return (
    <div>
      <Tabs value={tab} onChange={setTab} items={[
        { key: 'encode', label: '图片 → Base64', icon: <Upload size={13} /> },
        { key: 'decode', label: 'Base64 → 图片', icon: <ImageIcon size={13} /> },
      ]} />
      <div className="mt-4 grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title={tab === 'encode' ? '选择图片' : '粘贴 Base64 / Data URL'} bodyClass="p-4 space-y-3">
          {tab === 'encode' ? (
            <>
              <label className="flex flex-col items-center justify-center gap-2 py-10 border border-dashed border-[var(--border)] rounded-md cursor-pointer hover:border-[var(--accent)] bg-[var(--bg-sidebar)]">
                <FileImage size={24} className="text-[var(--text-tertiary)]" />
                <span className="text-xs text-[var(--text-secondary)]">点击选择本地图片（PNG / JPG / WebP / GIF）</span>
                <input type="file" accept="image/*" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
              </label>
              {!!dataUrl && <div className="text-xs text-[var(--text-secondary)]">{fileName} · {(fileSize / 1024).toFixed(1)} KB</div>}
            </>
          ) : (
            <Textarea rows={10} value={encoded} onChange={(e) => setEncoded(e.target.value)} className="mono text-xs"
              placeholder="粘贴 Base64 字符串或完整的 data:image/...;base64,... 内容" spellCheck={false} />
          )}
          {error && <Alert tone="red">{error}</Alert>}
        </Card>
        <Card title={tab === 'encode' ? 'Base64 / Data URL 输出' : '图片预览'} bodyClass="p-4 space-y-3"
          extra={tab === 'encode' && dataUrl ? <Button onClick={() => { void navigator.clipboard.writeText(dataUrl); }}><Copy size={13} />复制</Button> : undefined}>
          {tab === 'encode' ? (
            <>
              {dataUrl ? (
                <>
                  <img src={dataUrl} alt="预览" className="max-h-[150px] object-contain rounded border border-[var(--border)]" />
                  <Textarea readOnly rows={7} value={dataUrl} className="mono text-xs" />
                  <Button onClick={() => download(`${fileName || 'image'}.base64.txt`, dataUrl)}><Download size={13} />下载 Base64 文本</Button>
                </>
              ) : <p className="text-xs text-[var(--text-tertiary)] text-center py-16">选择图片后显示结果</p>}
            </>
          ) : (
            <>
              {src ? (
                <>
                  <img src={src} alt="还原预览" className="max-h-[260px] object-contain rounded border border-[var(--border)]" onError={() => setError('图片解码失败，请检查 Base64 内容')} />
                  <a href={src} download="decoded-image.png" className="wb-btn wb-btn-soft w-fit"><Download size={13} />下载图片</a>
                </>
              ) : <p className="text-xs text-[var(--text-tertiary)] text-center py-16">粘贴 Base64 后显示预览</p>}
            </>
          )}
        </Card>
      </div>
    </div>
  );
}

// ── HTTP 请求测试 ─────────────────────────────────────────
function HttpTesterTool() {
  const [url, setUrl] = useState('https://example.com');
  const [method, setMethod] = useState('GET');
  const [headersText, setHeadersText] = useState('Accept: */*');
  const [body, setBody] = useState('');
  const [timeoutSec, setTimeoutSec] = useState(15);
  const [result, setResult] = useState<ProxyResult | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const send = async () => {
    setBusy(true); setError('');
    const headers: Record<string, string> = {};
    for (const line of headersText.split('\n')) {
      const idx = line.indexOf(':');
      if (idx > 0) headers[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
    }
    try {
      setResult(await api.post<ProxyResult>('/api/http-proxy', {
        url, method, headers, body: body || undefined, timeout: Number(timeoutSec) * 1000,
      }));
    } catch (err) { setError((err as Error).message); setResult(null); }
    finally { setBusy(false); }
  };

  return (
    <div>
      <Alert tone="amber">请求由本地 Node 服务代发（规避浏览器 CORS）；服务端逐跳校验 DNS，禁止内网 / 环回 / 保留地址，超时与响应体大小受限。</Alert>
      <Card title="请求配置" bodyClass="p-4 space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <Field label="请求方法" className="sm:w-36">
            <Select value={method} onChange={(e) => setMethod(e.target.value)}>
              {['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].map((m) => <option key={m} value={m}>{m}</option>)}
            </Select>
          </Field>
          <Field label="URL" className="flex-1"><Input value={url} onChange={(e) => setUrl(e.target.value)} className="mono" placeholder="https://..." /></Field>
          <Field label="超时（秒）" className="sm:w-28"><Input type="number" min={1} max={60} value={timeoutSec} onChange={(e) => setTimeoutSec(Number(e.target.value))} /></Field>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <Field label="请求头（每行 Key: Value）"><Textarea rows={4} value={headersText} onChange={(e) => setHeadersText(e.target.value)} className="mono text-xs" /></Field>
          <Field label="请求体（GET / HEAD 忽略）"><Textarea rows={4} value={body} onChange={(e) => setBody(e.target.value)} className="mono text-xs" placeholder='{"key":"value"}' /></Field>
        </div>
        <Button variant="primary" onClick={() => void send()} disabled={busy}><Globe size={14} />{busy ? '请求中...' : '发送请求'}</Button>
      </Card>
      {error && <div className="mt-4"><Alert tone="red">{error}</Alert></div>}
      {result && (
        <Card className="mt-4" title="响应结果" bodyClass="p-4 space-y-3"
          extra={<div className="flex gap-2"><Badge tone={result.status < 400 ? 'green' : 'red'}>{result.status} {result.statusText}</Badge><Badge>{result.elapsedMs} ms</Badge></div>}>
          <div className="text-xs text-[var(--text-secondary)] break-all">最终地址：{result.finalUrl}{result.truncated ? ' · 响应体已截断（达到大小上限）' : ''}</div>
          <div>
            <div className="text-xs font-medium mb-1 text-[var(--text-secondary)]">响应头</div>
            <pre className="mono text-[11px] bg-[var(--bg-sidebar)] border border-[var(--border)] rounded-md p-3 max-h-32 overflow-auto whitespace-pre-wrap">{JSON.stringify(result.headers, null, 2)}</pre>
          </div>
          <div>
            <div className="text-xs font-medium mb-1 text-[var(--text-secondary)]">响应体</div>
            <pre className="mono text-[11px] bg-[var(--bg-sidebar)] border border-[var(--border)] rounded-md p-3 max-h-[360px] overflow-auto whitespace-pre-wrap break-all">{result.body || '（空响应体）'}</pre>
          </div>
          <Button onClick={() => download('http-response.txt', result.body)}><Download size={13} />导出响应体</Button>
        </Card>
      )}
    </div>
  );
}

// ── 二维码生成 / 解析 ─────────────────────────────────────
function QrCodeTool() {
  const [tab, setTab] = useState('generate');
  const [text, setText] = useState('测试工程师工作台 · 本地工具');
  const [size, setSize] = useState(256);
  const [png, setPng] = useState('');
  const [parsed, setParsed] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const generate = async () => {
    if (!text.trim()) { setError('请输入要编码的内容'); return; }
    setBusy(true); setError('');
    try {
      const mod = await import('qrcode');
      const QR = ('default' in mod ? mod.default : mod) as typeof import('qrcode');
      setPng(await QR.toDataURL(text, { width: size, margin: 2, errorCorrectionLevel: 'M' }));
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  };

  const parseFile = (file: File | undefined) => {
    if (!file) return;
    setError(''); setParsed('');
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = async () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('无法创建 Canvas 上下文');
        ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const mod = await import('jsqr');
        const jsQR = mod.default || (mod as unknown as typeof import('jsqr').default);
        const found = jsQR(data.data, data.width, data.height);
        setParsed(found ? found.data : '未识别到二维码，请尝试更清晰、无遮挡的图片');
      } catch (err) { setError((err as Error).message); }
      finally { URL.revokeObjectURL(url); }
    };
    img.onerror = () => { setError('图片加载失败'); URL.revokeObjectURL(url); };
    img.src = url;
  };

  return (
    <div>
      <Tabs value={tab} onChange={setTab} items={[
        { key: 'generate', label: '生成二维码', icon: <QrCode size={13} /> },
        { key: 'parse', label: '解析二维码', icon: <ImageIcon size={13} /> },
      ]} />
      <div className="mt-4 grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title={tab === 'generate' ? '编码内容' : '选择二维码图片'} bodyClass="p-4 space-y-3">
          {tab === 'generate' ? (
            <>
              <Field label="文本 / URL"><Textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} className="mono text-xs" /></Field>
              <Field label="尺寸（像素）">
                <Select value={size} onChange={(e) => setSize(Number(e.target.value))}>
                  {[128, 256, 384, 512].map((s) => <option key={s} value={s}>{s} × {s}</option>)}
                </Select>
              </Field>
              <Button variant="primary" onClick={() => void generate()} disabled={busy}><QrCode size={14} />{busy ? '生成中...' : '生成二维码'}</Button>
            </>
          ) : (
            <>
              <label className="flex flex-col items-center justify-center gap-2 py-10 border border-dashed border-[var(--border)] rounded-md cursor-pointer hover:border-[var(--accent)] bg-[var(--bg-sidebar)]">
                <Upload size={22} className="text-[var(--text-tertiary)]" />
                <span className="text-xs text-[var(--text-secondary)]">选择包含二维码的图片（PNG / JPG）</span>
                <input type="file" accept="image/*" className="hidden" onChange={(e) => parseFile(e.target.files?.[0])} />
              </label>
              <p className="text-[11px] text-[var(--text-tertiary)]">解析使用纯 JS 的 jsQR，替代参考项目中依赖系统 zbar 动态库的 pyzbar；识别率受清晰度影响。</p>
            </>
          )}
          {error && <Alert tone="red">{error}</Alert>}
        </Card>
        <Card title={tab === 'generate' ? '二维码预览' : '解析结果'} bodyClass="p-4 space-y-3"
          extra={tab === 'generate' && png ? <a href={png} download="qrcode.png" className="wb-btn wb-btn-soft"><Download size={13} />下载 PNG</a> : undefined}>
          {tab === 'generate' ? (
            png ? <div className="flex flex-col items-center gap-3"><img src={png} alt="二维码" className="border border-[var(--border)] rounded-md" style={{ width: Math.min(size, 280) }} /><span className="text-xs text-[var(--text-tertiary)]">{text.slice(0, 60)}</span></div>
              : <p className="text-xs text-[var(--text-tertiary)] text-center py-16">点击生成后显示二维码</p>
          ) : (
            parsed ? <>
              <pre className="mono text-xs bg-[var(--bg-sidebar)] border border-[var(--border)] rounded-md p-3 whitespace-pre-wrap break-all">{parsed}</pre>
              <Button onClick={() => { void navigator.clipboard.writeText(parsed); }}><Copy size={13} />复制内容</Button>
            </> : <p className="text-xs text-[var(--text-tertiary)] text-center py-16">选择图片后显示解析内容</p>
          )}
        </Card>
      </div>
    </div>
  );
}

/** 极简 Web Serial 类型（TS 内置 DOM 尚未收录） */
type SerialPortLike = {
  open: (options: { baudRate: number; dataBits?: number; stopBits?: number; parity?: string; bufferSize?: number }) => Promise<void>;
  close: () => Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
};
type SerialNavigator = { serial?: { requestPort: () => Promise<SerialPortLike> } };

// ── 串口调试 ──────────────────────────────────────────────
const BAUD_RATES = [9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600];
const toHex = (bytes: Uint8Array) => Array.from(bytes).map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join(' ');
const parseHex = (text: string) => {
  const clean = text.replace(/0[xX]/g, '').replace(/[\s,;]/g, '');
  if (!clean || clean.length % 2) throw new Error('HEX 需要偶数个十六进制字符');
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    const byte = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    if (Number.isNaN(byte)) throw new Error('包含非十六进制字符');
    out[i] = byte;
  }
  return out;
};

function SerialTool() {
  const [baud, setBaud] = useState(115200);
  const [connected, setConnected] = useState(false);
  const [hexMode, setHexMode] = useState(false);
  const [appendCrLf, setAppendCrLf] = useState(true);
  const [autoScroll, setAutoScroll] = useState(true);
  const [input, setInput] = useState('AT');
  const [logs, setLogs] = useState<{ ts: number; dir: 'rx' | 'tx'; text: string }[]>([]);
  const [error, setError] = useState('');
  const [intervalMs, setIntervalMs] = useState(0);
  const portRef = useRef<SerialPortLike | null>(null);
  const readerRef = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);
  const decoder = useRef(new TextDecoder());
  const supported = typeof navigator !== 'undefined' && !!(navigator as unknown as SerialNavigator).serial;

  const push = (dir: 'rx' | 'tx', text: string) => setLogs((prev) => [...prev.slice(-499), { ts: Date.now(), dir, text }]);

  useEffect(() => {
    if (autoScroll && logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [logs, autoScroll]);

  const readLoop = async (port: SerialPortLike) => {
    while (port.readable) {
      const reader = port.readable.getReader();
      readerRef.current = reader;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value?.length) push('rx', hexMode ? toHex(value) : decoder.current.decode(value, { stream: true }));
        }
      } catch (err) {
        push('rx', `[读取中断] ${(err as Error).message}`);
      } finally {
        readerRef.current = null;
        reader.releaseLock();
      }
      break;
    }
  };

  const open = async () => {
    const serial = (navigator as unknown as SerialNavigator).serial;
    if (!serial) { setError('当前浏览器不支持 Web Serial，请用 Chrome / Edge 通过 localhost 或 HTTPS 打开'); return; }
    try {
      const port = await serial.requestPort();
      await port.open({ baudRate: baud, dataBits: 8, stopBits: 1, parity: 'none', bufferSize: 4096 });
      portRef.current = port;
      setConnected(true);
      setError('');
      push('tx', `[已打开串口 ${baud} 8N1]`);
      void readLoop(port);
    } catch (err) { setError((err as Error).message); }
  };

  const close = async () => {
    try {
      await readerRef.current?.cancel().catch(() => undefined);
      await portRef.current?.close();
      push('tx', '[串口已关闭]');
    } catch (err) { setError((err as Error).message); }
    portRef.current = null;
    setConnected(false);
  };

  const send = async () => {
    const port = portRef.current;
    if (!port?.writable) { setError('串口未打开'); return; }
    try {
      const data = hexMode ? parseHex(input) : new TextEncoder().encode(input + (appendCrLf ? '\r\n' : ''));
      const writer = port.writable.getWriter();
      await writer.write(data);
      writer.releaseLock();
      push('tx', hexMode ? toHex(data) : input);
      setError('');
    } catch (err) { setError((err as Error).message); }
  };

  useEffect(() => {
    if (!intervalMs || !connected) return;
    const timer = setInterval(() => { void send(); }, intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs, connected, input, hexMode, appendCrLf]);

  useEffect(() => () => { void readerRef.current?.cancel().catch(() => undefined); void portRef.current?.close().catch(() => undefined); }, []);

  return (
    <div className="flex flex-col gap-3">
      <Card bodyClass="p-3">
        <div className="flex flex-wrap items-center gap-2">
          <Select value={String(baud)} onChange={(e) => setBaud(Number(e.target.value))} className="w-[132px]" disabled={connected}>
            {BAUD_RATES.map((b) => <option key={b} value={b}>{b} bps</option>)}
          </Select>
          {connected
            ? <Button variant="danger" onClick={() => void close()}><Square size={13} />关闭串口</Button>
            : <Button variant="primary" onClick={() => void open()}><Cable size={14} />选择并打开串口</Button>}
          <Badge tone={connected ? 'green' : 'gray'}>{connected ? `已连接 · ${baud} 8N1` : '未连接'}</Badge>
          <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">
            <input type="checkbox" checked={hexMode} onChange={(e) => setHexMode(e.target.checked)} className="w-3.5 h-3.5 accent-[var(--accent)]" />HEX 模式
          </label>
          <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">
            <input type="checkbox" checked={appendCrLf} disabled={hexMode} onChange={(e) => setAppendCrLf(e.target.checked)} className="w-3.5 h-3.5 accent-[var(--accent)]" />追加 CRLF
          </label>
          <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">
            <input type="checkbox" checked={autoScroll} onChange={(e) => setAutoScroll(e.target.checked)} className="w-3.5 h-3.5 accent-[var(--accent)]" />自动滚动
          </label>
          <span className="flex-1" />
          <Select value={String(intervalMs)} onChange={(e) => setIntervalMs(Number(e.target.value))} className="w-[132px]">
            <option value="0">不定时发送</option>
            <option value="500">每 0.5 秒</option>
            <option value="1000">每 1 秒</option>
            <option value="3000">每 3 秒</option>
            <option value="5000">每 5 秒</option>
          </Select>
        </div>
      </Card>

      {error && <Alert tone="red">{error}</Alert>}
      {!supported && <Alert tone="amber">当前浏览器没有 Web Serial 接口：请使用桌面版 Chrome / Edge，并通过 http://127.0.0.1:5000 或 HTTPS 访问。</Alert>}

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-3">
        <Card title="收发日志" bodyClass="p-0" extra={
          <div className="flex gap-2">
            <Badge>{logs.length} 条</Badge>
            <button onClick={() => setLogs([])} className="text-[11px] text-[var(--text-tertiary)] hover:text-[var(--accent)]">清空</button>
            <button onClick={() => { void navigator.clipboard.writeText(logs.map((l) => `[${new Date(l.ts).toLocaleTimeString()}] ${l.dir === 'rx' ? '<<' : '>>'} ${l.text}`).join('\n')); }}
              className="text-[11px] text-[var(--text-tertiary)] hover:text-[var(--accent)]">复制全部</button>
          </div>}>
          <div ref={logRef} className="h-[calc(100vh-330px)] min-h-[300px] overflow-auto mono text-xs p-3 space-y-0.5">
            {logs.length ? logs.map((l, i) => (
              <div key={i} className="whitespace-pre-wrap break-all">
                <span className="opacity-50 mr-2">{new Date(l.ts).toLocaleTimeString()}</span>
                <span className={l.dir === 'rx' ? 'text-[var(--accent)]' : 'text-[var(--text-tertiary)]'}>{l.dir === 'rx' ? '<<' : '>>'}</span>
                <span className="ml-2">{l.text}</span>
              </div>
            )) : <p className="text-[var(--text-tertiary)]">打开串口后，发送与接收的数据会显示在这里</p>}
          </div>
        </Card>
        <Card title="发送" bodyClass="p-3 space-y-3">
          <Textarea rows={8} value={input} onChange={(e) => setInput(e.target.value)} className="mono text-xs" spellCheck={false}
            placeholder={hexMode ? '如 01 03 00 00 00 01' : '要发送的文本，如 AT'} />
          <Button variant="primary" className="w-full" disabled={!connected} onClick={() => void send()}><Send size={13} />发送</Button>
          <p className="text-[11px] text-[var(--text-tertiary)] leading-relaxed">
            通过浏览器 Web Serial 直接连本机串口，不经过服务端转发；同一时刻一个串口只能被一个页面占用。
          </p>
        </Card>
      </div>
    </div>
  );
}
