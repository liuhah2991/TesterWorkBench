import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Braces, Check, ClipboardPaste, Clock, Copy, Download, Folder, FolderPlus,
  History, Loader2, Play, Plus, Save, Send, Trash2,
} from 'lucide-react';
import { api } from '../../lib/api';
import { cx, download, formatTs, relativeTime } from '../../lib/utils';
import { Alert, Badge, Button, EmptyState, IconButton, Input, Modal, Select, Spinner, Tabs, Textarea } from '../../components/ui';
import type { ProxyResult } from '../../types';
import {
  BODY_MODES, buildCurl, buildRequest, cloneRequest, defaultState, formatBytes, HTTP_METHODS,
  makeId, newPair, newRequest, normalizeState, parseCurl, prettyBody,
  type ApiCollection, type ApiRequestSpec, type ApiState, type ApiVariable, type BodyMode, type KeyValue,
} from './model';

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';
type SideTab = 'collections' | 'history';
type RequestTab = 'params' | 'headers' | 'body' | 'auth';

const METHOD_CLASS: Record<string, string> = {
  GET: 'text-[var(--success)] bg-green-50',
  POST: 'text-[var(--warning)] bg-amber-50',
  PUT: 'text-[#2563EB] bg-blue-50',
  PATCH: 'text-[#7C3AED] bg-violet-50',
  DELETE: 'text-[var(--danger)] bg-red-50',
  HEAD: 'text-[var(--text-secondary)] bg-[var(--bg-active)]',
  OPTIONS: 'text-[var(--text-secondary)] bg-[var(--bg-active)]',
};

const SIDE_TAB_LABEL: Record<SideTab, string> = { collections: '集合', history: '历史' };

function requestNameFromUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname}${parsed.pathname === '/' ? '' : parsed.pathname}`.slice(0, 56);
  } catch {
    return url.trim().slice(0, 56) || '未命名请求';
  }
}

function statusTone(status: number): 'green' | 'amber' | 'red' | 'gray' {
  if (status >= 500) return 'red';
  if (status >= 400) return 'amber';
  if (status >= 300) return 'amber';
  return 'green';
}

function MethodTag({ method }: { method: string }) {
  return (
    <span className={cx('shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold tracking-wide', METHOD_CLASS[method] || METHOD_CLASS.GET)}>
      {method}
    </span>
  );
}

function PairEditor({ pairs, onChange, keyPlaceholder = '参数名', valuePlaceholder = '参数值', addLabel = '添加一行' }: {
  pairs: KeyValue[];
  onChange: (pairs: KeyValue[]) => void;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
  addLabel?: string;
}) {
  return (
    <div className="space-y-2">
      <div className="hidden sm:grid grid-cols-[20px_minmax(0,1fr)_minmax(0,1.2fr)_30px] gap-2 px-1 text-[11px] text-[var(--text-tertiary)]">
        <span />
        <span>键</span>
        <span>值</span>
        <span />
      </div>
      {pairs.length === 0 && (
        <div className="rounded-md border border-dashed border-[var(--border)] py-8 text-center text-xs text-[var(--text-tertiary)]">
          还没有内容，点击下方按钮添加
        </div>
      )}
      {pairs.map((pair) => (
        <div key={pair.id} className="grid grid-cols-1 sm:grid-cols-[20px_minmax(0,1fr)_minmax(0,1.2fr)_30px] gap-2 items-center">
          <label className="flex items-center justify-center h-8 cursor-pointer" title={pair.enabled ? '启用' : '停用'}>
            <input type="checkbox" checked={pair.enabled} onChange={(e) => onChange(pairs.map((p) => p.id === pair.id ? { ...p, enabled: e.target.checked } : p))}
              className="accent-[var(--accent)]" />
          </label>
          <Input value={pair.key} placeholder={keyPlaceholder}
            onChange={(e) => onChange(pairs.map((p) => p.id === pair.id ? { ...p, key: e.target.value } : p))}
            className="h-8 py-0 text-xs mono" spellCheck={false} />
          <Input value={pair.value} placeholder={valuePlaceholder}
            onChange={(e) => onChange(pairs.map((p) => p.id === pair.id ? { ...p, value: e.target.value } : p))}
            className="h-8 py-0 text-xs mono" spellCheck={false} />
          <IconButton title="删除这一行" danger onClick={() => onChange(pairs.filter((p) => p.id !== pair.id))}><Trash2 size={14} /></IconButton>
        </div>
      ))}
      <Button variant="soft" onClick={() => onChange([...pairs, newPair()])} className="h-8">
        <Plus size={14} />{addLabel}
      </Button>
    </div>
  );
}

export default function ApiClient() {
  const [state, setState] = useState<ApiState>(defaultState);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [persistError, setPersistError] = useState('');
  const [notice, setNotice] = useState('');

  const [draft, setDraft] = useState<ApiRequestSpec>(() => newRequest());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [sideTab, setSideTab] = useState<SideTab>('collections');
  const [requestTab, setRequestTab] = useState<RequestTab>('params');
  const [responseTab, setResponseTab] = useState<'body' | 'headers'>('body');
  const [response, setResponse] = useState<ProxyResult | null>(null);
  const [sendError, setSendError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pretty, setPretty] = useState(true);

  const [addingCollection, setAddingCollection] = useState(false);
  const [collectionName, setCollectionName] = useState('');
  const [varsOpen, setVarsOpen] = useState(false);
  const [curlOpen, setCurlOpen] = useState(false);
  const [curlText, setCurlText] = useState('');
  const [curlError, setCurlError] = useState('');

  useEffect(() => {
    let alive = true;
    api.get<ApiState | null>('/api/api-client')
      .then((data) => {
        if (!alive) return;
        setState(normalizeState(data));
        setLoaded(true);
      })
      .catch((err) => {
        if (!alive) return;
        setLoadError((err as Error).message);
        setLoaded(true);
      });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!loaded || loadError) return;
    setSaveStatus('saving');
    const timer = setTimeout(() => {
      api.put<{ saved: boolean }>('/api/api-client', state)
        .then(() => { setSaveStatus('saved'); setPersistError(''); })
        .catch((err) => { setSaveStatus('error'); setPersistError((err as Error).message); });
    }, 700);
    return () => clearTimeout(timer);
  }, [state, loaded, loadError]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 2200);
    return () => clearTimeout(timer);
  }, [notice]);

  const variables = state.variables;
  const preview = useMemo(() => buildRequest(draft, variables), [draft, variables]);
  const previewUrl = preview.url || '';
  const enabledQueryCount = draft.params.filter((p) => p.enabled && p.key.trim()).length;
  const enabledHeaderCount = Object.keys(preview.headers).length;

  const patchDraft = (patch: Partial<ApiRequestSpec>) => setDraft((prev) => ({ ...prev, ...patch }));

  const startNew = () => {
    setDraft(newRequest());
    setActiveId(null);
    setResponse(null);
    setSendError('');
    setRequestTab('params');
  };

  const loadSaved = (request: ApiRequestSpec) => {
    setDraft(cloneRequest(request));
    setActiveId(request.id);
    setResponse(null);
    setSendError('');
  };

  const saveCurrent = () => {
    const name = draft.name.trim() || requestNameFromUrl(draft.url);
    const saved = cloneRequest({ ...draft, name, updatedAt: Date.now() });
    setDraft(saved);
    const exists = state.requests.some((r) => r.id === activeId);
    if (activeId && exists) {
      setState((prev) => ({ ...prev, requests: prev.requests.map((r) => r.id === activeId ? saved : r) }));
    } else {
      setState((prev) => ({ ...prev, requests: [saved, ...prev.requests] }));
      setActiveId(saved.id);
    }
    setNotice('请求已保存');
  };

  const deleteSaved = (request: ApiRequestSpec) => {
    if (!window.confirm(`确定删除「${request.name || requestNameFromUrl(request.url)}」？`)) return;
    setState((prev) => ({ ...prev, requests: prev.requests.filter((r) => r.id !== request.id) }));
    if (activeId === request.id) {
      setDraft(newRequest());
      setActiveId(null);
      setResponse(null);
    }
  };

  const addCollection = () => {
    const name = collectionName.trim();
    if (!name) return;
    const collection: ApiCollection = { id: makeId(), name, createdAt: Date.now() };
    setState((prev) => ({ ...prev, collections: [...prev.collections, collection] }));
    setDraft((prev) => ({ ...prev, collectionId: collection.id }));
    setCollectionName('');
    setAddingCollection(false);
  };

  const deleteCollection = (collection: ApiCollection) => {
    if (!window.confirm(`删除集合「${collection.name}」？集合内的请求会移到未分组。`)) return;
    setState((prev) => ({
      ...prev,
      collections: prev.collections.filter((c) => c.id !== collection.id),
      requests: prev.requests.map((r) => r.collectionId === collection.id ? { ...r, collectionId: null } : r),
    }));
    if (draft.collectionId === collection.id) patchDraft({ collectionId: null });
  };

  const setVariables = (next: ApiVariable[]) => setState((prev) => ({ ...prev, variables: next }));

  const send = useCallback(async () => {
    if (busy) return;
    const built = buildRequest(draft, state.variables);
    if (!built.url) { setSendError('请先填写请求 URL'); return; }
    if (draft.bodyMode === 'json' && built.body?.trim()) {
      try { JSON.parse(built.body); }
      catch { setSendError('请求体不是合法 JSON，请检查格式或切换到「纯文本」模式'); return; }
    }
    setBusy(true);
    setSendError('');
    try {
      const data = await api.post<ProxyResult>('/api/http-proxy', {
        url: built.url,
        method: draft.method,
        headers: built.headers,
        body: built.body,
        timeout: draft.timeoutSec * 1000,
      });
      setResponse(data);
      setResponseTab('body');
      const historyItem = {
        id: makeId(),
        at: Date.now(),
        status: data.status,
        elapsedMs: data.elapsedMs,
        request: cloneRequest(draft),
      };
      setState((prev) => ({ ...prev, history: [historyItem, ...prev.history].slice(0, 40) }));
    } catch (err) {
      setResponse(null);
      setSendError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }, [busy, draft, state.variables]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        void send();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [send]);

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setNotice(label);
    } catch {
      setSendError('复制失败：浏览器未授予剪贴板权限');
    }
  };

  const copyCurl = () => { void copyText(buildCurl(draft, variables), 'cURL 已复制'); };

  const importCurl = () => {
    const parsed = parseCurl(curlText);
    if (!parsed.ok) { setCurlError(parsed.error); return; }
    setDraft(cloneRequest(parsed.request));
    setActiveId(null);
    setResponse(null);
    setSendError('');
    setCurlError('');
    setCurlText('');
    setCurlOpen(false);
    setNotice('已从 cURL 导入请求');
  };

  const formatJsonBody = () => {
    try {
      setDraft((prev) => ({ ...prev, body: JSON.stringify(JSON.parse(prev.body), null, 2) }));
      setSendError('');
    } catch {
      setSendError('请求体不是合法 JSON，无法格式化');
    }
  };

  const grouped = useMemo(() => {
    const groups: { collection: ApiCollection | null; requests: ApiRequestSpec[] }[] = state.collections.map((collection) => ({
      collection,
      requests: state.requests.filter((r) => r.collectionId === collection.id),
    }));
    groups.push({
      collection: null,
      requests: state.requests.filter((r) => !r.collectionId || !state.collections.some((c) => c.id === r.collectionId)),
    });
    return groups;
  }, [state.collections, state.requests]);

  const responseContentType = response?.headers['content-type'] || '';
  const shownBody = response ? (pretty ? prettyBody(response.body, responseContentType) : response.body) : '';
  const responseBytes = response ? new TextEncoder().encode(response.body).length : 0;

  if (!loaded) {
    return <div className="h-[calc(100vh-92px)] flex items-center justify-center"><Spinner label="正在加载 API 调试配置..." /></div>;
  }

  return (
    <div className="h-[calc(100vh-92px)] min-h-[640px] flex gap-3">
      <aside className="w-[252px] shrink-0 wb-card flex flex-col overflow-hidden">
        <div className="px-3 pt-3 pb-2 flex items-center justify-between gap-2 border-b border-[var(--border)]">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-md bg-[var(--accent-light)] text-[var(--accent)] flex items-center justify-center shrink-0"><Send size={15} /></span>
            <div className="min-w-0">
              <div className="text-sm font-semibold leading-tight">API 调试</div>
              <div className="text-[10px] text-[var(--text-tertiary)]">集合 · 历史 · 环境变量</div>
            </div>
          </div>
          <IconButton title="从 cURL 导入" onClick={() => { setCurlOpen(true); setCurlError(''); }}><ClipboardPaste size={15} /></IconButton>
        </div>

        <div className="px-3 py-2 flex items-center gap-1 border-b border-[var(--border)]">
          {(Object.keys(SIDE_TAB_LABEL) as SideTab[]).map((tab) => (
            <button key={tab} type="button" onClick={() => setSideTab(tab)}
              className={cx('flex-1 h-8 rounded-md text-xs flex items-center justify-center gap-1.5',
                sideTab === tab ? 'bg-[var(--accent-light)] text-[var(--accent)] font-medium' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]')}>
              {tab === 'collections' ? <Folder size={13} /> : <History size={13} />}
              {SIDE_TAB_LABEL[tab]}
            </button>
          ))}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-2">
          {sideTab === 'collections' ? (
            <>
              <Button variant="soft" className="w-full h-8 mb-2 justify-center" onClick={startNew}><Plus size={14} />新建请求</Button>
              {addingCollection ? (
                <div className="flex items-center gap-1.5 mb-2 px-1">
                  <Input autoFocus value={collectionName} onChange={(e) => setCollectionName(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') addCollection(); if (e.key === 'Escape') setAddingCollection(false); }}
                    placeholder="集合名称" className="h-8 py-0 text-xs" />
                  <IconButton title="确认" onClick={addCollection}><Check size={14} /></IconButton>
                </div>
              ) : (
                <Button variant="ghost" className="w-full h-7 mb-1 justify-start text-[11px] text-[var(--text-tertiary)]" onClick={() => setAddingCollection(true)}>
                  <FolderPlus size={13} />新建集合
                </Button>
              )}

              {grouped.map(({ collection, requests }) => (
                <div key={collection?.id || 'ungrouped'} className="mb-2">
                  <div className="group flex items-center gap-1.5 px-1.5 py-1 rounded hover:bg-[var(--bg-hover)]">
                    <Folder size={12} className="text-[var(--text-tertiary)] shrink-0" />
                    <span className="flex-1 truncate text-[11px] font-medium text-[var(--text-secondary)]">{collection?.name || '未分组'}</span>
                    <span className="text-[10px] text-[var(--text-tertiary)]">{requests.length}</span>
                    {collection && (
                      <button type="button" title="删除集合" onClick={() => deleteCollection(collection)}
                        className="opacity-0 group-hover:opacity-100 text-[var(--text-tertiary)] hover:text-[var(--danger)]">
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                  {requests.length === 0 && collection && <div className="px-6 py-1 text-[10px] text-[var(--text-tertiary)]">空集合</div>}
                  {requests.map((request) => (
                    <div key={request.id} className={cx('group flex items-center gap-1.5 rounded-md px-1.5 py-1.5',
                      activeId === request.id ? 'bg-[var(--accent-light)]' : 'hover:bg-[var(--bg-hover)]')}>
                      <button type="button" onClick={() => loadSaved(request)} className="min-w-0 flex-1 flex items-center gap-1.5 text-left">
                        <MethodTag method={request.method} />
                        <span className="min-w-0">
                          <span className="block truncate text-[11px] text-[var(--text-primary)]">{request.name || requestNameFromUrl(request.url)}</span>
                          <span className="block truncate text-[10px] text-[var(--text-tertiary)]">{request.url || '未填写 URL'}</span>
                        </span>
                      </button>
                      <button type="button" title="删除请求" onClick={() => deleteSaved(request)}
                        className="opacity-0 group-hover:opacity-100 text-[var(--text-tertiary)] hover:text-[var(--danger)] shrink-0">
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              ))}
            </>
          ) : (
            <>
              <div className="flex items-center justify-between px-1 pb-2">
                <span className="text-[11px] text-[var(--text-tertiary)]">最近 {state.history.length} 条</span>
                {state.history.length > 0 && (
                  <button type="button" className="text-[10px] text-[var(--text-tertiary)] hover:text-[var(--danger)]"
                    onClick={() => { if (window.confirm('清空全部请求历史？')) setState((prev) => ({ ...prev, history: [] })); }}>
                    清空
                  </button>
                )}
              </div>
              {state.history.length === 0 ? (
                <EmptyState icon={<History size={20} />} title="还没有历史" description="发送请求后会记录在这里" />
              ) : state.history.map((item) => (
                <button key={item.id} type="button"
                  onClick={() => {
                    setDraft(cloneRequest(item.request));
                    setActiveId(null);
                    setResponse(null);
                    setSendError('');
                    setNotice('已从历史恢复请求');
                  }}
                  className="w-full rounded-md px-1.5 py-1.5 text-left hover:bg-[var(--bg-hover)]">
                  <div className="flex items-center gap-1.5">
                    <MethodTag method={item.request.method} />
                    <span className={cx('text-[10px] font-semibold', item.status && item.status >= 400 ? 'text-[var(--danger)]' : 'text-[var(--success)]')}>
                      {item.status ?? '—'}
                    </span>
                    <span className="ml-auto text-[10px] text-[var(--text-tertiary)]">{relativeTime(item.at)}</span>
                  </div>
                  <div className="mt-1 truncate text-[11px] text-[var(--text-primary)]">{item.request.name || requestNameFromUrl(item.request.url)}</div>
                  <div className="truncate text-[10px] text-[var(--text-tertiary)]">{item.request.url}</div>
                  <div className="mt-0.5 text-[10px] text-[var(--text-tertiary)]">{item.elapsedMs == null ? '' : `${item.elapsedMs} ms`} · {formatTs(item.at)}</div>
                </button>
              ))}
            </>
          )}
        </div>

        <div className="border-t border-[var(--border)] px-3 py-2 text-[10px] text-[var(--text-tertiary)] leading-relaxed">
          请求由本地 Node 代理发出，自动拦截本机、内网与保留地址。
        </div>
      </aside>

      <section className="flex-1 min-w-0 flex flex-col gap-3">
        {loadError && <Alert tone="red">配置加载失败：{loadError}。当前修改可能无法持久化。</Alert>}
        {persistError && <Alert tone="red">保存失败：{persistError}</Alert>}

        <div className="wb-card px-3 py-2.5 shrink-0 space-y-2">
          <div className="flex items-center gap-2">
            <Input value={draft.name} onChange={(e) => patchDraft({ name: e.target.value })}
              placeholder="请求名称，留空自动取名" className="h-8 py-0 text-xs flex-1 min-w-[150px]" />
            <Select value={draft.collectionId || ''} onChange={(e) => patchDraft({ collectionId: e.target.value || null })}
              className="h-8 py-0 text-xs w-[132px] shrink-0">
              <option value="">未分组</option>
              {state.collections.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
            {saveStatus === 'saving' && <span className="hidden lg:inline text-[11px] text-[var(--text-tertiary)] shrink-0">保存中…</span>}
            {saveStatus === 'saved' && !notice && <span className="hidden lg:inline text-[11px] text-[var(--text-tertiary)] shrink-0">已保存</span>}
            {saveStatus === 'error' && <span className="text-[11px] text-[var(--danger)] shrink-0">保存失败</span>}
            <Button variant="primary" className="h-8 shrink-0" onClick={saveCurrent}><Save size={13} />保存</Button>
          </div>

          <div className="flex items-center gap-2">
            <Select value={draft.method} onChange={(e) => patchDraft({ method: e.target.value })}
              className={cx('h-9 w-[100px] py-0 text-xs font-semibold shrink-0', METHOD_CLASS[draft.method] || '')}>
              {HTTP_METHODS.map((method) => <option key={method} value={method}>{method}</option>)}
            </Select>
            <Input value={draft.url} onChange={(e) => patchDraft({ url: e.target.value })}
              placeholder="https://api.example.com/users 或 {{baseUrl}}/users"
              className="h-9 flex-1 min-w-0 py-0 text-xs mono" spellCheck={false} />
            <Button variant="primary" className="h-9 px-5 shrink-0" disabled={busy} onClick={() => void send()}>
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
              {busy ? '发送中' : '发送'}
            </Button>
          </div>

          <div className="flex items-center gap-2 text-[10px] text-[var(--text-tertiary)] min-w-0">
            <span className="truncate min-w-0 flex-1">
              {notice ? <span className="text-[var(--success)] flex items-center gap-1"><Check size={12} />{notice}</span> : `实际发送：${previewUrl || '填写 URL 和变量后显示'}`}
            </span>
            <label className="flex items-center gap-1 shrink-0">
              <Clock size={12} />
              超时
              <Input type="number" min={1} max={60} value={draft.timeoutSec}
                onChange={(e) => patchDraft({ timeoutSec: Math.min(Math.max(Number(e.target.value) || 1, 1), 60) })}
                className="h-7 py-0 text-[11px] w-[48px] text-center" />
              秒
            </label>
            <Button variant="soft" className="h-7 shrink-0" onClick={copyCurl}><Copy size={12} />cURL</Button>
            <Button variant="soft" className="h-7 shrink-0" onClick={() => setVarsOpen(true)}><Braces size={12} />变量 {variables.filter((v) => v.enabled && v.key.trim()).length}</Button>
          </div>
        </div>

        <div className="flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-[minmax(0,1.08fr)_minmax(330px,0.92fr)] gap-3">
          <div className="wb-card min-h-0 flex flex-col overflow-hidden">
            <div className="shrink-0 border-b border-[var(--border)] px-3 py-2 flex items-center gap-2 overflow-x-auto">
              <Tabs value={requestTab} onChange={(key) => setRequestTab(key as RequestTab)}
                items={[
                  { key: 'params', label: `参数${enabledQueryCount ? ` ${enabledQueryCount}` : ''}` },
                  { key: 'headers', label: `请求头${enabledHeaderCount ? ` ${enabledHeaderCount}` : ''}` },
                  { key: 'body', label: '请求体' },
                  { key: 'auth', label: '鉴权' },
                ]} />
              <div className="flex-1" />
              {draft.url && <span className="text-[10px] text-[var(--text-tertiary)]">变量：{variables.filter((v) => v.enabled && v.key.trim()).length} 个</span>}
            </div>

            <div className={cx('flex-1 min-h-0', requestTab === 'body' ? 'flex flex-col p-3' : 'overflow-y-auto p-3')}>
              {requestTab === 'params' && (
                <>
                  <p className="mb-3 text-[11px] leading-relaxed text-[var(--text-tertiary)]">
                    启用的参数会自动拼到 URL 查询串；值支持 <span className="mono">{'{{变量名}}'}</span>。
                  </p>
                  <PairEditor pairs={draft.params} onChange={(params) => patchDraft({ params })} keyPlaceholder="参数名，如 page" valuePlaceholder="参数值，如 1" />
                </>
              )}

              {requestTab === 'headers' && (
                <>
                  <p className="mb-3 text-[11px] leading-relaxed text-[var(--text-tertiary)]">
                    代理会自动过滤 Host、Content-Length、Connection、Cookie 等逐跳请求头。
                  </p>
                  <PairEditor pairs={draft.headers} onChange={(headers) => patchDraft({ headers })} keyPlaceholder="Header 名称" valuePlaceholder="Header 值" />
                </>
              )}

              {requestTab === 'body' && (
                <div className="h-full min-h-0 flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Select value={draft.bodyMode} onChange={(e) => patchDraft({ bodyMode: e.target.value as BodyMode })}
                      className="h-8 py-0 text-xs w-[130px]">
                      {BODY_MODES.map((mode) => <option key={mode.key} value={mode.key}>{mode.label}</option>)}
                    </Select>
                    {draft.bodyMode === 'json' && (
                      <Button variant="soft" className="h-8" onClick={formatJsonBody}><Braces size={13} />格式化 JSON</Button>
                    )}
                    {['GET', 'HEAD'].includes(draft.method) && <span className="text-[11px] text-[var(--warning)]">当前方法不会发送请求体</span>}
                  </div>
                  {(draft.bodyMode === 'json' || draft.bodyMode === 'text') ? (
                    <Textarea value={draft.body} onChange={(e) => patchDraft({ body: e.target.value })}
                      placeholder={draft.bodyMode === 'json' ? '{\n  "name": "demo"\n}' : '请求体内容，支持 {{变量名}}'}
                      className="flex-1 min-h-[220px] resize-none mono text-xs" spellCheck={false} />
                  ) : draft.bodyMode === 'form' ? (
                    <div className="flex-1 min-h-0 overflow-y-auto">
                      <PairEditor pairs={draft.bodyPairs} onChange={(bodyPairs) => patchDraft({ bodyPairs })} keyPlaceholder="字段名" valuePlaceholder="字段值" />
                    </div>
                  ) : (
                    <div className="flex-1 flex items-center justify-center rounded-md border border-dashed border-[var(--border)] text-xs text-[var(--text-tertiary)]">
                      当前请求没有请求体
                    </div>
                  )}
                </div>
              )}

              {requestTab === 'auth' && (
                <div className="max-w-xl space-y-3">
                  <Select value={draft.auth.mode} onChange={(e) => patchDraft({ auth: { ...draft.auth, mode: e.target.value as ApiRequestSpec['auth']['mode'] } })}
                    className="h-9 text-xs">
                    <option value="none">无鉴权</option>
                    <option value="bearer">Bearer Token</option>
                    <option value="basic">Basic Auth</option>
                  </Select>
                  {draft.auth.mode === 'bearer' && (
                    <div>
                      <label className="block mb-1.5 text-xs font-medium text-[var(--text-secondary)]">Token</label>
                      <Input value={draft.auth.token} onChange={(e) => patchDraft({ auth: { ...draft.auth, token: e.target.value } })}
                        placeholder="粘贴 Token 或 {{accessToken}}" className="h-9 text-xs mono" spellCheck={false} />
                      <p className="mt-1.5 text-[11px] text-[var(--text-tertiary)]">发送时自动添加 Authorization: Bearer …</p>
                    </div>
                  )}
                  {draft.auth.mode === 'basic' && (
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block mb-1.5 text-xs font-medium text-[var(--text-secondary)]">用户名</label>
                        <Input value={draft.auth.username} onChange={(e) => patchDraft({ auth: { ...draft.auth, username: e.target.value } })}
                          className="h-9 text-xs mono" spellCheck={false} />
                      </div>
                      <div>
                        <label className="block mb-1.5 text-xs font-medium text-[var(--text-secondary)]">密码</label>
                        <Input type="password" value={draft.auth.password} onChange={(e) => patchDraft({ auth: { ...draft.auth, password: e.target.value } })}
                          className="h-9 text-xs mono" spellCheck={false} />
                      </div>
                      <p className="col-span-2 text-[11px] text-[var(--text-tertiary)]">发送时自动进行 Base64 编码并添加 Authorization: Basic …</p>
                    </div>
                  )}
                  {draft.auth.mode === 'none' && (
                    <div className="rounded-md border border-dashed border-[var(--border)] py-10 text-center text-xs text-[var(--text-tertiary)]">
                      当前请求不添加鉴权请求头
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="wb-card min-h-0 flex flex-col overflow-hidden">
            <div className="shrink-0 border-b border-[var(--border)] px-3 py-2 flex items-center gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs font-medium">响应</span>
                {response && <Badge tone={statusTone(response.status)}>{response.status} {response.statusText}</Badge>}
                {response && <span className="text-[10px] text-[var(--text-tertiary)]">{response.elapsedMs} ms · {formatBytes(responseBytes)}</span>}
              </div>
              <div className="flex-1" />
              {response && (
                <>
                  <IconButton title={pretty ? '显示原始内容' : '格式化 JSON'} onClick={() => setPretty((v) => !v)} active={pretty}><Braces size={14} /></IconButton>
                  <IconButton title="复制响应体" onClick={() => void copyText(response.body, '响应体已复制')}><Copy size={14} /></IconButton>
                  <IconButton title="下载响应体" onClick={() => download('api-response.txt', response.body)}><Download size={14} /></IconButton>
                </>
              )}
            </div>

            {response ? (
              <>
                <div className="shrink-0 border-b border-[var(--border)] px-3 py-1.5 flex items-center gap-2">
                  <Tabs value={responseTab} onChange={(key) => setResponseTab(key as 'body' | 'headers')}
                    items={[{ key: 'body', label: '响应体' }, { key: 'headers', label: '响应头' }]} />
                  {response.truncated && <Badge tone="amber">响应体已截断</Badge>}
                </div>
                {responseTab === 'body' ? (
                  <div className="flex-1 min-h-0 flex flex-col">
                    {response.finalUrl && (
                      <div className="shrink-0 border-b border-[var(--border)] px-3 py-1.5 text-[10px] text-[var(--text-tertiary)] truncate">
                        最终地址：{response.finalUrl}
                      </div>
                    )}
                    <pre className="flex-1 min-h-0 overflow-auto p-3 text-[11px] leading-relaxed mono whitespace-pre-wrap break-words">{shownBody || '（空响应体）'}</pre>
                  </div>
                ) : (
                  <div className="flex-1 min-h-0 overflow-auto p-3">
                    <div className="divide-y divide-[var(--border)] rounded-md border border-[var(--border)] overflow-hidden">
                      {Object.entries(response.headers).map(([key, value]) => (
                        <div key={key} className="grid grid-cols-[minmax(100px,0.35fr)_1fr] gap-3 px-3 py-2 text-[11px]">
                          <span className="text-[var(--text-tertiary)] mono break-all">{key}</span>
                          <span className="mono break-all">{value}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="flex-1 min-h-0 flex flex-col items-center justify-center px-6 text-center">
                {busy ? <Spinner label="正在请求…" /> : sendError ? <Alert tone="red">{sendError}</Alert> : (
                  <EmptyState icon={<Send size={22} />} title="准备发送请求" description="填写 URL 后点击发送；或者从左侧集合、历史、cURL 导入一个请求。" />
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      <Modal open={varsOpen} title="环境变量" onClose={() => setVarsOpen(false)} width="max-w-2xl"
        footer={<Button variant="soft" onClick={() => setVarsOpen(false)}>关闭</Button>}>
        <p className="mb-3 text-xs leading-relaxed text-[var(--text-tertiary)]">
          在 URL、参数、请求头、请求体或鉴权字段中使用 <span className="mono">{'{{变量名}}'}</span>。变量只保存在本地数据库。
        </p>
        <PairEditor pairs={variables} onChange={setVariables} keyPlaceholder="变量名，如 baseUrl" valuePlaceholder="变量值，如 https://api.example.com" addLabel="添加变量" />
      </Modal>

      <Modal open={curlOpen} title="从 cURL 导入" onClose={() => setCurlOpen(false)} width="max-w-2xl"
        footer={<>
          <Button variant="ghost" onClick={() => setCurlOpen(false)}>取消</Button>
          <Button variant="primary" onClick={importCurl} disabled={!curlText.trim()}>导入请求</Button>
        </>}>
        <Textarea autoFocus value={curlText} onChange={(e) => { setCurlText(e.target.value); setCurlError(''); }}
          placeholder={"curl 'https://api.example.com/users' \\\n  -H 'Accept: application/json' \\\n  -H 'Authorization: Bearer token'"}
          className="h-[220px] resize-none mono text-xs" spellCheck={false} />
        {curlError && <div className="mt-3"><Alert tone="red">{curlError}</Alert></div>}
        <p className="mt-2 text-[11px] text-[var(--text-tertiary)]">支持 -X / -H / -d / --data-raw / --url / -u，解析后仍可继续编辑。</p>
      </Modal>
    </div>
  );
}
