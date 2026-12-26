/** 配置驱动的工具执行器：19 个「输入 → 转换 → 输出」同构工具共用一套 UI。 */
import { useState } from 'react';
import { Check, Copy, Download, Eraser, Play, Sparkles } from 'lucide-react';
import { Button, Card, Field, Input, Select } from '../../components/ui';
import { cx, download } from '../../lib/utils';
import { runTransform, type ToolOptions, type ToolResult } from './logic';
import type { ToolDef } from './registry';

const NO_INPUT = new Set(['uuid', 'password-gen', 'random-data']);

function defaultOptions(tool: ToolDef): ToolOptions {
  const out: ToolOptions = {};
  for (const opt of tool.options || []) {
    if (opt.default !== undefined) out[opt.key] = opt.default;
    else if (opt.type === 'checkbox') out[opt.key] = false;
    else if (opt.type === 'number') out[opt.key] = 0;
    else if (opt.type === 'select') out[opt.key] = opt.choices?.[0]?.value || '';
    else out[opt.key] = '';
  }
  return out;
}

export default function ToolRunner({ tool }: { tool: ToolDef }) {
  const [input, setInput] = useState('');
  const [options, setOptions] = useState<ToolOptions>(() => defaultOptions(tool));
  const [result, setResult] = useState<ToolResult | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const noInput = NO_INPUT.has(tool.slug);

  const setOption = (key: string, value: string | number | boolean) => setOptions((prev) => ({ ...prev, [key]: value }));

  const run = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await runTransform(tool.slug, input, options);
      setResult(res);
    } catch (err) {
      setResult(null);
      setError((err as Error).message);
    } finally { setBusy(false); }
  };

  const copy = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch { setError('复制失败，请手动选中输出内容'); }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 h-[calc(100vh-172px)] min-h-[560px]">
      <Card title="输入与配置" className="min-h-0 flex flex-col" bodyClass="p-4 flex-1 min-h-0 flex flex-col space-y-4">
        {noInput ? (
          <div className="rounded-md border border-dashed border-[var(--border)] bg-[var(--bg-sidebar)] px-3 py-4 text-xs text-[var(--text-secondary)]">
            该工具无需输入内容，调整下方参数后直接点击「运行」即可。
          </div>
        ) : (
          <Field label="输入内容" className="flex-1 min-h-0 flex flex-col">
            <textarea value={input} onChange={(e) => setInput(e.target.value)} placeholder={tool.placeholder}
              spellCheck={false} className="wb-textarea mono text-xs flex-1 min-h-[180px] resize-none" />
          </Field>
        )}
        {!!tool.options?.length && (
          <div className="grid grid-cols-2 gap-3">
            {tool.options.map((opt) => {
              const value = options[opt.key];
              if (opt.type === 'checkbox') {
                return (
                  <label key={opt.key} className={cx('flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer pt-5', opt.wide && 'col-span-2')}>
                    <input type="checkbox" checked={value === true || value === 'true'} onChange={(e) => setOption(opt.key, e.target.checked)}
                      className="w-4 h-4 accent-[var(--accent)]" />
                    {opt.label}
                  </label>
                );
              }
              if (opt.type === 'select') {
                return (
                  <Field key={opt.key} label={opt.label} hint={opt.hint} className={opt.wide ? 'col-span-2' : undefined}>
                    <Select value={String(value ?? '')} onChange={(e) => setOption(opt.key, e.target.value)}>
                      {(opt.choices || []).map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                    </Select>
                  </Field>
                );
              }
              return (
                <Field key={opt.key} label={opt.label} hint={opt.hint} className={opt.wide ? 'col-span-2' : undefined}>
                  <Input type={opt.type === 'number' ? 'number' : opt.type === 'password' ? 'password' : 'text'}
                    value={String(value ?? '')} placeholder={opt.placeholder}
                    onChange={(e) => setOption(opt.key, opt.type === 'number' ? Number(e.target.value) : e.target.value)} />
                </Field>
              );
            })}
          </div>
        )}
        <div className="flex flex-wrap gap-2 pt-1">
          <Button variant="primary" onClick={() => void run()} disabled={busy}>
            {busy ? <span className="animate-spin">◌</span> : <Play size={14} />}{busy ? '计算中...' : '运行'}
          </Button>
          {!!tool.sample && <Button onClick={() => { setInput(tool.sample || ''); setResult(null); setError(''); }}><Sparkles size={14} />填入示例</Button>}
          <Button onClick={() => { setInput(''); setResult(null); setError(''); setCopied(false); }}><Eraser size={14} />清空</Button>
        </div>
      </Card>

      <Card title="输出结果" className="min-h-0 flex flex-col" bodyClass="p-4 flex-1 min-h-0 flex flex-col space-y-3"
        extra={<div className="flex gap-2">
          <Button disabled={!result} onClick={() => void copy()}>{copied ? <Check size={13} /> : <Copy size={13} />}{copied ? '已复制' : '复制'}</Button>
          <Button disabled={!result} onClick={() => result && download(`${tool.slug}-output.txt`, result.text)}><Download size={13} />下载</Button>
        </div>}>
        {error && <div className="text-xs px-3 py-2 rounded-md bg-red-50 text-[var(--danger)]">{error}</div>}
        {!result && !error && (
          <div className="flex-1 min-h-0 flex items-center justify-center text-xs text-[var(--text-tertiary)] border border-dashed border-[var(--border)] rounded-md">
            结果将显示在这里
          </div>
        )}
        {result && (
          <>
            {tool.slug === 'color-convert' && result.meta?.HEX && (
              <div className="flex items-center gap-3">
                <div className="w-14 h-14 rounded-md border border-[var(--border)]" style={{ background: result.meta.HEX }} />
                <div className="text-xs text-[var(--text-secondary)]">色块预览 · {result.meta.HEX}</div>
              </div>
            )}
            <pre className="mono text-xs leading-relaxed bg-[var(--bg-sidebar)] border border-[var(--border)] rounded-md p-3 flex-1 min-h-[180px] overflow-auto whitespace-pre-wrap break-all">{result.text}</pre>
            {result.meta && (
              <div className="flex flex-wrap gap-2">
                {Object.entries(result.meta).map(([k, v]) => (
                  <span key={k} className="text-[11px] px-2 py-1 rounded bg-[var(--bg-active)] text-[var(--text-secondary)]">{k}：{v}</span>
                ))}
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
